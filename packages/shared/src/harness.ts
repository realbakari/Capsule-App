export const ACP_HARNESS_IDS = [
  "claude",
  "codex",
  "grok",
  "copilot",
  "cursor",
  "droid",
  "fast-agent",
  "antigravity",
  "gemini",
  "gemini-flash",
  "iflow",
  "kilocode",
  "kimi",
  "kiro",
  "mux",
  "opencode",
  "openclaw",
  "qoder",
  "qwen",
  "trae",
] as const;

export const HARNESS_IDS = [...ACP_HARNESS_IDS, "muse", "cline"] as const;
export type HarnessId = (typeof HARNESS_IDS)[number];

/** Whether the agent runs only on this computer, because a Gateway cannot start it. */
export function runsOnlyHere(id: string): boolean {
  return !(ACP_HARNESS_IDS as readonly string[]).includes(id);
}

export const PRIMARY_HARNESS_IDS: HarnessId[] = ["claude", "codex", "grok"];

export type HarnessReadiness =
  | "ready"
  | "missing_cli"
  | "needs_login"
  | "missing_acpx"
  | "gateway_offline"
  | "dedicated"
  | "running";

/** Whether a conversation can start with it now. `dedicated` is a ready agent that some project has as its default. */
export function harnessCanStart(harness: { readiness: HarnessReadiness }): boolean {
  return harness.readiness === "ready" || harness.readiness === "dedicated" || harness.readiness === "running";
}

/**
 * Result of asking a harness CLI whether it is signed in. Capsule never sees
 * the credentials themselves — only the CLI's own verdict.
 */
export type HarnessLoginState = "logged_in" | "logged_out" | "config_invalid" | "unknown";

export type AcpMode = "persistent" | "oneshot";

export type HarnessPermissionProfile = "default" | "strict" | "approve-all";

/* Ask, Auto and Full label these ids; see approval-presets.ts. */

export type HarnessSessionState =
  | "idle"
  | "spawning"
  | "running"
  | "waiting"
  | "closed"
  | "error";

export type HarnessOptionKey = "model" | "permissions" | "cwd" | "mode" | "timeout";

export interface HarnessPreset {
  id: HarnessId;
  name: string;
  description: string;
  /** OpenClaw ACP target id (`/acp spawn <id>`). */
  openclawAgentId: string;
  binaries: string[];
  installHint: string;
  installUrl: string;
  /** Where the harness keeps its own configuration, for Doctor and diagnostics. */
  configFilePath?: string;
  /**
   * Shown in the main Runtimes list rather than behind "Other ACP targets".
   * A property of the harness, not something a component should decide by
   * comparing ids.
   */
  featured?: boolean;
  /**
   * True when the harness is bound to a single inference provider and offers no
   * provider choice (Claude Code is Anthropic-only).
   */
  providerLocked?: boolean;
  /**
   * Subcommand that reports sign-in state, e.g. `claude auth status`. Exit 0
   * means signed in. Only set for harnesses whose CLI offers such a check;
   * without it Capsule cannot tell logged-out from ready and does not guess.
   */
  loginProbeArgs?: string[];
  /** What the user has to run when the probe says logged out. */
  loginHint?: string;
  /** Which account it works with, for someone choosing an agent. Only what its maker's own pages say. */
  account?: string;
  /**
   * Native ACP stdio command for agents that are not built into every acpx
   * release. Capsule registers this thin mapping with OpenClaw before Doctor
   * or Spawn; the coding loop still belongs to the CLI and acpx.
   */
  acpxCommand?: { command: string; args?: string[] };
  /** User-installed local ACP adapter. Never registered in Gateway config. */
  directCommand?: { command: string; args?: string[] };
  directInstallHint?: string;
  /** What it says it takes over ACP and then ignores, or would do behind Capsule's back. Never offered. */
  withheld?: { settings: string[]; images?: true; servers?: true };
  /** A server in its own files, or the project's, takes the place of one it is given under the same name. */
  ownServersWin?: true;
  /** Native direct-only transport; never register it as an ACP command. */
  nativeCommand?: { protocol: "msp" | "codex" | "claude"; command: string; args: string[] };
}

