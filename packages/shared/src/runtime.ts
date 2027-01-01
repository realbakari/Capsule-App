import {
  DEFAULT_DARK_PALETTE,
  DEFAULT_LIGHT_PALETTE,
  normalizeAppearancePalette,
  type AppearancePalette,
  type AppearanceTheme,
} from "./appearance.js";
import { normalizeAgentOverrides, type AgentOverrides } from "./agent-overrides.js";
import type { HarnessPermissionProfile } from "./harness.js";
import { pick } from "./values.js";
import { httpsAddress } from "./web-app.js";
import { normalizeFavoriteModels, normalizeModeModels, type ModeModels } from "./plan-mode.js";
import { normalizePromptTemplates, type PromptTemplate } from "./prompt-templates.js";
import type {
  Agent,
  AgentMessage,
  AgentMode,
  CreateSessionInput,
  Run,
  RunEvent,
  RuntimeStatus,
  Session,
  Unsubscribe,
  WorkspaceMode,
} from "./types.js";

export type RunEventHandler = (event: RunEvent) => void;

export interface CreateSessionInputRuntime extends CreateSessionInput {
  projectId: string;
}

export interface AgentRuntime {
  readonly kind: "openclaw" | "mock";
  connect(): Promise<void>;
  disconnect(): Promise<void>;
  getStatus(): Promise<RuntimeStatus>;
  listAgents(): Promise<Agent[]>;
  createSession(input: CreateSessionInputRuntime): Promise<Session>;
  sendMessage(input: AgentMessage): Promise<Run>;
  cancelRun(runId: string): Promise<void>;
  subscribeToRun(runId: string, handler: RunEventHandler): Unsubscribe;
  resolveApproval?(
    approvalId: string,
    decision: "approved_once" | "approved_session" | "denied",
  ): Promise<void>;
  /** Answers a question approval; only runtimes whose agents ask questions implement it. */
  answerQuestion?(approvalId: string, answers: import("./agent-question.js").AgentQuestionAnswers): Promise<void>;
}

export type ComposerSendKey = "enter" | "cmd-enter";

export type WebAccess = "off" | "ask" | "on";
export type SandboxMode = "off" | "ask" | "strict";
export type OutputDetail = "concise" | "standard" | "verbose";
export type ReasoningSummary = "hidden" | "collapsed" | "visible";
export type TranscriptSize = "s" | "m" | "l";
/** Code blocks, diffs and file previews, relative to the size each is drawn at. */
export type CodeTextSize = "s" | "m" | "l";
export type TranscriptWidth = "narrow" | "standard" | "wide";
export type ArchiveInactiveAfter = "never" | "1d" | "7d" | "30d";
/** Clock style for message times: the system's, or forced 12- or 24-hour. */
export type TimeFormat = "system" | "12h" | "24h";
/** How a turn's tool calls first appear: folded to one line, or listed. */
export type ToolCallDisplay = "compact" | "expanded";
/** What sending during a running turn does by default, where the route can steer. */
export type FollowUpBehavior = "queue" | "steer";
export type DiffLayout = "split" | "unified";
export type DiffFileState = "expanded" | "collapsed";
export type PrMergeMethod = "merge" | "squash" | "rebase";
export type PrReviewDelivery = "current" | "new-chat";

export const TOKEN_PRESENT_MASK = "••••";
/** In place of a token Capsule read from its environment and did not save, so nothing offers to clear it. */
export const TOKEN_FROM_ENVIRONMENT_MASK = "••••env";

export const TRANSCRIPT_SIZE_CSS: Record<TranscriptSize, string> = {
  s: "0.8125rem",
  m: "0.875rem",
  l: "1rem",
};

export const CODE_TEXT_SCALE: Record<CodeTextSize, string> = {
  s: "0.9",
  m: "1",
  l: "1.15",
};

/** Pixel sizes the terminal offers; xterm draws to a canvas, so its size is in pixels rather than rem. */
export const TERMINAL_FONT_SIZES = [10, 11, 12, 13, 14, 15, 16, 18, 20] as const;

export const TRANSCRIPT_WIDTH_CSS: Record<TranscriptWidth, string> = {
  narrow: "40rem",
  standard: "46rem",
  wide: "60rem",
};

