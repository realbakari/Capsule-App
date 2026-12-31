import type { ChildProcessWithoutNullStreams } from "node:child_process";
import { endLeftovers, onEnded, spawnCommand as spawn, stopChild } from "@capsule/process";
import { randomBytes } from "node:crypto";
import { EventEmitter } from "node:events";
import { existsSync } from "node:fs";
import { StringDecoder } from "node:string_decoder";

import type { AcpModelCatalog, AgentQuestionAnswers, DelegationDetails, HarnessPreset, ApprovalToolDetails, AgentCapabilityReport, ReportedContextUsage, ReportedTurnUsage, AgentPromptBlock, AgentCommand, PermissionSubject, ReportedGoal, RunTask } from "@capsule/shared";
import { mcpElicitationRefusal, readAgentCapabilities, readMcpElicitation, readReportedTurnUsage, type ReturnedPictures, type ToolActivityDetails } from "@capsule/shared";
import { withDeadline } from "./deadline.js";
import { CHILD_UPDATE, CLIENT_EXTENSIONS, commandsRunAfter, readChildUpdate } from "./extensions.js";
import { AcpRpcError, AgentTimeoutError, authRequiredOr, refusedServersOr, settingSignInOr, busyOr, readCliError } from "./errors.js";
import { FrameReader, MAX_FRAME_BYTES, type OversizedFrame } from "./frames.js";
import {
  ACP_PROTOCOL_VERSION,
  chooseOption,
  encodeMessage,
  parseMessage,
  readPermissionRequest,
  readSessionUpdate,
  readStopReason,
  type JsonRpcMessage,
  readModelCatalog,
  readModeOption,
  readAuthReport,
  LEGACY_MODE_CONFIG_ID,
  type AcpAuthReport,
} from "./protocol.js";

/** How long an agent and what it started get to end by themselves once asked. */
const CLOSE_GRACE_MS = 3_000;

/*
 * One coding agent, spoken to directly.
 *
 * Capsule's usual route to a CLI is OpenClaw's ACP bridge. This is the same
 * protocol without the bridge: Capsule spawns the CLI itself and talks to it
 * over its own stdin and stdout. The CLI keeps the coding loop; Capsule keeps
 * the workspace. What changes is only who carries the messages.
 */

/** Where an agent saves which messages it has read. `ids` are in the order of the messages. */
export interface SteerTranscript { projects: string; sessionId: string; ids: readonly string[] }
export interface SteerReport { unread: readonly string[]; transcript?: SteerTranscript }

export interface DirectAcpEvents {
  /** A native adapter's cached subscription observation changed. Not turn usage. */
  "subscription-usage": () => void;
  configuration: () => void;
  /** `model` names the one the context's limit belongs to, where the agent says. */
  usage: (payload: { context?: ReportedContextUsage; model?: string; turn?: ReportedTurnUsage }) => void;
  /** Assistant text as it arrives. */
  text: (payload: { text: string; thought: boolean }) => void;
  /** Finish the current prose segment, not the turn or the coding session. */
  "message-end": () => void;
  /** A tool the agent is running, for the work log. */
  tool: (payload: { title: string; status?: string; kind?: string; toolCallId?: string; delegation?: DelegationDetails; details?: ToolActivityDetails } & ReturnedPictures) => void;
  /** A call an earlier turn left running is over. It adds nothing to the turn that runs now. */
  "call-ended": (payload: { toolCallId: string }) => void;
  /** What has arrived of the message being written is not part of the reply: the agent started it again. */
  "text-withdrawn": () => void;
  /** What the agent expects the person to ask next, said once a turn has ended. */
  suggestion: (payload: { text: string }) => void;
  /** A plan or todo list the agent reported for this turn. */
  plan: (payload: { entries: RunTask[] }) => void;
  /** The agent wants permission and is blocked until it is answered. */
  permission: (payload: {
    title: string;
    details?: ApprovalToolDetails;
    canApproveOnce?: boolean;
    /** Agent-side resolution or replacement invalidates an unanswered UI request. */
    settled?: Promise<void>;
    allow: () => void;
    deny: () => void;
    /** End an unanswered request without recording a user decision. */
    cancel: () => void;
    /** Present when the request may outlive its turn, as a background subagent's can. Asks again, as a turn of the agent's own. */
    carry?: () => void;
    /** Present when `details.questions` is: answer them instead of allowing. */
    /** `files` are the exact paths named in the answers, which the person means the agent to read. */
    answer?: (answers: import("@capsule/shared").AgentQuestionAnswers, files?: readonly string[]) => void;
  }) => void;
  /**
   * The agent started a turn nobody sent, such as a report on background work
   * that finished after the user's turn. Its events follow as a turn's do, and
   * `finished` settles when it ends.
   */
  wake: (payload: { finished: Promise<{ stopReason?: string }>; detail?: string }) => void;
  /** The agent summarised its own context to keep going. */
  compaction: (payload: { trigger: "auto" | "manual"; tokensBefore?: number }) => void;
  /**
   * Something about the turn worth one line: what was declined for the person,
   * or, with `waiting`, why nothing is happening right now. Output ends that one.
   */
  notice: (payload: { text: string; waiting?: boolean }) => void;
  /** Messages sent into a turn that was stopped before the agent read them. They were withdrawn, never run. */
  unread: (payload: { texts: readonly string[] }) => void;
  /** The messages sent into this turn that the agent has not read, each time that changes. Empty once the turn is over. */
  steers: (payload: SteerReport) => void;
  /** How the agent's goal stands now. Only agents that keep one emit it. */
  goal: (payload: ReportedGoal) => void;
  /** The process ended. */
  exit: (payload: { code: number | null; stderr: string }) => void;
}