export interface HarnessDoctorCheck {
  id: string;
  label: string;
  ok: boolean;
  detail: string;
}

export interface HarnessDoctorReport {
  harnessId: HarnessId;
  ready: boolean;
  checks: HarnessDoctorCheck[];
  gatewayOutput?: string;
}

export interface HarnessStatus extends HarnessPreset {
  /** Route selected by main for a new thread with this harness. */
  runtimeRoute?: "direct" | "openclaw";
  readiness: HarnessReadiness;
  binaryPath?: string;
  acpxEnabled: boolean;
  dedicatedProjectIds: string[];
  liveSessionIds: string[];
  detail: string;
  loginState?: HarnessLoginState;
  /** When the agent says its sign-in ends, as an ISO date. Only some say. */
  loginEndsAt?: string;
}

export interface SpawnHarnessInput {
  projectId: string;
  harnessId: HarnessId;
  sessionId?: string;
  cwd?: string;
  mode?: AcpMode;
  permissionProfile?: HarnessPermissionProfile;
  model?: string;
}

export interface HarnessControlResult {
  session: SessionRef;
  command?: string;
  usedSlashCommand?: boolean;
  detail?: string;
  statusText?: string;
}

export interface HarnessLiveStatus {
  session: SessionRef;
  harnessId?: HarnessId;
  state: HarnessSessionState;
  openclawSessionKey?: string;
  statusText?: string;
  parsed?: AcpStatusSnapshot;
}

export interface HarnessOptionPatch {
  sessionId: string;
  key: HarnessOptionKey;
  value: string;
}

/** One choice a harness offers, as the harness itself describes it. */
export interface AcpConfigChoice {
  value: string;
  name: string;
  description?: string;
}

/**
 * A setting the running harness says it accepts.
 *
 * acpx reports these in its status — the models a backend will run, its
 * reasoning effort levels, its permission modes — each with the values it
 * takes and the one it is on.
 */
export interface AcpConfigOption {
  id: string;
  type?: "select" | "boolean";
  booleanValue?: boolean;
  category?: string;
  name: string;
  description?: string;
  currentValue?: string;
  choices: AcpConfigChoice[];
}

/** Something an agent left running. The id is the agent's own, and says which one to stop. */
export interface BackgroundTask { id: string; name: string }

/** What an agent says fills its context: each part, largest first, and the instruction and memory files it read. */
export interface ContextBreakdown {
  parts: Array<{ name: string; tokens: number }>;
  files: Array<{ path: string; tokens: number }>;
}

export interface AcpStatusSnapshot {
  /** What the agent still runs after its turn, where it says so. */
  background?: BackgroundTask[];
  /** How many of those are subagents. The agent answers again once they report. */
  subagentsAtWork?: number;
  availableCommands?: import("./agent-commands.js").AgentCommand[];
  reported?: import("./agent-reports.js").AgentCapabilityReport;
  contextUsage?: import("./agent-reports.js").ReportedContextUsage;
  state?: string;
  model?: string;
  /** What this harness says it can be set to, when it says anything. */
  configOptions?: AcpConfigOption[];
  models?: AcpModelCatalog;
}

export interface HarnessDiscovery {
  models?: AcpModelCatalog;
  reported?: import("./agent-reports.js").AgentCapabilityReport;
}

export interface AcpModelCatalog {
  currentModelId?: string;
  /** What the agent will start with, for one that names its model only once a turn has begun. */
  startingModelId?: string;
  availableModels: Array<{ modelId: string; name: string; isLegacy?: boolean }>;
}

/** Lightweight session shape so harness types do not import the full domain graph. */
export interface SessionRef {
  id: string;
  projectId: string;
  agentId: string;
  title: string;
  mode: string;
  state: string;
  openclawSessionKey?: string;
  directSession?: { harnessId: string; sessionId: string };
  harnessId?: HarnessId;
  harnessState?: HarnessSessionState;
  acpMode?: AcpMode;
  permissionProfile?: string;
  modelOverride?: string;
}