export const ARCHIVE_INACTIVE_MS: Record<ArchiveInactiveAfter, number | null> = {
  never: null,
  "1d": 86_400_000,
  "7d": 7 * 86_400_000,
  "30d": 30 * 86_400_000,
};

export const DEFAULT_CAPSULE_SETTINGS: CapsuleSettings = {
  gatewayUrl: "ws://127.0.0.1:18789",
  // New profiles need only a supported local CLI. Persisted route preferences
  // still win during normalization; existing conversations keep their route.
  runtimeMode: "direct",
  launchAtLogin: false,
  composerSendKey: "enter",
  defaultMode: "chat",
  defaultWorkspaceMode: "local",
  worktreesDirectory: "",
  defaultPermission: "default",
  // Reading Capsule from another device is off until someone says otherwise,
  // and reaching it from the network is a second, separate choice.
  remoteAccess: "off",
  // The page would then come from the website instead of this computer.
  remoteHostedApp: false,
  terminalCommand: false,
  analyticsEnabled: false,
  // Follows the Mac. A first run that ignores a light system and opens dark
  // is the app deciding something it was never asked to decide.
  appearanceTheme: "system",
  appearanceLight: DEFAULT_LIGHT_PALETTE,
  appearanceDark: DEFAULT_DARK_PALETTE,
  webAccess: "on",
  sandbox: "ask",
  outputDetail: "standard",
  reasoningSummary: "visible",
  transcriptSize: "m",
  transcriptWidth: "standard",
  codeTextSize: "m",
  terminalFontSize: 12,
  terminalOptionKey: false,
  notifyRunComplete: true,
  notifyApprovals: true,
  notifyLongCommands: true,
  longCommandSeconds: 30,
  bounceDockOnAttention: true,
  dockBadge: true,
  notificationSound: true,
  notificationDetails: true,
  inAppNotifications: true,
  showMenuBarExtra: true,
  keepAwakeWhileRunning: true,
  autoDownloadUpdates: true,
  agentSimulatorAccess: true,
  agentBrowserPage: false,
  autoResumeOnLimit: false,
  continueAfterRestart: false,
  archiveInactiveAfter: "never",
  visualReplies: true,
  builtInGuides: true,
  gitForceWithLease: false,
  prDraft: false,
  prMergeMethod: "squash",
  prReviewDelivery: "current",
  prWatchAndFix: false,
  prAutoMerge: false,
  prWatchUntilMerged: false,
  autoSettleMerged: true,
  timeFormat: "system",
  confirmDelete: true,
  // Archiving already offers Undo, so asking first is opt-in.
  confirmArchive: false,
  toolCallDisplay: "compact",
  announceReplies: false,
  followAgent: false,
  followUpBehavior: "steer",
  diffLayout: "split",
  diffFileState: "expanded",
  startInPlanMode: false,
  modeModels: {},
  favoriteModels: [],
  diffIgnoreWhitespace: false,
  firstRunDone: false,
};

/**
 * Which settings each section owns, so "Restore defaults" can reset exactly
 * what is on screen instead of the whole file.
 *
 * Deliberate omissions. firstRunDone is a fact, not a preference, and
 * agentOverrides holds commands and variables someone typed for one agent,
 * which has its own reset on the Agents page. Secrets (gatewayToken, skillsShToken) are held in
 * the Keychain and are never reset by this path: a reset is an undo for a
 * preference, not a way to silently sign someone out. And skills, shortcuts,
 * diagnostics and about own no settings at all, so they get an empty list and
 * the button hides rather than offering a reset that would do nothing.
 */
