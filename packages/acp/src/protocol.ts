import { changeBetween, changesAsText, listedInput, permissionParts, permissionSubject, readAgentCommands, readDelegationDetails, readPlanEntries, readReportedContextUsage, sanitizeUntrusted, unwrapShell, type AgentCommand, type AcpModelCatalog, type DelegationDetails, type ApprovalToolDetails, type ReportedContextUsage, type RunTask } from "@capsule/shared";
import { readAgentCapabilities, readToolActivityDetails, returnedPictures, type ReturnedPicture, safeAgentEnv, type ToolActivityDetails, type AcpConfigOption } from "@capsule/shared";

import { readSessionInfo, startedSession, type SessionInfo } from "./extensions.js";

export const LEGACY_MODE_CONFIG_ID = "capsule:session-mode";

/** Adapt the older mode catalog to the same bounded selector as config options. */
export function readModeOption(value: unknown): AcpConfigOption | undefined {
  if (!value || typeof value !== "object" || !("availableModes" in value) || !Array.isArray(value.availableModes)) return;
  const options = value.availableModes.slice(0, 32).flatMap((mode: unknown) => {
    if (!mode || typeof mode !== "object" || !("id" in mode)) return [];
    return [{ value: mode.id, name: "name" in mode ? mode.name : undefined,
      description: "description" in mode ? mode.description : undefined }];
  });
  const option = readAgentCapabilities({}, [{ id: LEGACY_MODE_CONFIG_ID, category: "mode", name: "Agent mode", type: "select",
    currentValue: "currentModeId" in value ? value.currentModeId : undefined, options }]).configOptions[0];
  return option?.choices.length ? option : undefined;
}

/*
 * The wire, on its own.
 *
 * An agent that speaks the Agent Client Protocol reads JSON-RPC from stdin and
 * writes it to stdout, one message per line. Everything in this file is pure:
 * framing in, framing out, and the shape of the notifications a turn produces.
 * The process that carries it lives in `session.ts`, so the parsing can be
 * tested without spawning anything.
 */

export const ACP_PROTOCOL_VERSION = 1;
export const MAX_TOOL_ID_LENGTH = 256;
export const MAX_TOOL_TITLE_LENGTH = 512;

function toolLabel(value: unknown, limit: number): string | undefined {
  if (typeof value !== "string") return undefined;
  const clean = sanitizeUntrusted(value.slice(0, limit));
  return value.length > limit ? `${clean.slice(0, limit - 1)}…` : clean;
}

export interface JsonRpcMessage {
  jsonrpc: "2.0";
  id?: number | string;
  method?: string;
  params?: unknown;
  result?: unknown;
  error?: { code: number; message: string; data?: unknown };
}

/** One line of stdout, or nothing when the line is not a message. */
export function parseMessage(line: string): JsonRpcMessage | undefined {
  const trimmed = line.trim();
  if (!trimmed || !trimmed.startsWith("{")) return undefined;
  try {
    const parsed = JSON.parse(trimmed) as JsonRpcMessage;
    return parsed.jsonrpc === "2.0" ? parsed : undefined;
  } catch {
    // Agents write human-readable noise to stdout too — a banner, a warning.
    // A line that is not JSON is not an error, it is not for us.
    return undefined;
  }
}

export function encodeMessage(message: JsonRpcMessage): string {
  return `${JSON.stringify(message)}\n`;
}

/** What a `session/update` notification is telling us about a turn. */
export interface SessionUpdate extends SessionInfo {
  currentModeId?: string;
  availableCommands?: AgentCommand[];
  contextUsage?: ReportedContextUsage;
  configOptions?: unknown[];
  sessionId?: string;
  /** Assistant text to show, if this update carries any. */
  text?: string;
  /** Optional opaque ACP v1 message identity; never infer it from the prose. */
  messageId?: string;
  /** Reasoning rather than answer: shown, but not part of the reply. */
  thought?: boolean;
  /** A new tool starts a new response segment; background tool updates do not. */
  startsTool?: boolean;
  /** A tool the agent is running, if this update is about one. */
  tool?: { title?: string; status?: string; kind?: string; toolCallId?: string; delegation?: DelegationDetails; details?: ToolActivityDetails; pictures?: ReturnedPicture[] };
  /** The session of the subagent this tool started. */
  startedSession?: string;
  /** A plan or todo list the agent reported for this turn. */
  plan?: RunTask[];
}