function preset(
  id: HarnessId,
  name: string,
  description: string,
  binaries: string[],
  installHint: string,
  installUrl: string,
  login?: { probeArgs: string[]; hint: string },
  capabilities?: {
    configFilePath?: string;
    account?: string;
    loginHint?: string;
    providerLocked?: boolean;
    featured?: boolean;
    acpxCommand?: { command: string; args?: string[] };
    ownServersWin?: true;
    directCommand?: HarnessPreset["directCommand"];
    directInstallHint?: string;
    withheld?: HarnessPreset["withheld"];
    nativeCommand?: HarnessPreset["nativeCommand"];
  },
): HarnessPreset {
  return {
    id,
    name,
    description,
    openclawAgentId: id,
    binaries,
    installHint,
    installUrl,
    ...(login ? { loginProbeArgs: login.probeArgs, loginHint: login.hint } : {}),
    ...capabilities,
  };
}

/*
 * The Flash model this harness pins.
 *
 * `--acp` is the CLI's own ACP mode — the `--experimental-acp` spelling still
 * works but is deprecated as of 0.52. The model id is the one the CLI calls
 * its current Flash; older releases answer to `gemini-2.5-flash`.
 */
export const GEMINI_FLASH_MODEL = "gemini-3.5-flash";

export const PRESET_HARNESSES: HarnessPreset[] = [
  preset(
    "claude",
    "Claude Code",
    "Anthropic’s coding agent.",
    ["claude"],
    "Install and sign in to Claude Code on this computer. New direct conversations use the installed CLI through its SDK.",
    "https://claude.ai/code",
    { probeArgs: ["auth", "status"], hint: "Run `claude auth login` in a terminal" },
    {
      nativeCommand: { protocol: "claude", command: "claude", args: [] },
      directCommand: { command: "claude-agent-acp" },
      directInstallHint: "Install Claude Code, then sign in. Capsule finds it automatically.",
      configFilePath: "~/.claude/settings.json",
      account: "Needs a paid Claude plan or a Claude Console account",
      providerLocked: true,
      featured: true,
    },
  ),
  preset(
    "codex",
    "Codex",
    "OpenAI’s coding agent.",
    ["codex"],
    "Install and sign in to the Codex CLI on the computer running the agent. New direct conversations use its built-in app-server.",
    "https://developers.openai.com/codex/cli",
    { probeArgs: ["login", "status"], hint: "Run `codex login`" },
    { configFilePath: "~/.codex/config.toml", featured: true,
      account: "Works with any ChatGPT plan, Free included",
      nativeCommand: { protocol: "codex", command: "codex", args: ["app-server", "--listen", "stdio://"] },
      directCommand: { command: "codex-acp" },
      directInstallHint: "Install Codex, then sign in. Capsule finds it automatically.",
    },
  ),
  preset(
    "grok",
    "Grok Build",
    "xAI's coding agent.",
    ["grok"],
    "Install and authenticate Grok Build on the OpenClaw Gateway host.",
    "https://github.com/xai-org/grok-build",
    undefined,
    {
      configFilePath: "~/.grok/config.toml",
      account: "Needs a Grok account",
      providerLocked: true,
      featured: true,
      acpxCommand: { command: "grok", args: ["agent", "stdio"] },
    },
  ),
  preset(
    "muse", "Muse Code", "Meta’s coding agent.",
    ["muse"], "Install Muse Code, sign in in a terminal, and use a build that supports `muse serve`.",
    "https://dev.meta.ai/docs/muse-code", undefined,
    { featured: true, account: "Needs a Meta account with a plan or pay-as-you-go",
      loginHint: "Run `muse` and follow its sign-in", nativeCommand: { protocol: "msp", command: "muse", args: ["serve"] },
      directInstallHint: "Install Muse Code, then sign in from a terminal. Capsule needs a build that has muse serve." },
  ),
  preset(
    "copilot",
    "GitHub Copilot",
    "GitHub’s coding agent for the terminal.",
    ["copilot"],
    "Install and sign in to Copilot CLI on the computer running the agent. Direct mode uses its built-in ACP server.",
    "https://docs.github.com/en/copilot/concepts/agents/copilot-cli/about-copilot-cli",
    undefined,
    { account: "Works with any GitHub Copilot plan, Free included",
      directCommand: { command: "copilot", args: ["--acp", "--stdio"] },
      directInstallHint: "Install the latest GitHub Copilot, then sign in. Capsule finds it automatically." },
  ),
  preset(
    "cursor",
    "Cursor",
    "Cursor’s coding agent for the terminal.",
    ["cursor-agent", "cursor"],
    "Install and sign in to Cursor CLI on the computer running the agent.",
    "https://cursor.com/docs/cli/acp",
    undefined,
    { directCommand: { command: "cursor-agent", args: ["acp"] },
      directInstallHint: "Install the Cursor command-line agent, then sign in. Capsule finds it automatically. The desktop editor alone is not enough." },
  ),
  preset(
    "droid",
    "Factory Droid",
    "Factory’s coding agent.",
    ["droid", "factory-droid"],
    "Authenticate Factory/Droid or set FACTORY_API_KEY on the Gateway host.",
    "https://www.factory.ai",
  ),
  preset(
    "antigravity",
    "Antigravity CLI",
    "Google’s coding agent.",
    ["agy"],
    "Install and sign in to Antigravity CLI on the computer running the agent.",
    "https://antigravity.google/product/antigravity-cli/",
    undefined,
    {
      configFilePath: "~/.gemini/antigravity-cli/settings.json",
      account: "Works with a free Google account, with weekly limits",
      featured: true,
      directCommand: { command: "agy", args: ["acp"] },
      directInstallHint: "Install Antigravity CLI, then sign in. Capsule finds it automatically.",
      // The Gateway's own entry for it starts a separate server program, not this CLI.
      acpxCommand: { command: "agy", args: ["acp"] },
      ownServersWin: true,
    },
  ),
  preset(
    "gemini-flash",
    "Gemini Flash",
    "Gemini CLI, kept on the Flash model.",
    ["gemini"],
    "Install Gemini CLI on the Gateway host and give it a key: GEMINI_API_KEY, or Vertex AI. Personal Google accounts, Pro and Ultra included, use Antigravity CLI instead.",
    "https://github.com/google-gemini/gemini-cli",
    undefined,
    {
      configFilePath: "~/.gemini/settings.json",
      providerLocked: true,
      acpxCommand: { command: "gemini", args: ["--acp", "--model", GEMINI_FLASH_MODEL] },
    },
  ),
  preset(
    "gemini",
    "Gemini CLI",
    "Google’s earlier coding agent, for API keys and Code Assist licenses.",
    ["gemini"],
    "Install Gemini CLI on the Gateway host and give it a key: GEMINI_API_KEY, or Vertex AI. Personal Google accounts, Pro and Ultra included, use Antigravity CLI instead.",
    "https://github.com/google-gemini/gemini-cli",
    undefined,
    {
      configFilePath: "~/.gemini/settings.json",
      providerLocked: true,
      acpxCommand: { command: "gemini", args: ["--acp"] },
    },
  ),
  preset(
    "opencode",
    "OpenCode",
    "An open-source coding agent for many model providers.",
    ["opencode"],
    "Install and authenticate OpenCode on the computer running the agent.",
    "https://opencode.ai",
    undefined,
    { directCommand: { command: "opencode", args: ["acp"] } },
  ),
  preset(
    "cline",
    "Cline",
    "An open-source coding agent for many model providers.",
    ["cline"],
    "Install Cline on this computer, then sign in or give it a key: CLINE_API_KEY and CLINE_PROVIDER.",
    "https://cline.bot/cli",
    undefined,
    {
      directCommand: { command: "cline", args: ["--acp"] },
      directInstallHint: "Install Cline, then sign in. Capsule finds it automatically.",
      // A mode changed after the first message does nothing, and approving everything itself would skip the person's rules.
      withheld: { settings: ["mode", "auto_approve"], images: true, servers: true },
    },
  ),
  preset(
    "openclaw",
    "OpenClaw ACP",
    "A session on your OpenClaw Gateway, rather than a coding agent of its own.",
    ["openclaw"],
    "The Gateway host needs a working `openclaw` CLI. This is bridge mode, not a coding CLI install.",
    "https://docs.openclaw.ai/cli/acp",
  ),
  preset(
    "qwen",
    "Qwen Code",
    "The Qwen team’s coding agent.",
    ["qwen"],
    "Install and authenticate Qwen Code on the computer running the agent.",
    "https://github.com/QwenLM/qwen-code",
    undefined,
    { directCommand: { command: "qwen", args: ["--acp"] } },
  ),
  preset(
    "kimi",
    "Kimi",
    "Moonshot AI’s coding agent.",
    ["kimi"],
    "Install Kimi Code and run kimi login on the computer running the agent.",
    "https://github.com/MoonshotAI/kimi-cli",
    undefined,
    { directCommand: { command: "kimi", args: ["acp"] } },
  ),
  preset(
    "kilocode",
    "Kilo Code",
    "Kilo’s coding agent for the terminal.",
    ["kilo", "kilocode"],
    "Install and authenticate the current Kilo Code CLI on the computer running the agent.",
    "https://kilocode.ai",
    undefined,
    { directCommand: { command: "kilo", args: ["acp"] } },
  ),
  preset(
    "kiro",
    "Kiro",
    "Kiro’s coding agent for the terminal.",
    ["kiro-cli", "kiro"],
    "Install and sign in to Kiro CLI on the computer running the agent. Direct mode requires its current ACP interface.",
    "https://kiro.dev",
    undefined,
    { directCommand: { command: "kiro-cli", args: ["acp"] } },
  ),
  preset(
    "iflow",
    "iFlow",
    "iFlow's coding agent for the terminal.",
    ["iflow"],
    "Install iFlow CLI on the Gateway host.",
    "https://github.com/iflow-ai/iflow-cli",
  ),
  preset(
    "mux",
    "Mux",
    "Coder’s agent for the terminal.",
    ["mux"],
    "Install Mux CLI or let acpx fetch the adapter on first spawn.",
    "https://mux.coder.com",
  ),
  preset(
    "qoder",
    "Qoder",
    "Qoder’s coding agent for the terminal.",
    ["qoder"],
    "Install Qoder CLI and run qoder login on the computer running the agent.",
    "https://docs.qoder.com/cli/acp",
    undefined,
    { directCommand: { command: "qoder", args: ["--acp"] } },
  ),
  preset(
    "trae",
    "Trae",
    "Trae’s coding agent for the terminal.",
    ["trae"],
    "Install Trae CLI on the Gateway host.",
    "https://docs.trae.cn/cli",
  ),
  preset(
    "fast-agent",
    "fast-agent",
    "An open-source agent you can shape yourself.",
    ["fast-agent"],
    "Install fast-agent or let acpx fetch the adapter on first spawn.",
    "https://fast-agent.ai",
  ),
];