const DEFAULT_TIMEOUT_MS = 30_000;
/** Loading a saved session replays its whole history first; a long one takes minutes, not seconds. */
const RESUME_TIMEOUT_MS = 180_000;
/** ACP has no end for a turn the agent starts itself, so it is over once nothing more has come for this long. */
const QUIET_MS = 5_000;
/** The same while a tool it started has not said it finished, or it is still after a goal. */
const QUIET_AT_WORK_MS = 60_000;
/** How long a command may take to say its first word. */
const FIRST_WORD_MS = 30_000;
/** `authenticate` may open a browser and wait for the person to finish there. */
const AUTHENTICATE_TIMEOUT_MS = 5 * 60_000;
/** Closing a session nobody used is a courtesy to the agent. It never holds up the person. */
const DISCARD_TIMEOUT_MS = 1_000;
/** The largest prompt sent. What is read back has its own, larger limit: frames.ts. */
const MAX_PROMPT_BYTES = 4 * 1024 * 1024;
// Protocol normalization caps each key/title pair at 768 code units. Combined
// with this count limit, cached string payloads stay below 768 KiB of UTF-8.
export const MAX_CACHED_TOOLS = 256;

interface Ruling { decision: "deny" | "ask"; reason: string }

export interface DirectAcpOptions {
  command: string;
  /** What the person calls this agent, for errors they read. */
  name?: string;
  args: string[];
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  /** How long to wait for a reply to a request. A prompt is exempt. */
  timeoutMs?: number;
  /** How long a turn the agent started itself stays open with nothing said. */
  quietMs?: number;
  /*
   * MCP servers to offer the agent when the session opens. Every ACP agent
   * takes stdio servers; HTTP ones go only to an agent that reports
   * `mcpCapabilities.http` during initialization.
   */
  mcpServers?: AcpMcpServer[];
  withheld?: HarnessPreset["withheld"];
  ownServersWin?: HarnessPreset["ownServersWin"];
  /** For Claude: where a project's settings come from instead of `cwd`, and the rules of `cwd` that still make it ask or refuse. */
  projectConfig?: { root: string; deny: string[]; ask: string[] };
  /** For an agent that says what it is about to do: what the person's own rules hold against it, if anything. */
  ruling?: (subject: PermissionSubject, folder?: string) => Ruling | undefined | Promise<Ruling | undefined>;
}

/** An HTTP MCP server, in the shape `session/new` takes. */
export interface AcpHttpMcpServer {
  type: "http";
  name: string;
  url: string;
  headers?: Array<{ name: string; value: string }>;
}

/** A local MCP server the agent starts itself. `cwd` is not part of ACP; native sessions that take one use it. */
export interface AcpStdioMcpServer {
  name: string;
  command: string;
  args: string[];
  env: Array<{ name: string; value: string }>;
  cwd?: string;
}

export type AcpMcpServer = AcpHttpMcpServer | AcpStdioMcpServer;

/** What `session/new` receives: stdio always, HTTP only when the agent said it takes it. */
export function sessionMcpServers(servers: readonly AcpMcpServer[], httpMcp: boolean | undefined): unknown[] {
  return servers.flatMap((server): unknown[] => "command" in server
    ? [{ name: server.name, ...inFolder(server), env: server.env }]
    : httpMcp === true ? [{ ...server, headers: server.headers ?? [] }] : []);
}

/**
 * ACP's stdio server has no `cwd`, so a shell enters the folder and then
 * becomes the server. Folder, command and arguments go as positional
 * parameters: nothing in them is read as shell text. Windows has no such
 * shell; there the server starts in the conversation's folder.
 */
function inFolder({ command, args, cwd }: AcpStdioMcpServer): { command: string; args: string[] } {
  if (!cwd || process.platform === "win32") return { command, args };
  return { command: "/bin/sh", args: ["-c", 'CDPATH= cd -- "$1" && shift && exec "$@"', "capsule-mcp", cwd, command, ...args] };
}

export class DirectAcpSession {
  private readonly emitter = new EventEmitter();
  private child: ChildProcessWithoutNullStreams | undefined;
  private readonly frames = new FrameReader((line) => this.readFrame(line), (frame) => this.skipFrame(frame));
  private readonly decoder = new StringDecoder("utf8");
  private stderr = "";
  private nextId = 1;
  private readonly pending = new Map<
    number,
    { resolve: (value: unknown) => void; reject: (error: Error) => void; timer?: NodeJS.Timeout }
  >();
  private acpSessionId: string | undefined;
  private acpModels: AcpModelCatalog | undefined;
  private legacyModels: AcpModelCatalog | undefined;
  private legacyModel: AgentCapabilityReport["configOptions"][number] | undefined;
  private legacyMode: ReturnType<typeof readModeOption>;
  private modeRevision = 0;
  private initialization: unknown;
  private capabilityReport?: AgentCapabilityReport;
  private authReport?: AcpAuthReport;
  private contextReport?: ReportedContextUsage;
  private commandReport?: AgentCommand[];
  private pendingCommands?: { sessionId: string; commands: AgentCommand[] };
  private pendingMode?: { sessionId: string; modeId: string };
  private closed = false;
  private closing?: Promise<void>;
  private turn: Promise<unknown> | undefined;
  /** A turn the agent started itself: what it says with no prompt open. */
  private wake?: { finish(stopReason?: string, error?: Error): void; tools: Set<string>; heard: boolean; /** The person began it. */ asked: boolean; timer?: NodeJS.Timeout };
  /** It has said or done something since the last prompt. */
  private heard = false;
  /** The goal it holds, as it last put it. */
  private goal?: ReportedGoal;
  /** It has been asked something, and was not stopped since. Only then is what it says unasked a report. */
  private mayWake = false;
  /** A step was the last thing it did, and what it makes of that is still to come. */
  private midway = false;
  private cancelling = false;
  private restoring = false;
  private reopening?: Promise<void>;
  /** Ends the names of the servers given to an agent whose own files win. A project cannot know it, so it cannot take such a name. */
  private readonly serverMark = `-${randomBytes(6).toString("hex")}`;
  /** What the session was opened with, to open it again. */
  private setup?: { cwd: string; mcpServers: unknown[] };
  /** The calls that started subagents, by the subagent's own session. */
  private readonly helpers = new Map<string, { toolCallId: string; title: string }>();
  private setting = false;
  private configurationRevision = 0;
  private configurationNotice?: ReturnType<typeof setTimeout>;
  private hasMessageText = false;
  private messageId: string | undefined;
  private readonly permissions = new Map<number | string, () => void>();
  /** What each call said of itself. An update may leave out what has not changed. */
  private readonly toolCalls = new Map<string, { title?: string; kind?: string; locations?: string[] }>();