export const SETTINGS_SECTION_KEYS: Record<string, ReadonlyArray<keyof CapsuleSettings>> = {
  general: [
    "confirmDelete",
    "confirmArchive",
    "followUpBehavior",
    "followAgent",
    "launchAtLogin",
    "composerSendKey",
    "showMenuBarExtra",
    "keepAwakeWhileRunning",
    "autoDownloadUpdates",
    "notifyRunComplete",
    "notifyApprovals",
    "notifyLongCommands",
    "longCommandSeconds",
    "bounceDockOnAttention",
    "dockBadge",
    "notificationSound",
    "notificationDetails",
    "inAppNotifications",
    "agentSimulatorAccess",
    "agentBrowserPage",
    "autoResumeOnLimit",
    "continueAfterRestart",
    "archiveInactiveAfter",
  ],
  appearance: [
    "timeFormat",
    "toolCallDisplay",
    "announceReplies",
    "appearanceTheme",
    "appearanceLight",
    "appearanceDark",
    "transcriptSize",
    "transcriptWidth",
    "customCodeFont",
    "codeTextSize",
    "terminalFontSize",
    "terminalOptionKey",
  ],
  agents: [
    "runtimeMode",
    "defaultMode",
    "defaultWorkspaceMode",
    "defaultAgentId",
    "defaultPermission",
    "webAccess",
    "sandbox",
    "outputDetail",
    "reasoningSummary",
    "startInPlanMode",
    "modeModels",
  ],
  gateway: ["gatewayUrl"],
  projects: ["projectlessFolder", "openInApps", "openInHidden", "openInFavorite"],
  sourceControl: [
    "diffLayout",
    "diffFileState",
    "diffIgnoreWhitespace",
    "worktreesDirectory",
    "branchPrefix",
    "visualReplies",
    "builtInGuides",
    "gitForceWithLease",
    "prDraft",
    "prMergeMethod",
    "prReviewDelivery",
    "prWatchAndFix",
    "prAutoMerge",
    "prWatchUntilMerged",
    "autoSettleMerged",
    "commitInstructions",
    "prInstructions",
  ],
  skills: [],
  shortcuts: [],
  diagnostics: [],
  about: [],
};

/** Who can reach this Capsule: nobody, this Mac, or the local network. */
export type RemoteAccess = "off" | "loopback" | "network";

/**
 * Who carries a coding turn to the CLI.
 *
 * `openclaw` goes through the Gateway's ACP bridge, which is what unlocks its
 * plugins, its channels and its remote workers. `direct` spawns the CLI from
 * Capsule and uses its supported session protocol over stdin and stdout,
 * with the CLI's own installation and login. `auto`
 * takes the Gateway when one is reachable and direct mode when none is.
 */
export type RuntimeMode = "auto" | "openclaw" | "direct";

export const RUNTIME_MODES: RuntimeMode[] = ["auto", "openclaw", "direct"];