export const HARNESS_PERMISSION_PROFILES: HarnessPermissionProfile[] = [
  "default",
  "strict",
  "approve-all",
];

const HARNESS_ID_SET = new Set<string>(HARNESS_IDS);

export function isHarnessId(value: string | undefined): value is HarnessId {
  return Boolean(value && HARNESS_ID_SET.has(value));
}

export function quoteAcpArg(value: string): string {
  if (/^[\w./:@+-]+$/.test(value)) return value;
  return `"${value.replace(/(["\\$])/g, "\\$1")}"`;
}

/*
 * acpx tokenizes slash-command arguments with a bare whitespace split and has
 * no quote handling at all:
 *
 *   const tokens = normalized.slice(COMMAND.length).trim().split(/\s+/)
 *
 * So quoting an option value does not protect it — the quote characters simply
 * survive into the tokens and the value still splits. `--label "Claude Code"`
 * parses as label=`"Claude` followed by a stray positional `Code`. Any value
 * passed through a slash command must therefore be a single whitespace-free
 * token.
 */

/** Reduces a label to one acpx-safe token. */
export function acpLabelToken(value: string): string {
  const token = value
    .normalize("NFKD")
    .replace(/[^\w.-]+/g, "-")
    .replace(/^[-.]+|[-.]+$/g, "")
    .slice(0, 60)
    .replace(/-+$/g, "");
  return token || "capsule";
}

