import type { AcpConfigOption } from "./harness.js";
import type { PermissionSubject } from "./permission-rules.js";
import { sanitizeUntrusted } from "./untrusted.js";
import { record as object } from "./values.js";

/** Agent-reported facts. Reporting a feature never grants permission to use it. */
export interface AgentCapabilityReport {
  name?: string;
  version?: string;
  images?: boolean;
  embeddedContext?: boolean;
  httpMcp?: boolean;
  loadSession?: boolean;
  resumeSession?: boolean;
  closeSession?: boolean;
  /** It takes a message while a turn runs. */
  steering?: boolean;
  configOptions: AcpConfigOption[];
}

export interface ReportedContextUsage {
  source: "agent";
  used: number;
  size: number;
  cost?: { amount: number; currency: string };
}

export interface ReportedTurnUsage {
  source: "agent";
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
  thoughtTokens?: number;
  cachedReadTokens?: number;
  cachedWriteTokens?: number;
}

/** Why an agent says it asks, short enough to sit under what it asks for. */
export function readRequestReason(value: unknown): string | undefined {
  return typeof value === "string" ? sanitizeUntrusted(value, { maxChars: 300, singleLine: true }).trim() || undefined : undefined;
}

export interface ApprovalToolDetails {
  toolCallId?: string;
  kind?: string;
  locations: string[];
  preview?: string;
  /** Why the agent asks, in its own words. Kept out of the preview, which is what will run. */
  reason?: string;
  truncated: boolean;
  canApproveOnce: boolean;
  /** False when allowing it for the conversation would change nothing: the next one like it is asked about all the same. */
  canApproveSession?: boolean;
  /** Set when the request is a question with choices rather than a permission. */
  questions?: import("./agent-question.js").AgentQuestion[];
  /** The request in permission-rule terms, read from the full tool call before any preview was clipped. */
  subject?: PermissionSubject;
  /** Set when one request does more than one kind of thing, such as editing some files and deleting others. Rules read each. */
  parts?: PermissionSubject[];
  /** The whole command or address, as the agent will use it. Absent when it was not reported, or not in full. */
  command?: string;
  /** The folder the command starts in, when the agent says. */
  folder?: string;
  url?: string;
  /** The agent asked to go past its sandbox, its own settings say a person must answer, or it did not say what it would change. */
  insists?: boolean;
  /** Its Git would start a program from the folder's own settings that nobody has allowed, so no rule may answer. */
  runsHeldGit?: boolean;
  /** Could delete a whole project, home folder or disk; see `PermissionAsk.wipes`. */
  wipes?: boolean;
  /** The saved request is damaged, so it can only be denied. */
  unreadable?: boolean;
}

const text = (value: unknown, limit = 128) => typeof value === "string"
  ? Array.from(value.slice(0, limit)).filter((character) => character.charCodeAt(0) >= 32 && character.charCodeAt(0) !== 127)
    .join("").replace(/[\u202a-\u202e\u2066-\u2069]/g, "") : undefined;
const flag = (value: unknown) => typeof value === "boolean" ? value : undefined;
const count = (value: unknown) => typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : undefined;
// IDs are sent back to the agent. Labels may be clipped; identities must not
// be rewritten into a different model or configuration value.
const identifier = (value: unknown) => typeof value === "string" && value.length > 0 && value.length <= 128
  && text(value) === value ? value : undefined;

/** An agent that serves many providers lists every model of each. Its other settings have a few choices. */
const MAX_MODELS = 512;
const MAX_CHOICES = 32;

function readConfigChoices(value: unknown, limit: number): AcpConfigOption["choices"] {
  const choices: AcpConfigOption["choices"] = [];
  for (const item of Array.isArray(value) ? value.slice(0, limit) : []) {
    const row = object(item);
    // ACP allows flat choices or one level of named groups. Flatten only that
    // level, with one shared output budget rather than one for each group.
    const candidates = typeof row.group === "string" && Array.isArray(row.options)
      ? row.options.slice(0, limit) : [row];
    for (const candidate of candidates) {
      const choice = object(candidate);
      const value = identifier(choice.value);
      if (value) choices.push({ value, name: text(choice.name) ?? value, description: text(choice.description, 128) });
      if (choices.length === limit) return choices;
    }
  }
  return choices;
}

export function readAgentCapabilities(initialize: unknown, configuration?: unknown): AgentCapabilityReport {
  const response = object(initialize);
  const agent = object(response.agentInfo);
  const capabilities = object(response.agentCapabilities);
  const prompt = object(capabilities.promptCapabilities);
  const mcp = object(capabilities.mcpCapabilities);
  const sessions = object(capabilities.sessionCapabilities);
  const advertised = (value: unknown) => Boolean(value && typeof value === "object" && !Array.isArray(value));
  const configOptions: AcpConfigOption[] = [];
  for (const value of Array.isArray(configuration) ? configuration.slice(0, 16) : []) {
    const option = object(value);
    const id = identifier(option.id);
    if (!id || (option.type !== "select" && option.type !== "boolean")) continue;
    const choices = readConfigChoices(option.options, id === "model" || option.category === "model" ? MAX_MODELS : MAX_CHOICES);
    const current = identifier(option.currentValue);
    // What is in use now stays on offer when the list was too long to reach it.
    if (current && choices.length >= MAX_CHOICES && !choices.some((choice) => choice.value === current)) choices.push({ value: current, name: current });
    configOptions.push({ id, category: text(option.category), name: text(option.name) ?? id, description: text(option.description, 256),
      ...(option.type === "boolean" ? { type: "boolean" as const, booleanValue: flag(option.currentValue) } : { currentValue: current }), choices });
  }
  return {
    name: text(agent.name), version: text(agent.version), images: flag(prompt.image),
    embeddedContext: flag(prompt.embeddedContext), httpMcp: flag(mcp.http), loadSession: flag(capabilities.loadSession),
    resumeSession: advertised(sessions.resume), closeSession: advertised(sessions.close),
    ...(object(object(response._meta).steering).supported === true ? { steering: true } : {}), configOptions,
  };
}

export function readReportedContextUsage(value: unknown): ReportedContextUsage | undefined {
  const row = object(value);
  const used = count(row.used);
  const size = count(row.size);
  if (used === undefined || !size) return;
  const cost = object(row.cost);
  const amount = typeof cost.amount === "number" && Number.isFinite(cost.amount) && cost.amount >= 0 ? cost.amount : undefined;
  const currency = typeof cost.currency === "string" && /^[A-Z]{3}$/.test(cost.currency) ? cost.currency : undefined;
  return { source: "agent", used, size, ...(amount !== undefined && currency ? { cost: { amount, currency } } : {}) };
}

export function readReportedTurnUsage(value: unknown): ReportedTurnUsage | undefined {
  const row = object(value);
  const result: ReportedTurnUsage = { source: "agent" };
  for (const key of ["inputTokens", "outputTokens", "totalTokens", "thoughtTokens", "cachedReadTokens", "cachedWriteTokens"] as const) {
    const value = count(row[key]);
    if (value !== undefined) result[key] = value;
  }
  return Object.keys(result).length > 1 ? result : undefined;
}

/** How long an agent has to begin its answer once its last subagent has ended. */
export const REPORT_GRACE_MS = 5_000;