  get busy(): boolean { return Boolean(this.turn || this.wake); }
  get reportedCapabilities(): AgentCapabilityReport | undefined { return this.capabilityReport; }
  get reportedContext(): ReportedContextUsage | undefined { return this.contextReport; }
  get reportedCommands() { return this.commandReport; }
  /** Sign-in methods and logout support from `initialize`. */
  get reportedAuth(): AcpAuthReport | undefined { return this.authReport; }

  constructor(private readonly options: DirectAcpOptions) {}

  on<K extends keyof DirectAcpEvents>(event: K, handler: DirectAcpEvents[K]): () => void {
    this.emitter.on(event, handler as (...args: unknown[]) => void);
    return () => this.emitter.off(event, handler as (...args: unknown[]) => void);
  }

  /** The agent's own id for this conversation, once it has one. */
  get sessionId(): string | undefined {
    return this.acpSessionId;
  }

  /** The models this agent will run, as it named them when the session opened. */
  get models(): AcpModelCatalog | undefined {
    return this.acpModels;
  }

  get running(): boolean {
    return Boolean(this.child) && !this.closed;
  }

  /**
   * Start the agent and initialize it, without opening a conversation: what
   * signing in needs. Returns the methods it offered.
   */
  async handshake(): Promise<AcpAuthReport> {
    await this.initialize();
    return this.authReport!;
  }

  /** ACP `authenticate` with one of the agent's own methods. Terminal methods are run by the user, never sent here. */
  async authenticate(methodId: string): Promise<void> {
    const method = this.authReport?.methods.find((item) => item.id === methodId);
    if (!method) throw new Error(`${this.options.name ?? "The agent"} does not offer that sign-in method.`);
    if (method.type !== "agent") throw new Error("This sign-in method runs in a terminal, not through the agent.");
    await this.request("authenticate", { methodId }, { timeoutMs: AUTHENTICATE_TIMEOUT_MS });
  }

  async logout(): Promise<void> {
    if (!this.authReport?.logout) throw new Error(`${this.options.name ?? "The agent"} does not support signing out from Capsule.`);
    await this.request("logout", {});
  }