export function acpSpawnCommand(
  id: HarnessId,
  options: { cwd?: string; mode?: AcpMode; label?: string } = {},
): string {
  const mode = options.mode ?? "persistent";
  const parts = [`/acp spawn ${id}`, "--bind off", `--mode ${mode}`];
  if (options.cwd) {
    parts.push(`--cwd ${acpCwdToken(options.cwd)}`);
  }
  if (options.label) parts.push(`--label ${acpLabelToken(options.label)}`);
  return parts.join(" ");
}

export function acpStatusCommand(target?: string): string {
  return target ? `/acp status ${quoteAcpArg(target)}` : "/acp status";
}

export function acpDoctorCommand(): string {
  return "/acp doctor";
}

/*
 * Every /acp option command takes an optional session target:
 *
 *   /acp permissions <profile> [session-key|session-id|session-label]
 *
 * Omitting it only works when the command is sent to the session it should
 * affect *and* that session still reaches the Gateway's slash parser. An
 * ACP-bound session does not — a message sent there goes to the agent — so an
 * untargeted option command sent into an ACP session is silently inert. Always
 * name the target and send option commands to a plain Gateway session.
 */
function withTarget(command: string, target?: string): string {
  return target ? `${command} ${quoteAcpArg(target)}` : command;
}

export function acpModelCommand(model: string, target?: string): string {
  return withTarget(`/acp model ${quoteAcpArg(model)}`, target);
}