export interface CapsuleSettings {
  gatewayUrl: string;
  /** Which route carries a coding turn. */
  runtimeMode: RuntimeMode;
  gatewayToken?: string;
  /**
   * Vercel OIDC token for the skills.sh API. Every skills.sh endpoint answers
   * 401 without one, so the directory reads GitHub unless this is set.
   * Stored in the Keychain like gatewayToken; masked on the way out.
   */
  skillsShToken?: string;
  launchAtLogin: boolean;
  composerSendKey: ComposerSendKey;
  defaultMode: AgentMode;
  /** Default isolation for conversations created inside Git projects. */
  defaultWorkspaceMode: WorkspaceMode;
  defaultPermission: HarnessPermissionProfile;
  defaultAgentId?: string;
  /** Root folder for Inbox / tasks started without opening a project. */
  projectlessFolder?: string;
  remoteAccess: RemoteAccess;
  /** Whether the web app at cpcl.dev may reach this computer. */
  remoteHostedApp: boolean;
  /** The `capsule` command may open this workspace from a terminal on this computer. */
  terminalCommand: boolean;
  /** The origin of an HTTPS proxy on this computer. */
  remotePublicUrl?: string;
  /** The relay paired phones may use from another network. Absent: none. */
  remoteRelay?: string;
  analyticsEnabled: boolean;
  appearanceTheme: AppearanceTheme;
  appearanceLight: AppearancePalette;
  appearanceDark: AppearancePalette;
  webAccess: WebAccess;
  sandbox: SandboxMode;
  outputDetail: OutputDetail;
  reasoningSummary: ReasoningSummary;
  transcriptSize: TranscriptSize;
  transcriptWidth: TranscriptWidth;
  /** Extra family prepended to the code font stack, e.g. JetBrains Mono. */
  customCodeFont?: string;
  codeTextSize: CodeTextSize;
  /** One of TERMINAL_FONT_SIZES. */
  terminalFontSize: number;
  /** On a Mac, Option sends the terminal's Meta key instead of typing a character. */
  terminalOptionKey: boolean;
  notifyRunComplete: boolean;
  notifyApprovals: boolean;
  /** Notify when a command the agent ran without asking has been going for longCommandSeconds. */
  notifyLongCommands: boolean;
  longCommandSeconds: number;
  /** Direct agents may use a simulator the user attached in that thread's panel. */
  agentSimulatorAccess: boolean;
  /** Direct agents may open any website in a hidden page of their own. Pages this computer serves need no setting. */
  agentBrowserPage: boolean;
  /** When a turn stops on a usage limit that names a reset time, resume it then without asking. */
  autoResumeOnLimit: boolean;
  /** After a quit or crash mid-turn, queue that turn's prompt again in direct-route threads. */
  continueAfterRestart: boolean;
  bounceDockOnAttention: boolean;
  /** The Dock icon counts threads waiting on you: decisions, failures, unread finishes. */
  dockBadge: boolean;
  /** Desktop notifications play the system sound. */
  notificationSound: boolean;
  /** Desktop notifications quote the reply, the request or the error. Off, they only name the conversation. */
  notificationDetails: boolean;
  /** Another conversation's news shows as a toast while Capsule is in front. */
  inAppNotifications: boolean;
  showMenuBarExtra: boolean;
  keepAwakeWhileRunning: boolean;
  autoDownloadUpdates: boolean;
  archiveInactiveAfter: ArchiveInactiveAfter;
  /** Prefixed onto new branches created from the inspector. */
  branchPrefix?: string;
  /** Host-local parent for new worktrees; empty keeps the profile default. */
  worktreesDirectory: string;
  /** Tell agents that a reply can show charts, diagrams and mockups. */
  visualReplies: boolean;
  /** Tell agents how to build interfaces with care, and mark signs of careless design in Review. */
  builtInGuides: boolean;
  gitForceWithLease: boolean;
  prDraft: boolean;
  prMergeMethod: PrMergeMethod;
  prReviewDelivery: PrReviewDelivery;
  prWatchAndFix: boolean;
  prAutoMerge: boolean;
  prWatchUntilMerged: boolean;
  /** Settle the thread watching a pull request once it merges. */
  autoSettleMerged: boolean;
  commitInstructions?: string;
  prInstructions?: string;
  /**
   * Rebound keyboard shortcuts, as command id -> chord ("meta+shift+f").
   * Only commands the renderer owns appear here; menu accelerators are
   * declared by the application menu in the main process.
   */
  keybindings?: Record<string, string>;
  /** Apps the user added to Open in, by location on disk. */
  openInApps?: string[];
  /** System-reported apps the user removed from Open in. */
  openInHidden?: string[];
  /** The app the Open in shortcut and primary button use. */
  openInFavorite?: string;
  timeFormat: TimeFormat;
  /** Ask before deleting a conversation or project. */
  confirmDelete: boolean;
  /** Ask before archiving a conversation. */
  confirmArchive: boolean;
  toolCallDisplay: ToolCallDisplay;
  /** A screen reader hears the finished reply, not only that it finished. */
  announceReplies: boolean;
  /** While a turn runs, Files previews the file the agent is reading or editing. */
  followAgent: boolean;
  followUpBehavior: FollowUpBehavior;
  diffLayout: DiffLayout;
  diffFileState: DiffFileState;
  /** New conversations begin in Plan mode. */
  startInPlanMode: boolean;
  /** Per agent, the model a switch to Plan or Act selects. */
  modeModels: ModeModels;
  /** Favorite models as JSON [agentId, modelId] keys, in the order they were starred. */
  favoriteModels: string[];
  /** Personal saved prompts for the composer's `/` menu. A project's own live in its capsule.json. */
  composerPrompts?: PromptTemplate[];
  /**
   * Projects whose agents may start the board tasks they create. Absent means
   * none: an agent-created card is a draft until the person starts it.
   */
  agentTaskAutoStart?: string[];
  /** Review starts with whitespace-only changes hidden; each thread can override it. */
  diffIgnoreWhitespace: boolean;
  /** The first-run setup was finished or put off; existing profiles with projects never see it either way. */
  firstRunDone: boolean;
  /** Per agent: hidden, or launched with another binary, extra arguments or environment. */
  agentOverrides?: AgentOverrides;
}