function textFromContent(content: unknown): string | undefined {
  if (typeof content === "string") return content;
  if (!content || typeof content !== "object") return undefined;
  const record = content as { type?: unknown; text?: unknown };
  if (record.type === "text" && typeof record.text === "string") return record.text;
  return undefined;
}

/**
 * Read one `session/update` notification.
 *
 * The protocol carries several update kinds on one method, distinguished by
 * `sessionUpdate`. Only the ones a reader sees are lifted here; the rest are
 * not errors, they are simply not shown.
 */
export function readSessionUpdate(params: unknown): SessionUpdate | undefined {
  if (!params || typeof params !== "object") return undefined;
  const record = params as { sessionId?: unknown; update?: unknown };
  const sessionId = typeof record.sessionId === "string" ? record.sessionId : undefined;
  const update = record.update;
  if (!update || typeof update !== "object") return undefined;
  const kind = (update as { sessionUpdate?: unknown }).sessionUpdate;
  if (kind === "current_mode_update") {
    const mode = (update as { currentModeId?: unknown }).currentModeId;
    return typeof mode === "string" && mode.length > 0 && mode.length <= 128 ? { sessionId, currentModeId: mode } : undefined;
  }
  if (kind === "available_commands_update") return { sessionId, availableCommands: readAgentCommands((update as { availableCommands?: unknown }).availableCommands) };
  if (kind === "usage_update") return { sessionId, contextUsage: readReportedContextUsage(update) };
  if (kind === "config_option_update") {
    const options = (update as { configOptions?: unknown }).configOptions;
    return Array.isArray(options) ? { sessionId, configOptions: options.slice(0, 32) } : undefined;
  }

  if (kind === "agent_message_chunk" || kind === "agent_thought_chunk") {
    const text = textFromContent((update as { content?: unknown }).content);
    if (text === undefined) return undefined;
    const messageId = (update as { messageId?: unknown }).messageId;
    return {
      sessionId, text, thought: kind === "agent_thought_chunk",
      // Keep one bounded, exact identifier. Truncating IDs can merge messages.
      ...(typeof messageId === "string" && messageId.length <= 1024 ? { messageId } : {}),
    };
  }

  if (kind === "session_info_update") {
    const info = readSessionInfo(update);
    return info && { sessionId, ...info };
  }

  if (kind === "plan") {
    const plan = readPlanEntries(update);
    return plan ? { sessionId, plan } : undefined;
  }

  if (kind === "tool_call" || kind === "tool_call_update") {
    const tool = update as { title?: unknown; status?: unknown; kind?: unknown; toolCallId?: unknown; rawInput?: unknown; rawOutput?: unknown };
    const title = toolLabel(tool.title, MAX_TOOL_TITLE_LENGTH);
    // IDs are opaque. Dropping an oversized ID is safe; truncating it can
    // merge unrelated tools. Bound display metadata before emitting it too.
    const toolCallId = typeof tool.toolCallId === "string" && tool.toolCallId.length <= MAX_TOOL_ID_LENGTH ? tool.toolCallId : undefined;
    if (!title && !toolCallId) return undefined;
    const delegation = readDelegationDetails(tool);
    const details = readToolActivityDetails(tool);
    const started = delegation?.background ? startedSession(tool.rawOutput) : undefined;
    const pictures = returnedPictures((tool as { content?: unknown }).content);
    const todo = /todo/i.test(title ?? "")
      ? readPlanEntries(tool.rawInput) ?? readPlanEntries(tool.rawOutput)
      : undefined;
    return {
      sessionId,
      ...(kind === "tool_call" ? { startsTool: true } : {}),
      ...(started ? { startedSession: started } : {}),
      tool: { title, status: toolLabel(tool.status, 64), toolCallId,
        ...(typeof tool.kind === "string" && /^(read|edit|delete|move|search|execute|think|fetch|switch_mode|other)$/u.test(tool.kind) ? { kind: tool.kind } : {}),
        ...(delegation ? { delegation } : {}), ...(Object.keys(details).length ? { details } : {}), ...(pictures.length ? { pictures } : {}) },
      ...(todo ? { plan: todo } : {}),
    };
  }

  return undefined;
}

/** How a turn ended, from the `session/prompt` result. */
export function readStopReason(result: unknown): string | undefined {
  if (!result || typeof result !== "object") return undefined;
  const reason = (result as { stopReason?: unknown }).stopReason;
  return typeof reason === "string" ? reason : undefined;
}