export function acpPermissionsCommand(profile: string, target?: string): string {
  const mapped = acpxPermissionMode(profile as HarnessPermissionProfile);
  return withTarget(`/acp permissions ${quoteAcpArg(mapped)}`, target);
}

export function acpCwdCommand(cwd: string, target?: string): string {
  return withTarget(`/acp cwd ${acpCwdToken(cwd)}`, target);
}

/** The adapter resolves local folder aliases before calling these builders. */
function acpCwdToken(cwd: string): string {
  if (!cwd || /[\s\0]/.test(cwd)) {
    throw new Error("Gateway cwd must be a single whitespace-free token; resolve a folder alias before building the command.");
  }
  // This is not a shell: quotes, backslashes and dollar signs are literal.
  return cwd;
}

export function acpSetModeCommand(mode: string, target?: string): string {
  return withTarget(`/acp set-mode ${quoteAcpArg(mode)}`, target);
}

export function acpTimeoutCommand(seconds: string | number, target?: string): string {
  return withTarget(`/acp timeout ${seconds}`, target);
}

export function acpInstallCommand(): string {
  return "/acp install";
}

export function acpOptionCommand(
  key: HarnessOptionKey,
  value: string,
  target?: string,
): string {
  if (key === "model") return acpModelCommand(value, target);
  if (key === "permissions") return acpPermissionsCommand(value, target);
  if (key === "cwd") return acpCwdCommand(value, target);
  if (key === "timeout") return acpTimeoutCommand(value, target);
  return acpSetModeCommand(value, target);
}

function availableModelsFromUnknown(value: unknown): AcpModelCatalog["availableModels"] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry) => {
    if (typeof entry === "string") return [{ modelId: entry, name: entry }];
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) return [];
    const model = entry as Record<string, unknown>;
    const modelId = [model.modelId, model.value, model.id].find(
      (candidate): candidate is string => typeof candidate === "string" && candidate.length > 0,
    );
    if (modelId) {
      const name = typeof model.name === "string" && model.name ? model.name : modelId;
      return [{ modelId, name }];
    }
    return availableModelsFromUnknown(model.options);
  });
}

function modelCatalogFromUnknown(value: unknown): AcpModelCatalog | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const record = value as Record<string, unknown>;
  const currentModelId =
    typeof record.currentModelId === "string"
      ? record.currentModelId
      : typeof record.currentValue === "string"
        ? record.currentValue
        : undefined;
  const rawModels = Array.isArray(record.availableModels)
    ? record.availableModels
    : Array.isArray(record.availableModelIds)
      ? record.availableModelIds
      : undefined;
  if (!rawModels) return undefined;
  const availableModels = availableModelsFromUnknown(rawModels);
  if (!currentModelId && availableModels.length === 0) return undefined;
  return { currentModelId, availableModels };
}