export const AGENT_MODES: AgentMode[] = [
  "chat",
  "agent",
  "plan",
  "code",
  "research",
  "browser",
  "automation",
];
const WORKSPACE_MODES: WorkspaceMode[] = ["local", "worktree"];
const SEND_KEYS: ComposerSendKey[] = ["enter", "cmd-enter"];
const THEMES: AppearanceTheme[] = ["system", "dark", "light"];
const REMOTE_ACCESS: RemoteAccess[] = ["off", "loopback", "network"];
const PERMISSIONS: HarnessPermissionProfile[] = ["default", "strict", "approve-all"];
const WEB_ACCESS: WebAccess[] = ["off", "ask", "on"];
const SANDBOX: SandboxMode[] = ["off", "ask", "strict"];
const OUTPUT_DETAIL: OutputDetail[] = ["concise", "standard", "verbose"];
const REASONING: ReasoningSummary[] = ["hidden", "collapsed", "visible"];
const TRANSCRIPT_SIZES: TranscriptSize[] = ["s", "m", "l"];
const TRANSCRIPT_WIDTHS: TranscriptWidth[] = ["narrow", "standard", "wide"];
const ARCHIVE_AFTER: ArchiveInactiveAfter[] = ["never", "1d", "7d", "30d"];
const PR_MERGE: PrMergeMethod[] = ["merge", "squash", "rebase"];
const TIME_FORMATS: TimeFormat[] = ["system", "12h", "24h"];
const TOOL_CALL_DISPLAYS: ToolCallDisplay[] = ["compact", "expanded"];
const FOLLOW_UP_BEHAVIORS: FollowUpBehavior[] = ["queue", "steer"];
const DIFF_LAYOUTS: DiffLayout[] = ["split", "unified"];
const DIFF_FILE_STATES: DiffFileState[] = ["expanded", "collapsed"];
const PR_REVIEW: PrReviewDelivery[] = ["current", "new-chat"];

/** The long-command alert thresholds Settings offers, in seconds. */
export const LONG_COMMAND_SECONDS = [10, 30, 60, 120, 300] as const;

function flag(value: boolean | undefined, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

/** Distinct non-empty paths, bounded so a corrupt file cannot grow the list without limit. */
function pathList(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const paths = [...new Set(value.filter((item): item is string => typeof item === "string").map((item) => item.trim()).filter((item) => item && item.length <= 1024))].slice(0, 50);
  return paths.length ? paths : undefined;
}

/** Command id to stored chord. Anything that is not a short string pair is dropped. */
function normalizeKeybindings(value: unknown): Record<string, string> | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter((entry): entry is [string, string] => typeof entry[1] === "string" && entry[0].length <= 64 && entry[1].length <= 64)
    .slice(0, 100);
  return entries.length ? Object.fromEntries(entries) : undefined;
}

export function sanitizeFontName(value: string | undefined): string | undefined {
  const trimmed = value?.trim() ?? "";
  if (!trimmed || trimmed.length > 80) return undefined;
  if (!/^[\w][\w -]*$/.test(trimmed)) return undefined;
  return trimmed;
}

export function normalizeBranchPrefix(value: string | undefined): string | undefined {
  const trimmed = value?.trim() ?? "";
  if (!trimmed) return undefined;
  const cleaned = trimmed
    .replace(/[^A-Za-z0-9._/-]+/g, "-")
    .replace(/^\/+|\/+$/g, "")
    .slice(0, 40);
  return cleaned || undefined;
}

function sanitizeGuidance(value: string | undefined): string | undefined {
  const trimmed = value?.trim() ?? "";
  if (!trimmed) return undefined;
  return trimmed.slice(0, 2000);
}

export function pullRequestWatchEnabled(settings: CapsuleSettings): boolean {
  return settings.prWatchAndFix || settings.prAutoMerge || settings.prWatchUntilMerged;
}

export function applyBranchPrefix(prefix: string | undefined, name: string): string {
  const trimmed = name.trim().replace(/^\/+/, "");
  const pre = normalizeBranchPrefix(prefix);
  if (!trimmed || !pre) return trimmed;
  if (trimmed === pre || trimmed.startsWith(`${pre}/`)) return trimmed;
  return `${pre}/${trimmed}`;
}