/** What a stop reason means for the run that carried the turn. */
export interface TurnOutcome {
  /** One of the three the engine acts on; anything else leaves a run running. */
  status: "completed" | "failed" | "cancelled";
  /** Why, when the turn did not simply finish. */
  error?: string;
}

/*
 * A turn that stopped early is not a turn that finished.
 *
 * A refusal or an output limit resolves the prompt exactly like a finished
 * turn; only the reason tells them apart.
 *
 * An unknown reason is still a reason the turn did not finish, so it fails
 * rather than passing as success. The text is echoed back to the person, and
 * it comes from the agent process, so it is sanitised and clamped to the
 * identifier shape these values actually have.
 */
export function turnOutcome(stopReason: string | undefined): TurnOutcome {
  switch (stopReason) {
    // No reason given is the older behaviour, and means the turn simply ended.
    case undefined:
    case "":
    case "end_turn":
      return { status: "completed" };
    case "cancelled":
    case "canceled":
      return { status: "cancelled", error: "The turn was cancelled." };
    case "refusal":
      return { status: "failed", error: "The agent declined to continue this turn." };
    case "max_tokens":
      return {
        status: "failed",
        error: "The agent reached its output limit before finishing this turn.",
      };
    case "max_turn_requests":
      return {
        status: "failed",
        error: "The agent reached its limit on tool calls before finishing this turn.",
      };
    default:
      return { status: "failed", error: `The agent stopped early: ${readableReason(stopReason)}.` };
  }
}

/*
 * Stop reasons are enum-like identifiers, so anything outside that shape is
 * not a stop reason and has no business being shown as one.
 */
function readableReason(reason: string): string {
  const cleaned = sanitizeUntrusted(reason, { maxChars: 60, singleLine: true })
    .replace(/[^A-Za-z0-9 _-]/g, "")
    .trim();
  return cleaned || "no reason given";
}

/**
 * A permission request, as Capsule's approval prompt needs it.
 *
 * The agent blocks until this is answered, so a request that cannot be read is
 * worse than one that is denied — it hangs the turn. Anything unrecognised
 * returns undefined and the caller refuses it.
 */
export interface PermissionOption {
  optionId: string;
  name: string;
  kind?: string;
}

export interface PermissionRequest {
  sessionId?: string;
  title: string;
  options: PermissionOption[];
  details: ApprovalToolDetails;
}