function modelCatalogFromConfigOptions(value: unknown): AcpModelCatalog | undefined {
  if (!Array.isArray(value)) return undefined;
  const option = value.find((entry) => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) return false;
    const record = entry as Record<string, unknown>;
    return record.id === "model" || record.category === "model";
  });
  if (!option || typeof option !== "object" || Array.isArray(option)) return undefined;
  const record = option as Record<string, unknown>;
  const direct = modelCatalogFromUnknown({
    currentValue: record.currentValue,
    availableModels: record.options,
  });
  return direct?.availableModels.length ? direct : undefined;
}

function statusJsonLine(text: string, label: string): Record<string, unknown> | undefined {
  const line = text.match(new RegExp(`^${label}:\\s*(\\{.*\\})$`, "im"))?.[1];
  if (!line) return undefined;
  try {
    const parsed: unknown = JSON.parse(line);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : undefined;
  } catch {
    return undefined;
  }
}

export function parseAcpStatus(text: string): AcpStatusSnapshot {
  const pick = (label: string) => {
    const match = text.match(new RegExp(`(?:^|\\s)${label}\\s*[:=\\-]\\s*([^,\\s]+)`, "i"));
    return match?.[1]?.replace(/[,"']+$/, "");
  };
  const runtimeDetails = statusJsonLine(text, "runtimeDetails");
  const modelLine = statusJsonLine(text, "models");
  const models =
    modelCatalogFromUnknown(modelLine) ??
    modelCatalogFromUnknown(runtimeDetails?.models) ??
    modelCatalogFromConfigOptions(runtimeDetails?.configOptions);
  return {
    state: pick("state") ?? pick("status"),
    model: pick("model") ?? models?.currentModelId,
    models,
  };
}

export function isAcpSessionKey(key: string | undefined): boolean {
  // Historical name: engine callers use this for all dedicated harness sessions.
  return Boolean(key && (key.includes(":acp:") || key.startsWith("acp:") || key.startsWith("direct:msp:") || key.startsWith("direct:codex:") || key.startsWith("direct:claude:")));
}

/**
 * The Gateway treats a session `label` as a unique key, but a conversation
 * title is not unique — every new thread starts life as "New conversation", so
 * the second one is rejected with "label already in use". Suffix the title with
 * a short slice of the owning id: unique per conversation, stable across
 * renames, and still readable in `openclaw sessions list`.
 */
export function gatewaySessionLabel(title: string | undefined, id: string): string {
  const base = title?.trim() || "Conversation";
  return `${base} (${id.slice(-6)})`;
}

/**
 * The display name for a harness id. Components must not branch on the id —
 * `harnessId === "codex" ? "Codex" : "Claude Code"` silently mislabels every
 * other ACP target as Claude Code.
 */
export function harnessDisplayName(id: string | undefined, fallback = "Agent"): string {
  if (!id) return fallback;
  return PRESET_HARNESSES.find((preset) => preset.id === id)?.name ?? fallback;
}

/** Harnesses surfaced in the main Runtimes list. */
export function isFeaturedHarness(harness: { featured?: boolean }): boolean {
  return harness.featured === true;
}

/**
 * Capsule's profile expressed in acpx's own vocabulary.
 *
 * acpx accepts only `approve-all | approve-reads | deny-all`, so "strict" was
 * never a value it understood — it was sent verbatim and ignored. And leaving
 * the profile unset left acpx on the mode that kills the turn outright, which
 * is what produced "Permission prompt unavailable in non-interactive mode".
 */
export function acpxPermissionMode(
  profile: string | undefined,
): "approve-all" | "deny-all" {
  // approve-reads is deliberately unused: it still throws on the first write
  // or command, which is the failure this mapping exists to remove.
  if (profile === "strict" || profile === "deny-all") return "deny-all";
  return "approve-all";
}