export function agentInstructionHints(settings: CapsuleSettings): string[] {
  // outputDetail is a response style now, sent once with the first turn.
  const hints: string[] = [];
  if (settings.webAccess === "off") {
    hints.push("Do not use web search or fetch URLs.");
  }
  if (settings.webAccess === "ask") {
    hints.push("Ask before using web search or fetching URLs.");
  }
  if (settings.sandbox === "strict") {
    hints.push("Do not run shell commands. Stay inside the project folder.");
  }
  if (settings.sandbox === "off") {
    hints.push("You may run project commands without asking.");
  }
  if (settings.commitInstructions) {
    hints.push(`Commit messages: ${settings.commitInstructions}`);
  }
  if (settings.prInstructions) {
    hints.push(`Pull request title and description: ${settings.prInstructions}`);
  }
  if (settings.gitForceWithLease) {
    hints.push("When pushing, use --force-with-lease, not --force.");
  }
  if (settings.prDraft) {
    hints.push("Open pull requests as drafts.");
  }
  if (settings.prMergeMethod === "rebase") {
    hints.push("Merge pull requests with rebase.");
  }
  if (settings.prMergeMethod === "merge") {
    hints.push("Merge pull requests with a merge commit.");
  }
  return hints;
}

export function applyAgentInstructionHints(content: string, settings: CapsuleSettings): string {
  const hints = agentInstructionHints(settings);
  if (hints.length === 0) return content;
  return `${content}\n\n${hints.map((hint) => `Instruction: ${hint}`).join("\n")}`;
}

export function shouldArchiveInactiveSession(input: {
  state: string;
  pinned?: boolean;
  updatedAt: string;
  liveHarness: boolean;
  hasActiveRun: boolean;
  cutoffMs: number;
  now?: number;
}): boolean {
  if (input.state !== "active") return false;
  if (input.pinned) return false;
  if (input.liveHarness || input.hasActiveRun) return false;
  const updated = Date.parse(input.updatedAt);
  if (!Number.isFinite(updated)) return false;
  return (input.now ?? Date.now()) - updated >= input.cutoffMs;
}