export function readPermissionRequest(params: unknown): PermissionRequest | undefined {
  if (!params || typeof params !== "object") return undefined;
  const record = params as { sessionId?: unknown; toolCall?: unknown; options?: unknown };
  if (!Array.isArray(record.options)) return undefined;
  const options = record.options
    .slice(0, 64)
    .map((option): PermissionOption | undefined => {
      if (!option || typeof option !== "object") return undefined;
      const row = option as { optionId?: unknown; name?: unknown; kind?: unknown };
      // Do not truncate an action identifier and accidentally choose another action.
      if (typeof row.optionId !== "string" || row.optionId.length > 256) return undefined;
      return {
        optionId: row.optionId,
        name: typeof row.name === "string" ? row.name.slice(0, 256) : row.optionId,
        ...(typeof row.kind === "string" ? { kind: row.kind.slice(0, 64) } : {}),
      };
    })
    .filter((option): option is PermissionOption => Boolean(option));
  if (options.length === 0) return undefined;
  const tool = record.toolCall as { title?: unknown; toolCallId?: unknown; kind?: unknown; locations?: unknown; content?: unknown; rawInput?: unknown } | undefined;
  let truncated = false;
  const excerpt = (value: unknown, limit: number): string => {
    if (typeof value !== "string") return "";
    if (value.length > limit) truncated = true;
    return value.slice(0, limit);
  };
  const locations = (Array.isArray(tool?.locations) ? tool.locations : []).slice(0, 16)
    .flatMap((value) => value && typeof value.path === "string" ? [sanitizeUntrusted(value.path.slice(0, 1024))] : []);
  const pieces = (Array.isArray(tool?.content) ? tool.content : []).slice(0, 8).flatMap((value) => {
    if (value?.type === "diff") {
      const path = excerpt(value.path, 1024);
      const lines = changesAsText([changeBetween(path, excerpt(value.oldText, 8192), excerpt(value.newText, 8192))]);
      return [locations.length === 1 && locations[0] === path && lines ? lines : [path, lines].filter(Boolean).join("\n")];
    }
    if (value?.type === "content" && value.content?.type === "text") return [excerpt(value.content.text, 8192)];
    return [];
  });
  if (tool?.rawInput && typeof tool.rawInput === "object") {
    // Only simple, bounded operation fields. Never render HTML or serialize a
    // whole provider object (which may contain credentials or cyclic values).
    const input = tool.rawInput as Record<string, unknown>;
    for (const key of ["command", "path", "filePath", "url", "description"]) {
      if (typeof input[key] === "string") pieces.push(`${key}: ${excerpt(input[key], 4096)}`);
    }
    for (const [list, key] of [["commands", "command"], ["files", "path"], ["requests", "url"]] as const) {
      const items = listedInput(input[list], key);
      if (!items && input[list] !== undefined) truncated = true;
      for (const item of items ?? []) pieces.push(`${key}: ${excerpt(item, 4096)}`);
    }
  }
  const preview = pieces.join("\n\n");
  const title = typeof tool?.title === "string" ? sanitizeUntrusted(tool.title.slice(0, 512)) : "Run a tool";
  // ACP has no request for a question, so Antigravity asks as a tool named this way, with the answers as its options.
  const asks = typeof tool?.toolCallId === "string" && tool.toolCallId.startsWith("interaction_");
  const call = {
    kind: typeof tool?.kind === "string" ? tool.kind : undefined,
    // Past the command limit, so a title too long to read whole is never matched as a command.
    title: typeof tool?.title === "string" ? tool.title.slice(0, 4097) : undefined,
    rawInput: tool?.rawInput,
    locations,
  };
  const parts = permissionParts(call);
  return {
    sessionId: typeof record.sessionId === "string" ? record.sessionId : undefined,
    title,
    options,
    details: {
      ...(asks ? { questions: [{ id: "answer", question: title, options: options.map(({ name }) => ({ label: name })), multiSelect: false, allowOther: false, secret: false }] } : {}),
      toolCallId: typeof tool?.toolCallId === "string" ? tool.toolCallId.slice(0, 256) : undefined,
      kind: typeof tool?.kind === "string" ? tool.kind.slice(0, 64) : undefined,
      locations, preview: preview ? sanitizeUntrusted(preview.slice(0, 8192)) : undefined,
      truncated: truncated || preview.length > 8192 || (Array.isArray(tool?.content) && tool.content.length > 8),
      canApproveOnce: chooseOption(options, "allow") !== undefined,
      ...exactOperation(tool?.rawInput),
      subject: permissionSubject(call),
      ...(parts ? { parts } : {}),
    },
  };
}

/** The command or address the agent will use, never its title, which may only describe it. */
function exactOperation(rawInput: unknown): Pick<ApprovalToolDetails, "command" | "folder" | "url"> {
  const input = rawInput && typeof rawInput === "object" ? rawInput as Record<string, unknown> : {};
  const { command, url } = permissionSubject({ kind: "execute", rawInput });
  // Only a folder the agent names is known to be where its command starts.
  const folder = [input.cwd, input.workdir].find((value): value is string => typeof value === "string" && value.startsWith("/") && value.length <= 1024);
  return { ...(command && (input.command ?? input.cmd ?? input.commands) !== undefined ? { command: unwrapShell(command), ...(folder ? { folder } : {}) } : {}), ...(url ? { url } : {}) };
}

/**
 * The option to take for a permission decision.
 *
 * Agents name their options freely, so the choice is made on `kind`, which the
 * protocol does define, and only falls back to matching the name.
 */
export function chooseOption(
  options: PermissionRequest["options"],
  decision: "allow" | "deny",
): string | undefined {
  const wanted = decision === "allow" ? "allow" : "reject";
  const byKind = options.find((option) => option.kind === `${wanted}_once`);
  if (byKind) return byKind.optionId;
  const byName = options.find((option) => !option.kind && (
    decision === "allow"
      ? /^(allow|approve|yes)( once)?$/i.test(option.name.trim())
      : /^(reject|deny|no)( once)?$/i.test(option.name.trim())),
  );
  return byName?.optionId;
}

/**
 * The models an agent named when its session opened.
 *
 * ACP returns them from `session/new`, in the shape Capsule's picker already
 * speaks, so there is nothing to translate — only to not throw away.
 */
