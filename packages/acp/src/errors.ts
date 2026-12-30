/**
 * Turning a CLI's dying words into something worth showing someone.
 *
 * An agent that fails to start writes several lines to stderr, and only one of
 * them says what went wrong. This used to take the last line, which is the one
 * place the answer never is — a CLI prints the error first and its usage
 * footer afterwards, so the thread showed "For more information, try
 * '--help'." as though that were the problem.
 */

/*
 * Lines that are the CLI talking about itself: a usage block, a flag list, the
 * footer pointing at --help. True of every CLI, informative in none of them.
 */
const BOILERPLATE = [
  /^for more information/i,
  /^usage:/i,
  /^options:/i,
  /^commands:/i,
  /^arguments:/i,
  /^try\b.*--help/i,
  /^run .*--help/i,
  /^\s*-{1,2}[\w-]/,
];

/** Prefixes a CLI puts in front of the message, which the reader does not need. */
const ERROR_PREFIX = /^(?:error|fatal|err|failed)\s*(?::|\s-\s)\s*/i;

function isBoilerplate(line: string): boolean {
  return BOILERPLATE.some((pattern) => pattern.test(line));
}

/**
 * The most informative line of `stderr`, or nothing when there is none.
 *
 * A line that names itself an error wins wherever it sits; otherwise the first
 * line that is not the CLI describing its own arguments.
 */
export function readCliError(stderr: string): string | undefined {
  const lines = stderr
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  const named = lines.find((line) => ERROR_PREFIX.test(line));
  const chosen = named ?? lines.find((line) => !isBoilerplate(line));
  if (!chosen) return undefined;
  const cleaned = chosen.replace(ERROR_PREFIX, "").trim();
  return cleaned || chosen;
}

const SIGN_IN_NEEDED = /authentication required|not (?:logged|signed) in|please run \/?login|unauthor/i;

/* What to do about it, for the failures worth naming. */
const GUIDANCE: Array<{ match: RegExp; advise: (name: string) => string }> = [
  {
    match: SIGN_IN_NEEDED,
    advise: (name) => `${name} is not signed in. Sign in to it in a terminal, then try again.`,
  },
  {
    match: /no api key|missing api key|api key not found/i,
    advise: (name) => `${name} has no API key configured. Add one, then try again.`,
  },
  {
    match: /rate limit|quota|session limit|usage limit/i,
    advise: () => "The provider is refusing more work right now. Wait, or switch agent.",
  },
  {
    match: /ENOENT|command not found|no such file or directory/i,
    advise: (name) => `${name} could not be started. Check that it is installed and on your PATH.`,
  },
  {
    match: /unexpected argument|unknown (?:option|flag)|invalid (?:option|argument)/i,
    advise: (name) =>
      `${name} did not accept the arguments Capsule used, which usually means a version mismatch. Update it, then run Doctor.`,
  },
];

/**
 * The failure, said once, with what to do about it when that is known.
 *
 * `name` is the harness as the user knows it — "Grok Build", not the binary —
 * because the thread does not otherwise say which agent is complaining.
 */
export function explainDirectFailure(message: string, name: string): string {
  const text = message.trim();
  const entry = GUIDANCE.find((item) => item.match.test(text));
  return entry ? `${text} — ${entry.advise(name)}` : text;
}

/** The JSON-RPC error code ACP agents answer with when they need the user signed in. */
export const ACP_AUTH_REQUIRED = -32000;

/** An agent answered a request with a JSON-RPC error; the code survives for callers that act on it. */
export class AcpRpcError extends Error {
  /** When a limit lifts, for an agent that puts it beside the message. */
  readonly resetsAtMs?: number;
  constructor(message: string, readonly code: number, data?: unknown) {
    super(message);
    this.name = "AcpRpcError";
    this.resetsAtMs = readResetTime(data);
  }
}

/** A longer wait than any plan's window is a mistake, not a limit. */
const MAX_WAIT_MS = 31 * 24 * 60 * 60_000;

/** How long from now, or a date and time with its zone. Without one the time would be a guess, and a resend is scheduled from it. */
function readResetTime(data: unknown): number | undefined {
  const wait = data && typeof data === "object" ? (data as { retryAfterMs?: unknown }).retryAfterMs : undefined;
  if (typeof wait === "number" && wait > 0 && wait <= MAX_WAIT_MS) return Date.now() + wait;
  const value = data && typeof data === "object" ? (data as { resetsAt?: unknown }).resetsAt : undefined;
  const match = typeof value === "string" ? /^(\d{4}-\d{2}-\d{2})T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/iu.exec(value) : null;
  if (!match) return undefined;
  // 30 February rolls into March, which is not what was said.
  const day = new Date(`${match[1]}T00:00:00Z`);
  const at = Date.parse(match[0]);
  return Number.isFinite(at) && Number.isFinite(day.getTime()) && day.toISOString().startsWith(match[1]!) ? at : undefined;
}

/*
 * The agent will not open a session until someone signs in. Typed so the
 * workspace can remember it and offer Sign in, instead of every later turn
 * failing on the same sentence.
 */
export class AgentAuthRequiredError extends Error {
  constructor(agent: string, options?: { cause?: unknown }) {
    super(`${agent} is not signed in. Sign in to it from Capsule's agent setup, or with its own login command in a terminal, then try again.`, options);
    this.name = "AgentAuthRequiredError";
  }
}

/** `error` as the auth-required error when it is the agent's -32000, otherwise unchanged. */
export function authRequiredOr(error: unknown, agent: string): unknown {
  return error instanceof AcpRpcError && error.code === ACP_AUTH_REQUIRED
    ? new AgentAuthRequiredError(agent, { cause: error.message })
    : error;
}

/** The same for a setting, where agents also answer -32000 for a value they refuse. Its words have to say it too. */
export function settingSignInOr(error: unknown, agent: string): unknown {
  return error instanceof AcpRpcError && SIGN_IN_NEEDED.test(error.message) ? authRequiredOr(error, agent) : error;
}

/** JSON-RPC's own code for a request whose fields the other side does not take. */
const INVALID_PARAMS = -32602;

/** Beside the folder, the MCP servers are all a new session is asked with. An agent that refuses them says only "Invalid params". */
export function refusedServersOr(error: unknown, agent: string): unknown {
  return error instanceof AcpRpcError && error.code === INVALID_PARAMS
    ? new Error(`${agent} would not open a session: ${error.message.replace(/\.$/u, "")}. It may not take one of the MCP servers it was offered. Turn servers off in Settings → Tools (MCP), or update ${agent}, then try again.`, { cause: error })
    : error;
}

/** The agent did not answer in time. Its saved session is not known to be lost. */
export class AgentTimeoutError extends Error {
  override readonly name = "AgentTimeoutError";
}

/** The saved session is open somewhere else right now. It is not lost either. */
export class AgentBusyError extends Error {
  override readonly name: string = "AgentBusyError";
}

/** The saved session is held by another window or terminal. However often it is tried, it is still there, so it is never replaced. */
export class AgentElsewhereError extends AgentBusyError {
  override readonly name = "AgentElsewhereError";
}

const BUSY = /already (?:active|in use|open|running)|active (?:in|elsewhere)|in use by/iu;

/** An agent's own refusal to open a session that is in use, as the busy error. ACP has no code for it, so its words decide. */
export function busyOr(error: unknown): unknown {
  return error instanceof AcpRpcError && BUSY.test(error.message) ? new AgentBusyError(error.message, { cause: error }) : error;
}