export function normalizeCapsuleSettings(input: Partial<CapsuleSettings> = {}): CapsuleSettings {
  const gatewayUrl = input.gatewayUrl?.trim() || DEFAULT_CAPSULE_SETTINGS.gatewayUrl;
  const defaultAgentId = input.defaultAgentId?.trim();
  const agentOverrides = normalizeAgentOverrides(input.agentOverrides);
  return {
    gatewayUrl,
    runtimeMode: pick(input.runtimeMode, RUNTIME_MODES, DEFAULT_CAPSULE_SETTINGS.runtimeMode),
    gatewayToken: input.gatewayToken,
    skillsShToken: input.skillsShToken,
    launchAtLogin: Boolean(input.launchAtLogin),
    composerSendKey: pick(
      input.composerSendKey,
      SEND_KEYS,
      DEFAULT_CAPSULE_SETTINGS.composerSendKey,
    ),
    defaultMode: pick(input.defaultMode, AGENT_MODES, DEFAULT_CAPSULE_SETTINGS.defaultMode),
    defaultWorkspaceMode: pick(
      input.defaultWorkspaceMode,
      WORKSPACE_MODES,
      DEFAULT_CAPSULE_SETTINGS.defaultWorkspaceMode,
    ),
    defaultPermission: pick(
      input.defaultPermission,
      PERMISSIONS,
      DEFAULT_CAPSULE_SETTINGS.defaultPermission,
    ),
    defaultAgentId: defaultAgentId || undefined,
    projectlessFolder: input.projectlessFolder?.trim() || undefined,
    remoteAccess: pick(input.remoteAccess, REMOTE_ACCESS, DEFAULT_CAPSULE_SETTINGS.remoteAccess),
    remoteHostedApp: input.remoteHostedApp === true,
    terminalCommand: input.terminalCommand === true,
    remotePublicUrl: httpsAddress(input.remotePublicUrl),
    remoteRelay: httpsAddress(input.remoteRelay),
    analyticsEnabled: input.analyticsEnabled === true,
    appearanceTheme: pick(input.appearanceTheme, THEMES, DEFAULT_CAPSULE_SETTINGS.appearanceTheme),
    appearanceLight: normalizeAppearancePalette(input.appearanceLight, DEFAULT_LIGHT_PALETTE),
    appearanceDark: normalizeAppearancePalette(input.appearanceDark, DEFAULT_DARK_PALETTE),
    webAccess: pick(input.webAccess, WEB_ACCESS, DEFAULT_CAPSULE_SETTINGS.webAccess),
    sandbox: pick(input.sandbox, SANDBOX, DEFAULT_CAPSULE_SETTINGS.sandbox),
    outputDetail: pick(input.outputDetail, OUTPUT_DETAIL, DEFAULT_CAPSULE_SETTINGS.outputDetail),
    reasoningSummary: pick(input.reasoningSummary, REASONING, DEFAULT_CAPSULE_SETTINGS.reasoningSummary),
    transcriptSize: pick(input.transcriptSize, TRANSCRIPT_SIZES, DEFAULT_CAPSULE_SETTINGS.transcriptSize),
    transcriptWidth: pick(
      input.transcriptWidth,
      TRANSCRIPT_WIDTHS,
      DEFAULT_CAPSULE_SETTINGS.transcriptWidth,
    ),
    customCodeFont: sanitizeFontName(input.customCodeFont),
    codeTextSize: pick(input.codeTextSize, TRANSCRIPT_SIZES, DEFAULT_CAPSULE_SETTINGS.codeTextSize),
    terminalFontSize: TERMINAL_FONT_SIZES.includes(input.terminalFontSize as never)
      ? input.terminalFontSize!
      : DEFAULT_CAPSULE_SETTINGS.terminalFontSize,
    terminalOptionKey: input.terminalOptionKey === true,
    notifyRunComplete: flag(input.notifyRunComplete, DEFAULT_CAPSULE_SETTINGS.notifyRunComplete),
    notifyApprovals: flag(input.notifyApprovals, DEFAULT_CAPSULE_SETTINGS.notifyApprovals),
    notifyLongCommands: flag(input.notifyLongCommands, DEFAULT_CAPSULE_SETTINGS.notifyLongCommands),
    longCommandSeconds: LONG_COMMAND_SECONDS.includes(input.longCommandSeconds as never)
      ? input.longCommandSeconds!
      : DEFAULT_CAPSULE_SETTINGS.longCommandSeconds,
    agentSimulatorAccess: flag(input.agentSimulatorAccess, DEFAULT_CAPSULE_SETTINGS.agentSimulatorAccess),
    agentBrowserPage: flag(input.agentBrowserPage, DEFAULT_CAPSULE_SETTINGS.agentBrowserPage),
    autoResumeOnLimit: flag(input.autoResumeOnLimit, DEFAULT_CAPSULE_SETTINGS.autoResumeOnLimit),
    continueAfterRestart: flag(input.continueAfterRestart, DEFAULT_CAPSULE_SETTINGS.continueAfterRestart),
    bounceDockOnAttention: flag(
      input.bounceDockOnAttention,
      DEFAULT_CAPSULE_SETTINGS.bounceDockOnAttention,
    ),
    dockBadge: flag(input.dockBadge, DEFAULT_CAPSULE_SETTINGS.dockBadge),
    notificationSound: flag(input.notificationSound, DEFAULT_CAPSULE_SETTINGS.notificationSound),
    notificationDetails: flag(input.notificationDetails, DEFAULT_CAPSULE_SETTINGS.notificationDetails),
    inAppNotifications: flag(input.inAppNotifications, DEFAULT_CAPSULE_SETTINGS.inAppNotifications),
    showMenuBarExtra: flag(input.showMenuBarExtra, DEFAULT_CAPSULE_SETTINGS.showMenuBarExtra),
    autoDownloadUpdates: flag(input.autoDownloadUpdates, DEFAULT_CAPSULE_SETTINGS.autoDownloadUpdates),
    keepAwakeWhileRunning: flag(
      input.keepAwakeWhileRunning,
      DEFAULT_CAPSULE_SETTINGS.keepAwakeWhileRunning,
    ),
    archiveInactiveAfter: pick(
      input.archiveInactiveAfter,
      ARCHIVE_AFTER,
      DEFAULT_CAPSULE_SETTINGS.archiveInactiveAfter,
    ),
    branchPrefix: normalizeBranchPrefix(input.branchPrefix),
    worktreesDirectory: typeof input.worktreesDirectory === "string" ? input.worktreesDirectory.trim() : "",
    visualReplies: flag(input.visualReplies, DEFAULT_CAPSULE_SETTINGS.visualReplies),
    builtInGuides: flag(input.builtInGuides, DEFAULT_CAPSULE_SETTINGS.builtInGuides),
    gitForceWithLease: flag(input.gitForceWithLease, DEFAULT_CAPSULE_SETTINGS.gitForceWithLease),
    prDraft: flag(input.prDraft, DEFAULT_CAPSULE_SETTINGS.prDraft),
    prMergeMethod: pick(input.prMergeMethod, PR_MERGE, DEFAULT_CAPSULE_SETTINGS.prMergeMethod),
    prReviewDelivery: pick(
      input.prReviewDelivery,
      PR_REVIEW,
      DEFAULT_CAPSULE_SETTINGS.prReviewDelivery,
    ),
    prWatchAndFix: flag(input.prWatchAndFix, DEFAULT_CAPSULE_SETTINGS.prWatchAndFix),
    prAutoMerge: flag(input.prAutoMerge, DEFAULT_CAPSULE_SETTINGS.prAutoMerge),
    prWatchUntilMerged: flag(
      input.prWatchUntilMerged,
      DEFAULT_CAPSULE_SETTINGS.prWatchUntilMerged,
    ),
    autoSettleMerged: flag(input.autoSettleMerged, DEFAULT_CAPSULE_SETTINGS.autoSettleMerged),
    commitInstructions: sanitizeGuidance(input.commitInstructions),
    prInstructions: sanitizeGuidance(input.prInstructions),
    keybindings: normalizeKeybindings(input.keybindings),
    openInApps: pathList(input.openInApps),
    openInHidden: pathList(input.openInHidden),
    openInFavorite: typeof input.openInFavorite === "string" && input.openInFavorite.trim() ? input.openInFavorite.trim() : undefined,
    timeFormat: pick(input.timeFormat, TIME_FORMATS, DEFAULT_CAPSULE_SETTINGS.timeFormat),
    confirmDelete: flag(input.confirmDelete, DEFAULT_CAPSULE_SETTINGS.confirmDelete),
    confirmArchive: flag(input.confirmArchive, DEFAULT_CAPSULE_SETTINGS.confirmArchive),
    announceReplies: flag(input.announceReplies, DEFAULT_CAPSULE_SETTINGS.announceReplies),
    toolCallDisplay: pick(input.toolCallDisplay, TOOL_CALL_DISPLAYS, DEFAULT_CAPSULE_SETTINGS.toolCallDisplay),
    followAgent: flag(input.followAgent, DEFAULT_CAPSULE_SETTINGS.followAgent),
    followUpBehavior: pick(input.followUpBehavior, FOLLOW_UP_BEHAVIORS, DEFAULT_CAPSULE_SETTINGS.followUpBehavior),
    diffLayout: pick(input.diffLayout, DIFF_LAYOUTS, DEFAULT_CAPSULE_SETTINGS.diffLayout),
    diffFileState: pick(input.diffFileState, DIFF_FILE_STATES, DEFAULT_CAPSULE_SETTINGS.diffFileState),
    startInPlanMode: flag(input.startInPlanMode, DEFAULT_CAPSULE_SETTINGS.startInPlanMode),
    modeModels: normalizeModeModels(input.modeModels),
    favoriteModels: normalizeFavoriteModels(input.favoriteModels),
    ...(input.composerPrompts?.length ? { composerPrompts: normalizePromptTemplates(input.composerPrompts) } : {}),
    ...(Array.isArray(input.agentTaskAutoStart) && input.agentTaskAutoStart.length ? {
      agentTaskAutoStart: [...new Set(input.agentTaskAutoStart.filter((id): id is string => typeof id === "string" && id.length > 0 && id.length <= 256))].slice(0, 500),
    } : {}),
    diffIgnoreWhitespace: flag(input.diffIgnoreWhitespace, DEFAULT_CAPSULE_SETTINGS.diffIgnoreWhitespace),
    firstRunDone: flag(input.firstRunDone, DEFAULT_CAPSULE_SETTINGS.firstRunDone),
    ...(agentOverrides ? { agentOverrides } : {}),
  };
}