export function readModelCatalog(value: unknown): AcpModelCatalog | undefined {
  if (!value || typeof value !== "object") return undefined;
  const record = value as { currentModelId?: unknown; availableModels?: unknown };
  if (!Array.isArray(record.availableModels)) return undefined;
  const availableModels = record.availableModels
    .map((entry) => {
      if (!entry || typeof entry !== "object") return undefined;
      const row = entry as { modelId?: unknown; name?: unknown };
      if (typeof row.modelId !== "string" || !row.modelId) return undefined;
      return { modelId: row.modelId, name: typeof row.name === "string" ? row.name : row.modelId };
    })
    .filter((entry): entry is { modelId: string; name: string } => Boolean(entry));
  if (availableModels.length === 0) return undefined;
  return {
    ...(typeof record.currentModelId === "string" ? { currentModelId: record.currentModelId } : {}),
    availableModels,
  };
}

/** One way an agent says it can be signed in, from its `initialize` answer. */
export type AcpAuthMethod =
  /** The agent signs itself in when asked with `authenticate`. */
  | { type: "agent"; id: string; name: string; description?: string }
  /** The same program, run interactively with these args and env; never sent to `authenticate`. */
  | { type: "terminal"; id: string; name: string; description?: string; args: string[]; env: Record<string, string> };

export interface AcpAuthReport {
  methods: AcpAuthMethod[];
  /** The agent advertised `agentCapabilities.auth.logout`. */
  logout: boolean;
}

const MAX_AUTH_METHODS = 16;
const MAX_AUTH_ARGS = 32;
const MAX_AUTH_ENV = 32;

function plainString(value: unknown, limit: number): value is string {
  return typeof value === "string" && value.length <= limit && !value.includes("\0");
}

function readAuthMethod(value: unknown): AcpAuthMethod | undefined {
  if (!value || typeof value !== "object") return undefined;
  const row = value as { id?: unknown; name?: unknown; description?: unknown; type?: unknown; args?: unknown; env?: unknown };
  // The id goes back to the agent verbatim, so an oversized one is dropped, never cut.
  if (!plainString(row.id, 256) || !row.id) return undefined;
  const name = typeof row.name === "string" && row.name.trim()
    ? sanitizeUntrusted(row.name, { maxChars: 120, singleLine: true })
    : row.id;
  const description = typeof row.description === "string" && row.description.trim()
    ? sanitizeUntrusted(row.description, { maxChars: 400, singleLine: true })
    : undefined;
  const label = { id: row.id, name, ...(description ? { description } : {}) };
  if (row.type === undefined || row.type === "agent") return { type: "agent", ...label };
  if (row.type !== "terminal") return undefined;
  const args = row.args ?? [];
  if (!Array.isArray(args) || args.length > MAX_AUTH_ARGS || !args.every((arg) => plainString(arg, 1024))) return undefined;
  const env = row.env ?? {};
  if (!env || typeof env !== "object" || Array.isArray(env)) return undefined;
  const entries = Object.entries(env as Record<string, unknown>);
  if (entries.length > MAX_AUTH_ENV || !entries.every(([, item]) => plainString(item, 4096))) return undefined;
  return { type: "terminal", ...label, args: [...(args as string[])], env: safeAgentEnv(Object.fromEntries(entries) as Record<string, string>) };
}

/**
 * The sign-in methods and logout support an agent reported in `initialize`.
 *
 * Methods of a type Capsule does not run are left out rather than shown as
 * something it cannot do. A terminal method's env loses the keys an agent may
 * not set on its own (PATH, loader and proxy variables).
 */
export function readAuthReport(initialize: unknown): AcpAuthReport {
  const record = initialize && typeof initialize === "object" ? initialize as { authMethods?: unknown; agentCapabilities?: unknown } : {};
  const methods: AcpAuthMethod[] = [];
  const seen = new Set<string>();
  for (const value of Array.isArray(record.authMethods) ? record.authMethods.slice(0, MAX_AUTH_METHODS) : []) {
    const method = readAuthMethod(value);
    if (!method || seen.has(method.id)) continue;
    seen.add(method.id);
    methods.push(method);
  }
  const auth = (record.agentCapabilities as { auth?: unknown } | undefined)?.auth;
  const logout = Boolean(auth && typeof auth === "object" && (auth as { logout?: unknown }).logout);
  return { methods, logout };
}