  private async initialize(): Promise<unknown> {
    if (this.closed) throw new Error("This agent session was closed. Start a new one.");
    if (this.child) throw new Error("This session is already running.");
    // Node reports a missing folder as a missing program, which reads as "install the CLI".
    if (this.options.cwd && !existsSync(this.options.cwd)) throw new Error(`The conversation's folder is gone: ${this.options.cwd}. Put it back or choose another folder, then send again.`);
    const child = spawn(this.options.command, this.options.args, {
      cwd: this.options.cwd,
      env: this.options.env ?? process.env,
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
      // Its own process group on macOS and Linux, so closing reaches what it started too.
      detached: process.platform !== "win32",
    }) as ChildProcessWithoutNullStreams;
    this.child = child;

    child.stdout.on("data", (chunk: Buffer) => this.absorb(this.decoder.write(chunk)));
    child.stderr.on("data", (chunk: Buffer) => {
      // Kept for the error message, capped so a chatty agent cannot grow it
      // without bound over a long session.
      this.stderr = `${this.stderr}${chunk.toString()}`.slice(-4000);
    });
    child.on("error", (error) => this.fail(error));
    // write() does not throw for a broken pipe; it is reported here.
    // A live process with a broken input pipe cannot complete a prompt.
    child.stdin.on("error", (error) => {
      this.fail(new Error(`The agent input pipe failed: ${error.message}`));
      void this.close().catch(() => undefined);
    });
    onEnded(child, (code) => {
      this.closed = true;
      this.frames.clear();
      this.toolCalls.clear();
      if (this.child === child) this.child = undefined;
      this.permissions.clear();
      this.fail(new Error(this.exitReason(code)));
      this.wake?.finish(undefined, new Error(this.exitReason(code)));
      this.emitter.emit("exit", { code, stderr: this.stderr.trim() });
    });

    this.initialization = await this.request("initialize", {
      protocolVersion: ACP_PROTOCOL_VERSION,
      clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, auth: { terminal: true }, elicitation: { form: {} }, _meta: CLIENT_EXTENSIONS },
    });
    const version = (this.initialization as { protocolVersion?: unknown } | null)?.protocolVersion;
    if (typeof version !== "number" || !Number.isSafeInteger(version) || version < 1) {
      throw new Error("The agent returned an invalid ACP protocol version during initialization.");
    }
    if (version !== ACP_PROTOCOL_VERSION) {
      throw new Error(`The agent selected ACP protocol version ${version}, but Capsule supports version ${ACP_PROTOCOL_VERSION}. Use a compatible agent version or update Capsule.`);
    }
    this.authReport = readAuthReport(this.initialization);
    return this.initialization;
  }

  /**
   * Start the agent and open a conversation in `cwd`.
   *
   * Returns the agent's session id. Anything that goes wrong here — the binary
   * missing, a handshake it will not complete, an account it will not serve —
   * throws before a turn is ever sent, so the failure names itself instead of
   * arriving mid-answer.
   */
  async start(resumeSessionId?: string): Promise<string> {
    const capabilities = readAgentCapabilities(await this.initialize());
    const setup = this.setup = {
      cwd: this.options.cwd ?? process.cwd(),
      mcpServers: sessionMcpServers((this.options.mcpServers ?? []).map((server) => this.options.ownServersWin ? { ...server, name: server.name + this.serverMark } : server), capabilities.httpMcp),
    };
    // -32000 here means the account, not the protocol: say so in words the person can act on.
    const agent = this.options.name ?? "The agent";
    const authRequired = (error: unknown) => { throw authRequiredOr(error, agent); };
    let created: unknown;
    if (resumeSessionId) {
      if (resumeSessionId.length > 4096) throw new Error("Saved ACP session identity is invalid.");
      const method = capabilities.resumeSession ? "session/resume" : capabilities.loadSession ? "session/load" : undefined;
      if (!method) throw new Error("This agent cannot resume the saved session. Start a new conversation to begin a fresh agent session; the recorded history is unchanged.");
      this.acpSessionId = resumeSessionId;
      this.restoring = true;
      // Capsule already owns its transcript. Loading must not replay old tools,
      // approvals or messages as activity belonging to the new turn.
      try { created = await this.request(method, { ...setup, sessionId: resumeSessionId }, { timeoutMs: RESUME_TIMEOUT_MS }).catch(authRequired).catch((error: unknown) => { throw busyOr(error); }); }
      finally { this.restoring = false; }
    } else created = await this.request("session/new", setup).catch((error: unknown) => authRequired(setup.mcpServers.length ? refusedServersOr(error, agent) : error));
    const sessionId = resumeSessionId ?? (created as { sessionId?: unknown })?.sessionId;
    if (typeof sessionId !== "string" || !sessionId || sessionId.length > 4096) {
      throw new Error("The agent started but did not open a session.");
    }
    this.acpSessionId = sessionId;
    if (this.pendingCommands?.sessionId === sessionId) this.commandReport = this.pendingCommands.commands;
    this.pendingCommands = undefined;
    this.legacyModels = readModelCatalog((created as { models?: unknown })?.models);
    this.legacyModel = this.legacyModels?.availableModels.length ? {
      id: "capsule:session-model", category: "model", name: "Model", currentValue: this.legacyModels.currentModelId,
      choices: this.legacyModels.availableModels.map((model) => ({ value: model.modelId, name: model.name })),
    } : undefined;
    this.legacyMode = this.options.withheld?.settings.includes("mode") ? undefined : readModeOption((created as { modes?: unknown })?.modes);
    const configuration = (created as { configOptions?: unknown })?.configOptions;
    if (!this.capabilityReport || Array.isArray(configuration)) this.readConfiguration(configuration);
    this.includeLegacyMode();
    this.includeLegacyModel();
    if (this.pendingMode?.sessionId === sessionId) this.updateMode(this.pendingMode.modeId);
    this.pendingMode = undefined;
    // Retain only normalized metadata, not the unbounded handshake response.
    this.initialization = { agentInfo: { name: this.capabilityReport?.name, version: this.capabilityReport?.version },
      agentCapabilities: { promptCapabilities: { image: this.capabilityReport?.images, embeddedContext: this.capabilityReport?.embeddedContext },
        mcpCapabilities: { http: this.capabilityReport?.httpMcp }, loadSession: this.capabilityReport?.loadSession,
        sessionCapabilities: { ...(capabilities.resumeSession ? { resume: {} } : {}), ...(capabilities.closeSession ? { close: {} } : {}) } },
      _meta: { steering: { supported: capabilities.steering } } };
    if (capabilities.steering) this.steer = (instruction) => this.sendIntoTurn(instruction);
    if (commandsRunAfter(this.initialization)) this.clearGoal = async (keep) => {
      // It may hold one from before it was closed and not have said so.
      if (this.goal && keep && this.goal.status !== "active") return;
      this.mayWake = false;
      await this.request("session/prompt", { sessionId: this.acpSessionId, prompt: [{ type: "text", text: keep ? "/goal pause" : "/goal clear" }] });
    };
    return sessionId;
  }

  /**
   * Send a turn and wait for the agent to finish it.
   *
   * No timeout: a turn takes as long as the work takes, and cutting one off
   * because it passed a clock would be the app inventing a failure.
   */
  async prompt(text: string | AgentPromptBlock[]): Promise<{ stopReason?: string }> {
    if (this.reopening) await this.reopening;
    if (!this.acpSessionId) throw new Error("This session has not started.");
    if (this.turn) throw new Error("This agent already has an active turn. Stop it or wait before sending another message.");
    const blocks: AgentPromptBlock[] = typeof text === "string" ? [{ type: "text", text }] : text;
    for (const block of blocks) {
      if (block.type === "image" && this.capabilityReport?.images !== true) throw new Error("This agent did not advertise image prompts. Remove the image or choose a compatible agent.");
      if (block.type === "resource" && this.capabilityReport?.embeddedContext !== true) throw new Error("This agent did not advertise embedded resources. Remove the attachment or choose a compatible agent.");
    }
    if (Buffer.byteLength(JSON.stringify(blocks)) > MAX_PROMPT_BYTES - 8192) throw new Error("The direct prompt exceeds the 4 MB wire budget. Use smaller attachments or less text.");
    this.wake?.finish("end_turn");
    this.cancelling = false;
    this.toolCalls.clear();
    this.heard = false;
    this.midway = false;
    const turn = this.request(
      "session/prompt",
      { sessionId: this.acpSessionId, prompt: blocks },
      { timeoutMs: 0 },
    );
    this.turn = turn;
    try {
      // A sign-in that expires mid-conversation answers the prompt with the same -32000.
      const result = await turn.catch((error: unknown) => { throw authRequiredOr(error, this.options.name ?? "The agent"); });
      const stopReason = readStopReason(result);
      const usage = readReportedTurnUsage((result as { usage?: unknown })?.usage);
      if (usage) this.emitter.emit("usage", { turn: usage });
      if (stopReason !== "end_turn" || this.cancelling || !this.runsAfter(blocks)) return { stopReason };
      this.turn = undefined;
      this.mayWake = true;
      return await this.openWake(false) ?? { stopReason };
    } finally {
      this.endMessage();
      this.cancelPermissions();
      if (this.turn === turn) {
        this.turn = undefined;
        this.mayWake = !this.cancelling;
        this.cancelling = false;
      }
    }
  }

  /** Whether this prompt was only accepted, so that what comes next still belongs to it. */
  private runsAfter(blocks: readonly AgentPromptBlock[]): boolean {
    const name = blocks[0]?.type === "text" ? /^\/(\S+)/u.exec(blocks[0].text)?.[1] : undefined;
    return name !== undefined && name !== "compact" && commandsRunAfter(this.initialization) && Boolean(this.commandReport?.some((command) => command.name === name));
  }

  /** Have the agent let go of its goal, or with `keep` only pause it. Absent for an agent that keeps none. What it says to that is not part of the conversation. */
  clearGoal?: (keep?: boolean) => Promise<void>;

  private reportGoal(goal: ReportedGoal | null): void {
    const before = this.goal;
    this.goal = goal ?? undefined;
    if (goal) this.emitter.emit("goal", goal);
    else if (before && before.status !== "complete") this.emitter.emit("goal", { ...before, status: "ended" });
  }

  /** Put a message into the turn under way. Absent when the agent did not say it takes one. */
  steer?: (text: string) => Promise<void>;

  private async sendIntoTurn(text: string): Promise<void> {
    const result = await this.request("_session/steering", { sessionId: this.acpSessionId, prompt: [{ type: "text", text }] });
    if ((result as { outcome?: unknown } | null)?.outcome !== "injected") throw new Error("The turn has already ended. Send this as your next message.");
  }

  /** Use exact reported IDs and accept only the agent's acknowledged state. */
  async setConfig(configId: string, value: string | boolean): Promise<void> {
    if (!this.acpSessionId || !this.running) throw new Error("Start this agent before changing its settings.");
    if (this.setting) throw new Error("Another agent setting is still being applied. Wait and try again.");
    const option = this.capabilityReport?.configOptions.find((item) => item.id === configId);
    if (!option) throw new Error("This agent no longer reports that setting. Refresh its status.");
    if (option.type === "boolean" ? typeof value !== "boolean" : typeof value !== "string" || !option.choices.some((item) => item.value === value)) {
      throw new Error("Choose one of the values reported by this agent.");
    }
    this.setting = true;
    const revision = this.configurationRevision;
    try {
      if (option === this.legacyModel && typeof value === "string") {
        await this.request("session/set_model", { sessionId: this.acpSessionId, modelId: value });
        if (revision !== this.configurationRevision) throw new Error("The agent changed its configuration. Review the reported model before retrying.");
        option.currentValue = value;
        if (this.legacyModels) this.legacyModels.currentModelId = value;
        this.acpModels = this.legacyModels;
        this.scheduleConfigurationNotice();
        return;
      }
      if (option === this.legacyMode && typeof value === "string") {
        const modeRevision = this.modeRevision;
        await this.request("session/set_mode", { sessionId: this.acpSessionId, modeId: value });
        // A mode notification during the request supersedes its acknowledgement.
        if (modeRevision === this.modeRevision) this.updateMode(value);
        if (this.legacyMode?.currentValue !== value) throw new Error("The agent reports a different mode. Its reported setting has been retained.");
        return;
      }
      const response = await this.request("session/set_config_option", { sessionId: this.acpSessionId, configId, value,
        ...(option.type === "boolean" ? { type: "boolean" } : {}) });
      const options = (response as { configOptions?: unknown } | null)?.configOptions;
      if (!Array.isArray(options)) throw new Error("The agent did not return its configuration after the change. Refresh status before retrying.");
      // A notification delivered during the request is newer authoritative
      // state. Do not let a delayed response restore old dependent options.
      if (revision === this.configurationRevision) this.readConfiguration(options);
      const confirmed = this.capabilityReport?.configOptions.find((item) => item.id === configId);
      if ((confirmed?.type === "boolean" ? confirmed.booleanValue : confirmed?.currentValue) !== value) {
        throw new Error("The agent reports a different value. Its reported setting has been retained.");
      }
    } catch (error) {
      // A model can need a sign-in of its own.
      throw settingSignInOr(error, this.options.name ?? "The agent");
    } finally { this.setting = false; }
  }

  /** Ask the agent to stop the turn it is on. */
  async cancel(): Promise<void> {
    if (!this.acpSessionId || !this.child) return;
    this.cancelling = true;
    this.cancelPermissions();
    this.notify("session/cancel", { sessionId: this.acpSessionId });
    this.mayWake = false;
    const { turn, wake } = this;
    wake?.finish("cancelled");
    if (!turn) return wake && this.reopen();
    await withDeadline(turn.then(() => undefined, () => undefined), DEFAULT_TIMEOUT_MS,
      () => new Error("The agent has not confirmed cancellation. It may still be working; close the agent to stop its process."));
  }

  /**
   * `session/cancel` ends a turn that was sent. One the agent began itself goes
   * on, unseen, until its session is closed, so close it and open it again.
   */
  private reopen(): Promise<void> | undefined {
    const { closeSession, resumeSession } = this.capabilityReport ?? {};
    if (!closeSession || !resumeSession) return;
    const session = { sessionId: this.acpSessionId };
    this.restoring = true;
    return this.reopening = this.request("session/close", session)
      .then(() => this.request("session/resume", { ...this.setup, ...session }))
      // Without its session the agent is no use. The next message starts it again from the saved one.
      .then(() => undefined, () => this.close())
      .finally(() => { this.restoring = false; this.reopening = undefined; });
  }

  /** End a session nobody used. An agent that saves its sessions would otherwise keep an empty one. */
  async discard(): Promise<void> {
    if (this.acpSessionId && this.capabilityReport?.closeSession) {
      await this.request("session/close", { sessionId: this.acpSessionId }, { timeoutMs: DISCARD_TIMEOUT_MS }).catch(() => undefined);
    }
    await this.close();
  }

  /** End the conversation and the process with it. */
  close(): Promise<void> {
    if (this.closing) return this.closing;
    const closing = this.closeProcess();
    this.closing = closing;
    void closing.catch(() => { if (this.closing === closing) this.closing = undefined; });
    return closing;
  }

  private async closeProcess(): Promise<void> {
    clearTimeout(this.configurationNotice);
    this.configurationNotice = undefined;
    this.cancelPermissions();
    this.closed = true;
    // The quiet while it goes is not the end of its report: the exit ends that.
    clearTimeout(this.wake?.timer);
    const child = this.child;
    if (!child) return;
    child.stdin.end();
    const askedAt = Date.now();
    await new Promise<void>((resolve, reject) => {
      const force = setTimeout(() => stopChild(child, "SIGKILL", true), CLOSE_GRACE_MS);
      const timeout = setTimeout(() => {
        clearTimeout(force);
        reject(new Error("The agent process has not exited. It may still be working."));
      }, 10_000);
      child.once("close", () => { clearTimeout(force); clearTimeout(timeout); resolve(); });
      stopChild(child, "SIGTERM", true);
    });
    await endLeftovers(child, askedAt + CLOSE_GRACE_MS);
  }

  private exitReason(code: number | null): string {
    /*
     * The line that says what went wrong, not the last line printed. Taking
     * the last one surfaced a CLI's usage footer as the failure: a thread
     * whose only explanation was "For more information, try '--help'."
     */
    const detail = readCliError(this.stderr);
    if (detail) return detail;
    return code === null
      ? `${this.options.command} stopped before answering.`
      : `${this.options.command} exited with code ${code}.`;
  }

  private fail(error: Error): void {
    for (const [, entry] of this.pending) {
      if (entry.timer) clearTimeout(entry.timer);
      entry.reject(error);
    }
    this.pending.clear();
  }

  private absorb(chunk: string): void {
    if (!this.closed) this.frames.push(chunk);
  }

  private readFrame(line: string): void {
    const message = parseMessage(line);
    if (!message || this.closed) return;
    try { this.handle(message); }
    catch {
      // The message was read; something listening to it failed. That is not the
      // agent's fault, so its process and its turn carry on. Listeners report
      // their own failures.
    }
  }

  /** Only a request whose own answer was too large fails. Anything else is skipped and the turn goes on. */
  private skipFrame(frame: OversizedFrame): void {
    if (this.closed || frame.kind === "other") return;
    if (frame.kind === "request") { this.respondError(frame.id, "The request is larger than Capsule reads."); return; }
    const entry = this.pending.get(frame.id as number);
    if (!entry) return;
    this.pending.delete(frame.id as number);
    if (entry.timer) clearTimeout(entry.timer);
    entry.reject(new Error(`${this.options.name ?? "The agent"} sent a reply Capsule couldn't read.`, { cause: `Oversized answer: over ${MAX_FRAME_BYTES} bytes` }));
  }

  private handle(message: JsonRpcMessage): void {
    if (message.id !== undefined && (message.result !== undefined || message.error)) {
      const entry = this.pending.get(message.id as number);
      if (!entry) return;
      this.pending.delete(message.id as number);
      if (entry.timer) clearTimeout(entry.timer);
      if (message.error) entry.reject(new AcpRpcError(message.error.message, typeof message.error.code === "number" ? message.error.code : 0, message.error.data));
      else entry.resolve(message.result);
      return;
    }

    if (message.method === "session/update") {
      const update = readSessionUpdate(message.params);
      // Notifications can share the session/new response's stdout chunk. The
      // response promise has not resumed yet, so retain just this bounded list
      // until the returned session identity can be checked.
      if (!this.acpSessionId && update?.sessionId && update.availableCommands) {
        this.pendingCommands = { sessionId: update.sessionId, commands: update.availableCommands };
        return;
      }
      if ((!this.acpSessionId || this.restoring) && update?.sessionId && update.currentModeId) {
        this.pendingMode = { sessionId: update.sessionId, modeId: update.currentModeId };
        return;
      }
      if (!update || (update.sessionId && update.sessionId !== this.acpSessionId)) return;
      if (update.sessionId === this.acpSessionId && update.currentModeId) this.updateMode(update.currentModeId);
      if (update.sessionId === this.acpSessionId && update.availableCommands) {
        this.commandReport = update.availableCommands;
        this.scheduleConfigurationNotice();
      }
      if (this.restoring) {
        if (update.configOptions) this.readConfiguration(update.configOptions);
        // From before. The conversation already shows how it stands, but it can still be let go.
        if (update.goal !== undefined) this.goal = update.goal ?? undefined;
        return;
      }
      if (update.startsTool || (update.text?.trim() && !update.thought)) {
        this.heard = true;
        if (this.wake) this.wake.heard = true;
        else if (!this.turn) void this.openWake()?.catch(() => undefined);
      }
      if (update.goal !== undefined) this.reportGoal(update.goal);
      if (this.wake && update.tool?.toolCallId) {
        if (update.startsTool) this.wake.tools.add(update.tool.toolCallId);
        if (/^(?:completed|failed)$/u.test(update.tool.status ?? "")) this.wake.tools.delete(update.tool.toolCallId);
      }
      if (update.tool?.toolCallId) this.midway = true;
      else if (update.text?.trim() && !update.thought) this.midway = false;
      this.keepWake();
      // Prefer the agent's message identity. Older agents omit it, so new
      // tools remain a fallback boundary. Background status updates never
      // split a streamed word or code block.
      if ((update.startsTool && this.messageId === undefined) || (update.thought && update.text)) this.endMessage();
      if (update.sessionId === this.acpSessionId) {
        if (update.configOptions) this.readConfiguration(update.configOptions);
        if (update.contextUsage && JSON.stringify(update.contextUsage) !== JSON.stringify(this.contextReport)) {
          this.contextReport = update.contextUsage;
          this.emitter.emit("usage", { context: update.contextUsage });
        }
      }
      // Said with no turn to belong to, it would start the next reply.
      if (update.text !== undefined && this.busy) {
        if (!update.thought) {
          if (update.messageId !== undefined && update.messageId !== this.messageId) this.endMessage();
          if (update.messageId !== undefined) this.messageId = update.messageId;
          if (update.text) this.hasMessageText = true;
        }
        this.emitter.emit("text", { text: update.text, thought: Boolean(update.thought) });
      }
      if (update.plan) this.emitter.emit("plan", { entries: update.plan });
      if (update.waiting && this.busy) this.emitter.emit("notice", { text: update.waiting, waiting: true });
      if (update.notice) this.emitter.emit("notice", { text: update.notice });
      if (update.compacted) this.emitter.emit("compaction", { trigger: update.compacted });
      if (update.tool) {
        const { toolCallId, title } = update.tool;
        const before = toolCallId ? this.toolCalls.get(toolCallId) : undefined;
        const kind = update.tool.kind ?? before?.kind;
        const files = update.tool.details?.changes?.map((change) => change.path) ?? update.tool.details?.locations;
        const locations = files ?? before?.locations;
        if (toolCallId) {
          this.toolCalls.set(toolCallId, { title: title || before?.title, kind, locations });
          while (this.toolCalls.size > MAX_CACHED_TOOLS) this.toolCalls.delete(this.toolCalls.keys().next().value!);
        }
        const named = title || before?.title || "Run a tool";
        if (toolCallId && update.startedSession) {
          this.helpers.set(update.startedSession, { toolCallId, title: named });
          if (this.helpers.size > MAX_CACHED_TOOLS) this.helpers.delete(this.helpers.keys().next().value!);
        }
        this.emitter.emit("tool", { ...update.tool, title: named, ...(kind ? { kind } : {}), ...(locations && !files ? { details: { ...update.tool.details, locations } } : {}) });
      }
      return;
    }

    if (message.method === CHILD_UPDATE) {
      const update = readChildUpdate(message.params);
      const call = update?.root === this.acpSessionId ? this.helpers.get(update!.child) : undefined;
      if (!update || !call || this.restoring) return;
      if (update.status) this.helpers.delete(update.child);
      this.emitter.emit("tool", { ...call, ...(update.status ? { status: update.status } : {}), delegation: update.delegation });
      return;
    }

    if (message.method === "session/request_permission" && message.id !== undefined) {
      const request = readPermissionRequest(message.params);
      const subject = request?.details.subject, mcp = this.options.ownServersWin && subject?.mcp;
      if (mcp && mcp.server.endsWith(this.serverMark)) mcp.server = mcp.server.slice(0, -this.serverMark.length);
      // The agent's own server took the name, so no yes to ours may cover it.
      else if (mcp && this.options.mcpServers?.some(({ name }) => name === mcp.server)) subject.unread = true;
      const choose = (optionId?: string) => ({ outcome: optionId ? { outcome: "selected", optionId } : { outcome: "cancelled" } });
      const questions = request?.details.questions;
      // Refused for them, so it is said: otherwise the agent just seems to give up.
      if (!request && this.busy) this.emitter.emit("notice", { text: `${this.options.name ?? "The agent"} asked for approval in a way Capsule can’t read, so nothing was allowed.` });
      this.ask(message.id, request, choose(), (settle) => ({
        allow: () => settle(choose(questions ? undefined : chooseOption(request!.options, "allow"))),
        deny: () => settle(choose(chooseOption(request!.options, "deny"))),
        ...(questions ? { answer: ({ answer }: AgentQuestionAnswers) => settle(choose(request!.options.find(({ name }) => name === answer?.[0])?.optionId)) } : {}),
      }));
      return;
    }

    if (message.method === "elicitation/create" && message.id !== undefined) {
      const agent = this.options.name ?? "The agent";
      const asked = readMcpElicitation(message.params, agent);
      if (!asked && this.busy) this.emitter.emit("notice", { text: mcpElicitationRefusal(message.params, agent) });
      const { sessionId, toolCallId } = message.params as { sessionId?: string; toolCallId?: unknown };
      const form = Boolean(asked?.questions.length);
      const decline = { action: "decline" };
      this.ask(message.id, asked && {
        sessionId, title: form ? "The agent has a question" : `Allow what ${asked.server} asks?`,
        details: { kind: form ? "question" : "other", locations: [], truncated: false, canApproveOnce: true,
          ...(typeof toolCallId === "string" && toolCallId.length <= 256 ? { toolCallId } : {}),
          ...(form ? { questions: asked.questions } : { preview: asked.message, insists: true }) },
      }, { action: "cancel" }, (settle) => ({
        allow: () => settle(form ? decline : { action: "accept", content: {} }),
        deny: () => settle(decline),
        ...(form ? { answer: (answers: AgentQuestionAnswers) => {
          const content = asked!.content(answers);
          if (!content) this.emitter.emit("notice", { text: `An answer didn't fit what ${asked!.server} asked for, so nothing was sent.` });
          settle(content ? { action: "accept", content } : { action: "cancel" });
        } } : {}),
      }));
      return;
    }

    /*
     * Anything else the agent asks of us — reading a file, writing one — is
     * declined rather than ignored: Capsule did not offer those capabilities
     * in `initialize`, and an unanswered request is a hung turn.
     */
    if (message.method && message.id !== undefined) {
      this.respondError(message.id, `Capsule does not provide ${message.method}.`);
    }
  }

  /**
   * Put a request to the person. An agent waits on the reply, so one that cannot
   * be read, or comes for a session or turn that is over, is answered with
   * `cancelled` at once, or the turn stops here for good.
   */
  private ask(id: number | string, request: { sessionId?: string; title: string; details: ApprovalToolDetails } | undefined, cancelled: unknown,
    replies: (settle: (result: unknown) => void) => { allow(): void; deny(): void; answer?(answers: AgentQuestionAnswers): void }): void {
    const ours = Boolean(request && !this.closed && !this.restoring && (!request.sessionId || request.sessionId === this.acpSessionId));
    if (ours) void this.openWake()?.catch(() => undefined);
    if (!request || !ours || this.cancelling) { this.respond(id, cancelled); return; }
    let settled = false;
    const settle = (result: unknown) => {
      // A callback from a finished request must not settle a newer request
      // even if the agent later reuses that JSON-RPC ID.
      if (settled) return;
      settled = true;
      this.permissions.delete(id);
      this.respond(id, result);
      this.keepWake();
    };
    const cancel = () => settle(cancelled);
    this.endMessage();
    this.permissions.set(id, cancel);
    this.keepWake();
    if (!this.emitter.emit("permission", { title: request.title, details: request.details, canApproveOnce: request.details.canApproveOnce, cancel, ...replies(settle) })) cancel();
  }

  /**
   * What an agent says or asks with no prompt open, such as a background agent's
   * report, is a turn of its own. What it says after accepting a command is not.
   */
  private openWake(own = true): Promise<{ stopReason?: string }> | undefined {
    if (this.turn || this.wake || !this.mayWake || this.setting) return undefined;
    let settle!: (stopReason?: string, error?: Error) => void;
    const finished = new Promise<{ stopReason?: string }>((resolve, reject) => { settle = (stopReason, error) => error ? reject(error) : resolve({ stopReason }); });
    const wake: NonNullable<DirectAcpSession["wake"]> = { tools: new Set(), heard: own || this.heard, asked: !own, finish: (stopReason, error) => {
      if (this.wake !== wake) return;
      clearTimeout(wake.timer);
      this.endMessage();
      this.wake = undefined;
      this.cancelPermissions();
      settle(stopReason, error);
    } };
    this.wake = wake;
    if (own) this.emitter.emit("wake", { finished });
    else this.keepWake();
    return finished;
  }

  /** Something came, or was answered. A request on screen holds the turn open for as long as the person takes. */
  private keepWake(): void {
    const { wake } = this;
    if (!wake) return;
    clearTimeout(wake.timer);
    if (this.closed || this.permissions.size) return;
    const quiet = this.options.quietMs ?? QUIET_MS;
    const least = wake.tools.size || (wake.asked && this.midway) || this.goal?.status === "active" ? QUIET_AT_WORK_MS : wake.heard ? 0 : FIRST_WORD_MS;
    wake.timer = setTimeout(() => wake.finish("end_turn"), Math.max(quiet, least));
    wake.timer.unref();
  }

  private endMessage(): void {
    this.messageId = undefined;
    // Reasoning may contain thousands of chunks. Only the first transition
    // after prose needs a flush; empty boundaries must not read history again.
    if (!this.hasMessageText) return;
    this.hasMessageText = false;
    this.emitter.emit("message-end");
  }

  private readConfiguration(options: unknown): void {
    this.configurationRevision++;
    const report = readAgentCapabilities(this.initialization, options);
    const { withheld } = this.options;
    this.capabilityReport = withheld ? { ...report, ...(withheld.images ? { images: false } : {}), configOptions: report.configOptions.filter(({ id }) => !withheld.settings.includes(id)) } : report;
    this.includeLegacyMode();
    this.includeLegacyModel();
    const model = this.capabilityReport.configOptions.find((option) => option.type !== "boolean" && (option.id === "model" || option.category === "model"));
    // Config notifications replace the entire snapshot, including removals.
    // Only a catalog actually supplied by the legacy API is a valid fallback.
    this.acpModels = model ? {
      currentModelId: model.currentValue,
      availableModels: model.choices.map((choice) => ({ modelId: choice.value, name: choice.name })),
    } : this.legacyModels;
    this.scheduleConfigurationNotice();
  }

  private includeLegacyMode(): void {
    if (this.legacyMode && this.capabilityReport && !this.capabilityReport.configOptions.some((option) => option.category === "mode" || option.id === "mode" || option.id === LEGACY_MODE_CONFIG_ID)) {
      this.capabilityReport.configOptions.push(this.legacyMode);
    }
  }

  private includeLegacyModel(): void {
    if (this.legacyModel && this.capabilityReport && !this.capabilityReport.configOptions.some((option) => option.category === "model" || option.id === "model" || option.id === this.legacyModel?.id)) {
      this.capabilityReport.configOptions.push(this.legacyModel);
      this.acpModels = this.legacyModels;
    }
  }

  private updateMode(modeId: string): void {
    if (!this.legacyMode?.choices.some((choice) => choice.value === modeId)) return;
    this.legacyMode.currentValue = modeId;
    this.modeRevision++;
    this.scheduleConfigurationNotice();
  }

  private scheduleConfigurationNotice(): void {
    // Status consumers need the latest snapshot, not one IPC refresh per frame.
    if (!this.restoring && !this.configurationNotice) {
      this.configurationNotice = setTimeout(() => {
        this.configurationNotice = undefined;
        if (this.running) this.emitter.emit("configuration");
      }, 250);
      this.configurationNotice.unref();
    }
  }

  private cancelPermissions(): void {
    for (const cancel of this.permissions.values()) cancel();
  }

  private request(
    method: string,
    params: unknown,
    options?: { timeoutMs?: number },
  ): Promise<unknown> {
    const child = this.child;
    if (!child || this.closed || child.stdin.destroyed || child.stdin.writableEnded) return Promise.reject(new Error("This session is not running."));
    const id = this.nextId++;
    const timeoutMs = options?.timeoutMs ?? this.options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    return new Promise((resolve, reject) => {
      const timer =
        timeoutMs > 0
          ? setTimeout(() => {
              this.pending.delete(id);
              reject(new AgentTimeoutError(`${this.options.name ?? "The agent"} stopped responding. Stop the turn and try again.`, { cause: `${this.options.command} did not answer ${method} within ${timeoutMs} ms` }));
            }, timeoutMs)
          : undefined;
      this.pending.set(id, { resolve, reject, timer });
      this.write({ jsonrpc: "2.0", id, method, params });
    });
  }

  /** To a process already gone this does nothing; the close handler reports that. */
  private write(message: JsonRpcMessage): void {
    this.child?.stdin.write(encodeMessage(message));
  }

  private notify(method: string, params: unknown): void {
    this.write({ jsonrpc: "2.0", method, params });
  }

  private respond(id: number | string, result: unknown): void {
    this.write({ jsonrpc: "2.0", id, result });
  }

  private respondError(id: number | string, message: string): void {
    this.write({ jsonrpc: "2.0", id, error: { code: -32601, message } });
  }
}
