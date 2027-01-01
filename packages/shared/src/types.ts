import type { HarnessPermissionProfile } from "./harness.js";
import type { OmittedDiffFile } from "./review-hunks.js";

export type ConnectionState =
  | "connected"
  | "connecting"
  | "disconnected"
  | "authentication_required"
  | "error";

export type RuntimeKind = "openclaw" | "mock";

export type AgentMode =
  | "chat"
  | "agent"
  | "plan"
  | "code"
  | "research"
  | "browser"
  | "automation";

export type AgentStatus = "idle" | "running" | "offline" | "error";

export type WorkspaceMode = "local" | "worktree";

export type AgentKind = "agent" | "system";

export type RunStatus =
  | "queued"
  | "running"
  | "waiting"
  | "approval_required"
  | "completed"
  | "failed"
  | "cancelled"
  | "blocked";

export type PolicyDecisionKind = "allow" | "approval" | "block";

export type PolicyScope =
  | "workspace"
  | "project"
  | "agent"
  | "skill"
  | "task";

export type MockScenario =
  | "successful_run"
  | "failed_run"
  | "approval_required"
  | "verification_failure"
  | "multi_agent"
  | "long_running"
  | "tool_failure"
  | "tool_run"
  | "visual_reply"
  | "goal"
  | "agent_question";

export interface RuntimeStatus {
  state: ConnectionState;
  kind: RuntimeKind;
  gatewayUrl: string;
  gatewayHost: string;
  gatewayPort: number;
  openclawVersion?: string;
  protocol?: number;
  methods?: string[];
  agentCount: number;
  sessionCount: number;
  activeRunCount: number;
  error?: string;
}

export interface SubsystemStatus {
  capsuleCore: ConnectionState;
  openclawGateway: ConnectionState;
  database: ConnectionState;
  keychain: ConnectionState;
}

export interface Agent {
  id: string;
  name: string;
  description: string;
  runtime: RuntimeKind;
  model?: string;
  workspace?: string;
  skills: string[];
  tools: string[];
  permissions: Record<string, PolicyDecisionKind>;
  status: AgentStatus;
  kind: AgentKind;
}

export interface Skill {
  /** Local display metadata. No paths or executable markup. */
  provider?: { name: string; logo?: string };
  id: string;
  name: string;
  /** Absent when the source does not declare one — do not synthesise "1.0.0". */
  version?: string;
  description: string;
  source: string;
  status: "installed" | "disabled" | "invalid" | "available";
  requirements: string[];
  permissions: Record<string, PolicyDecisionKind>;
  packName?: string;
  content?: string;
  installs?: number;
  tags?: string[];
  author?: string;
  url?: string;
  files?: Array<{ path: string; contents: string; }>;
  /** Local SKILL.md path when this entry was discovered from an agent CLI. */
  location?: string;
  /** True when another CLI owns the files and Capsule must not remove them. */
  managedExternally?: boolean;
}

/** One skill in the live catalog, as read from its source repository. */
export interface SkillCatalogEntry {
  id: string;
  name: string;
  /** "owner/repo" the skill lives in. */
  source: string;
  url: string;
  description?: string;
  /** Stars on the source repository. Absent when the fetch did not return it. */
  stars?: number;
  /** Install count, when the source reports one (skills.sh does; GitHub does not). */
  installs?: number;
  /** Where this entry came from, so the card can say. */
  origin?: "github" | "skills.sh";
  /** Path to SKILL.md inside the repo. */
  docPath?: string;
  /** Branch the paths above resolve against. */
  ref?: string;
}

export interface SkillCatalogPage {
  entries: SkillCatalogEntry[];
  /** Per-source failures, so a partial catalog can say what is missing. */
  errors: string[];
  fetchedAt: number;
  /** Whether a skills.sh token was configured for this fetch. */
  skillsShConnected?: boolean;
}

export interface SkillsShSearchResult {
  id: string;
  slug: string;
  name: string;
  source: string;
  /** Absent when the source does not report one. Never substitute a guess. */
  installs?: number;
  sourceType: string;
  installUrl?: string | null;
  url: string;
  description?: string;
}

export interface Workspace {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
}

export interface Project {
  id: string;
  workspaceId: string;
  name: string;
  description?: string;
  /** Primary folder: cwd, git, AGENTS.md, and new chats. */
  workingDirectory?: string;
  /** Extra folders the agent and Files panel can read; git stays on the primary. */
  extraFolders?: string[];
  /** Saved, project-scoped commands exposed in the titlebar. */
  actions?: ProjectAction[];
  /** Saved image path. When absent, Capsule probes common project icon paths. */
  iconPath?: string;
  /** Resolved image payload returned to the renderer; never stored in SQLite. */
  iconDataUrl?: string;
  defaultAgentId?: string;
  defaultSkillIds: string[];
  defaultMode: AgentMode;
  /**
   * Where new conversations in this project run. Unset means the app-wide
   * default: a repo you always want isolated and one you never do cannot be
   * expressed by one global switch.
   */
  defaultWorkspaceMode?: WorkspaceMode;
  /** Base for new worktree conversations. Unset means the remote default branch, else HEAD. */
  defaultWorktreeBaseRef?: string;
  /** The agent that reads each change here and sends back what it finds. Chosen on this computer, never by the repository. */
  checkedBy?: import("./harness.js").HarnessId;
  /**
   * What capsule.json in this project's folder says, if anything. Read on
   * every list rather than stored: it is a file someone edits with the app
   * open, and a stale copy would be worse than none.
   */
  projectFile?: import("./project-file.js").ProjectFileState;
  createdAt: string;
  updatedAt: string;
}

export interface Session {
  id: string;
  workspaceId: string;
  projectId: string;
  agentId: string;
  title: string;
  mode: AgentMode;
  state: "active" | "archived";
  openclawSessionKey?: string;
  harnessId?: import("./harness.js").HarnessId;
  harnessState?: import("./harness.js").HarnessSessionState;
  acpMode?: import("./harness.js").AcpMode;
  permissionProfile?: string;
  modelOverride?: string;
  /** Native ACP identity, retained across process exits; never a live-process claim. */
  directSession?: DirectSessionIdentity;
  /**
   * What a fresh agent session for this thread starts from after edit-from-here
   * dropped the old one: the route the thread is on and its saved controls.
   * A thread keeps the route it started on even without a live identity.
   */
  carryOver?: SessionCarryOver;
  /** Set on a thread made by forking another one at a turn. The original is never changed. */
  forkedFrom?: ForkOrigin;
  pinned?: boolean;
  /** Stable ordering among pinned conversations; lower values appear first. */
  pinOrder?: number;
  /** Per-thread cwd for Inbox / projectless tasks. Project repos leave this unset. */
  workingDirectory?: string;
  /** Whether the conversation shares the project checkout or owns a Git worktree. */
  workspaceMode?: WorkspaceMode;
  /** Branch created for a worktree conversation. */
  worktreeBranch?: string;
  /** A board card that has not started: the prompt it will send, and what it waits for. */
  pendingStart?: import("./board.js").PendingStart;
  /** When the person marked this card done. Only this starts cards chained behind it. */
  doneAt?: string;
  /** Whether the next turn plans or acts. Absent means act. */
  turnMode?: import("./plan-mode.js").TurnMode;
  /** Set on a candidate of a best-of-N comparison: the ThreadGroup it belongs to. Fixed at creation. */
  groupId?: string;
  /** Imported from an agent's own history, or continued from another thread. Fixed at creation. */
  origin?: import("./thread-origin.js").ThreadOrigin;
  /** A worktree thread's pull request as last read. Written on its own, never by a turn. */
  pullRequest?: import("./thread-pull-request.js").ThreadPullRequest;
  /** Set while a worktree thread is paused. Written on its own, never by a turn. */
  paused?: import("./thread-pause.js").ThreadPause;
  /** What this conversation's agent keeps working toward. Written on its own, never by a turn. */
  goal?: import("./goals.js").SessionGoal;
  /** The user's labels, canonical and sorted. Written on its own, never by a turn. */
  tags?: string[];
  /** Held in memory only: never written to the database, gone on quit unless kept. */
  temporary?: boolean;
  /** When the person last had this thread on screen; see `thread-state.ts`. */
  lastViewedAt?: string;
  /** Set when the person called the thread done; a new turn clears it. */
  settledAt?: string;
  /** Hidden from the active list until this time; a new turn clears it. */
  snoozedUntil?: string;
  /** Only a decision it waits for is announced. */
  muted?: boolean;
  /** What that branch started from, as chosen or resolved: `origin/main`, `HEAD`. */
  worktreeBaseRef?: string;
  /** The agent profile that started this conversation, by id. */
  profileId?: string;
  /** The automation that started this conversation, by its key. */
  automationId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface SessionCarryOver {
  /** Absent when the thread never had an agent session to keep the route of. */
  route?: "direct" | "gateway";
  configuration?: Record<string, string | boolean>;
  /**
   * The agent has not seen this thread's transcript: the next prompt carries
   * it as context. Set by a fork and by a conversation restore, whose fresh
   * agent session would otherwise start knowing nothing of the kept turns.
   */
  replayTranscript?: boolean;
  /** Only messages after this time are carried: the person cleared the ones before it. */
  replayAfter?: string;
  /** A handoff summary the next prompt carries once, ahead of the request. */
  brief?: string;
}

export interface ForkOrigin {
  sessionId: string;
  /** The turn in the original thread the fork copies up to and including. */
  runId: string;
}

export interface DirectSessionIdentity {
  sessionId: string;
  harnessId: string;
  cwd: string;
  /** Preset command identity, excluding user model overrides. */
  launchSignature: string;
  /** Explicit, acknowledged per-conversation choices; reapplied after resume. */
  configuration?: Record<string, string | boolean>;
  /** When the agent last cleared its conversation and moved to this session. */
  clearedAt?: string;
}

export type AgentPromptBlock =
  | { type: "text"; text: string }
  | { type: "image"; mimeType: string; data: string }
  | { type: "resource"; resource: { uri: string; mimeType: string; text: string } | { uri: string; mimeType: string; blob: string } };

export type BackgroundBrowserCommand = { kind: "start"; url: string } | { kind: "close" } | { kind: "agent" | "share"; allowed: boolean };
export interface BackgroundBrowserView {
  exists: boolean;
  agentAllowed?: boolean;
  remoteShared?: boolean;
  expiresAt?: number;
  url?: string;
  image?: string;
  error?: string;
  capturedAt?: number;
  /** The agent opened it for itself. */
  own?: boolean;
  /** Where the agent last pointed, as a share of the page, and how many times it has. */
  pointer?: { x: number; y: number; count: number };
}

export interface UpdateProjectInput {
  name?: string;
  description?: string;
  workingDirectory?: string | null;
  extraFolders?: string[];
  actions?: ProjectAction[];
  iconPath?: string | null;
  defaultAgentId?: string | null;
  defaultMode?: AgentMode;
  /** null clears the override and returns the project to the app-wide default. */
  defaultWorkspaceMode?: WorkspaceMode | null;
  /** null returns new worktrees to the remote default branch. */
  defaultWorktreeBaseRef?: string | null;
  /** null stops checking each turn. */
  checkedBy?: import("./harness.js").HarnessId | null;
}

export interface FileEntry {
  name: string;
  path: string;
  type: "file" | "directory";
  /** The project's ignore rules match it. Set only on Files tree listings. */
  ignored?: true;
  /** A link on disk. Only one that stays inside the project can be opened. */
  link?: "inside" | "outside" | "broken";
  /** The line a search named after the file, as in `src/app.ts:12`. */
  line?: number;
}

export interface ProjectAction {
  id: string;
  name: string;
  command: string;
  /** Optional local URL selected in the Browser panel after the action starts. */
  previewUrl?: string;
  /**
   * Run this automatically when a conversation gets its own worktree. A fresh
   * checkout usually needs an install before anything else works.
   */
  runOnWorktreeCreate?: boolean;
  /** With `runOnWorktreeCreate`: the conversation's first message waits until this has finished. */
  waitBeforeFirstTurn?: boolean;
  /**
   * Open the preview URL when the action runs. Defaults to true for an action
   * that has one — that was the only behaviour before this was a choice.
   */
  openPreview?: boolean;
  /** The project's check command: what `@diagnostics` runs and attaches. */
  check?: boolean;
  /**
   * With `check`: run it when a turn has changed files, and give a failure back
   * to the agent. Chosen on this computer; a project file cannot set it.
   */
  checkAfterTurn?: boolean;
}

export interface ProjectActionRun {
  projectId: string;
  actionId: string;
  sessionId?: string;
  status: "running" | "stopping" | "completed" | "failed" | "stopped";
  pid?: number;
  output: string;
  startedAt: string;
  completedAt?: string;
}

export interface LocalServer {
  port: number;
  command: string;
  pid: number;
  url: string;
  title?: string;
  protocol: "http" | "https";
}

/**
 * Whether Capsule's touch bridge can drive this device. The bridge is an
 * XCUITest runner Xcode builds once and runs per device; until it answers,
 * the screen is view-only and the state says why.
 */
export type SimulatorTouch =
  | { state: "unavailable"; detail: string }
  | { state: "idle" }
  | { state: "building"; since: number }
  | { state: "starting"; since: number }
  | { state: "ready"; width: number; height: number }
  | { state: "failed"; detail: string };

/** One iOS Simulator device as `simctl` reports it. */
export interface Simulator {
  udid: string;
  name: string;
  /** "iOS 26.4", "iPadOS 26.4", "watchOS 12.0" and so on. */
  runtime: string;
  family: "iPhone" | "iPad" | "Apple Watch" | "Apple TV" | "Apple Vision" | "Other";
  state: "Booted" | "Booting" | "Shutdown" | "Shutting Down" | "Unknown";
  lastBootedAt?: string;
  touch: SimulatorTouch;
  /** A screen recording is in progress. */
  recording: boolean;
}

/** Device settings the Tools drawer reads back after each change. */
export interface SimulatorDeviceSettings {
  appearance?: "light" | "dark";
  contentSize?: string;
  increaseContrast?: boolean;
  orientation?: SimulatorOrientation;
  recording: boolean;
}

export type SimulatorOrientation = "portrait" | "landscapeLeft" | "landscapeRight" | "portraitUpsideDown";

/** What the simulator surface can do on this machine. `supported` is false off macOS or without Xcode. */
export interface SimulatorInventory {
  supported: boolean;
  reason?: string;
  devices: Simulator[];
}

/** One captured frame of a simulator's screen, already bounded for IPC. */
export interface SimulatorFrame {
  udid: string;
  /** JPEG data URL, longest edge capped in main. */
  dataUrl: string;
  /** The full framebuffer size, so taps can be mapped back to it. */
  pixelWidth: number;
  pixelHeight: number;
  /** Logical points, once the touch bridge has reported them. */
  pointWidth?: number;
  pointHeight?: number;
  capturedAt: string;
}

export interface SimulatorApp {
  bundleId: string;
  name: string;
  type: "User" | "System";
}

/** One thing on a simulator's screen, as assistive technology reads it. In points from the top left. */
export interface SimulatorElement {
  /** "button", "text field", "switch" and so on. */
  role: string;
  label?: string;
  value?: string;
  /** The identifier the app's own tests use for it. */
  id?: string;
  x: number;
  y: number;
  width: number;
  height: number;
  disabled?: boolean;
  selected?: boolean;
}

/** Every operation the desktop performs on a simulator: one typed action per control. */
export type SimulatorAction =
  | { type: "boot" }
  | { type: "shutdown" }
  | { type: "reveal" }
  | { type: "appearance"; style: "light" | "dark" }
  | { type: "openUrl"; url: string }
  | { type: "launch"; bundleId: string }
  | { type: "terminate"; bundleId: string }
  /** Build (first time) and start the touch bridge for this device. Long-running. */
  | { type: "connect" }
  | { type: "tap"; x: number; y: number }
  | { type: "press"; x: number; y: number; durationMs?: number }
  | { type: "swipe"; fromX: number; fromY: number; toX: number; toY: number; durationMs?: number }
  /** Two fingers on the app in front: a scale below 1 zooms out, above 1 zooms in. */
  | { type: "pinch"; scale: number }
  | { type: "text"; text: string }
  | { type: "key"; key: "return" | "delete" }
  | { type: "button"; name: "HOME" }
  | { type: "rotate"; orientation: SimulatorOrientation }
  | { type: "contentSize"; size: "increment" | "decrement" }
  | { type: "contrast"; enabled: boolean }
  | { type: "statusBar"; mode: "clean" | "clear" }
  | { type: "location"; latitude: number; longitude: number }
  | { type: "clearLocation" }
  | { type: "push"; bundleId: string; title: string; body: string }
  | { type: "privacy"; action: "grant" | "revoke" | "reset"; service: string; bundleId?: string }
  /** Stop resolves with the recording's file. */
  | { type: "record"; mode: "start" | "stop" };

/** Landing a worktree conversation's changes on the project's own checkout. */
export interface ApplyResult {
  /** True when the changes were written, conflicts or not. */
  applied: boolean;
  /** Paths as they now stand in the checkout. */
  files: string[];
  /** Paths left with conflict markers. */
  conflicts: string[];
  /** The hidden ref holding the checkout as it was before; undo takes it. */
  undoRef?: string;
  detail?: string;
}

/** One apply, read back from its undo ref. */
export interface ApplyRecord {
  undoRef: string;
  at: string;
  files: string[];
  /** Every path the apply wrote or removed, rename sources included. */
  paths: string[];
  conflicts: string[];
  branch?: string;
}

/** Whether a thread can apply now, and the apply it can still undo. */
export interface WorktreeApplyStatus {
  available: boolean;
  /** Why it cannot, in words for a disabled control. */
  reason?: string;
  /** Files the worktree would change; 0 when unknown or none. */
  files: number;
  /** Shown until the thread's next turn starts. */
  lastApply?: ApplyRecord;
}

export interface RewindResult {
  ok: boolean;
  detail: string;
  /** The removed prompt, for the composer to take back. */
  prompt?: string;
  attachments?: MessageAttachment[];
  skillId?: string;
}

/**
 * What a restore puts back. Files rewrites the folder from the turn's
 * checkpoint; conversation hides every turn after it and starts a fresh agent
 * session; both does the two together.
 */
export type RestoreScope = "files" | "conversation" | "both";

export interface RestoreRequest {
  /** The turn to go back to. */
  runId: string;
  scope: RestoreScope;
}

/**
 * The one restore Redo can reverse: the latest in its thread, while nothing
 * new has happened there since. A new turn discards it.
 */
export interface RedoPoint {
  id: string;
  sessionId: string;
  /** Absent for Edit from here on the first prompt, which keeps no turn. */
  targetRunId?: string;
  scope: RestoreScope;
  /** Edit from here is a conversation restore that also takes back its prompt. */
  edit?: boolean;
  createdAt: string;
  filesSaved: boolean;
  hiddenMessages: number;
}

export interface RestoreResult extends RewindResult {
  redo?: RedoPoint;
}

export type ForkWorkspace = "same" | "worktree";

export interface ForkSessionInput {
  sessionId: string;
  runId: string;
  workspace: ForkWorkspace;
}

/** One thread in a fork group, described well enough to choose between them. */
export interface ForkBranch {
  sessionId: string;
  title: string;
  original: boolean;
  /** When the fork was made; absent for the original. */
  forkedAt?: string;
  worktree: boolean;
  /** Turns taken in this thread after the fork point. */
  turnsSince: number;
  latestStatus?: RunStatus;
  archived: boolean;
}

/** The threads that share history up to one turn, anchored on that turn in the thread being read. */
export interface ForkBranchGroup {
  /** The turn in the current thread where the branches part. */
  anchorRunId: string;
  branches: ForkBranch[];
  currentIndex: number;
}

export interface SimulatorActionResult {
  file?: string;
}

export interface GitChange {
  path: string;
  code: string;
  /** Lines added, from `git diff --numstat`. Absent for binary or untracked files. */
  added?: number;
  /** Lines removed. Absent for binary or untracked files. */
  removed?: number;
}

export interface ContentHit {
  path: string;
  line: number;
  text: string;
  /** Where the match is in `text`, when it takes more than the typed letters to find it again. */
  match?: { start: number; length: number };
}

export interface ContentSearchOptions {
  matchCase?: boolean;
  /** Only where the text stands on its own, not inside a longer word. */
  wholeWord?: boolean;
  /** The text is a regular expression, read one line at a time. */
  pattern?: boolean;
  /** Matches to list before stopping, 60 unless asked for more. */
  limit?: number;
  /** Files to list every match of, not only the first few. */
  whole?: string[];
}

/** Matching lines, and what the list leaves out. */
export interface ContentSearchResult {
  hits: ContentHit[];
  /** Matching lines not listed, by file: only the first few of each are. */
  more: Record<string, number>;
  /** Files too large to search. */
  tooLarge: number;
  /** The list stopped at its limit, so other files may match too. */
  cut: boolean;
  /** Why the search stopped early or never began, such as a pattern that cannot be read. */
  problem?: string;
}

export interface GitPullRequestStackMembership {
  /** Host stack id, not a pull request number. */
  number: number;
  size: number;
  /** 1-based position from the stack base. */
  position: number;
  base: string;
}

export interface GitPullRequestStackLayer {
  number: number;
  title?: string;
  isDraft?: boolean;
  headSha?: string;
  headBranch: string;
  state: string;
}

/** Host-native stack, layers ordered from the base up. */
export interface GitPullRequestStack {
  number: number;
  url?: string;
  base: string;
  layers: GitPullRequestStackLayer[];
}

export interface GitPullRequestStackHead {
  number: number;
  headSha: string;
}

/** The stack Capsule showed, so a merge or rebase can refuse a stale reading. */
export interface GitPullRequestStackAction {
  number: number;
  url: string;
  stackNumber: number;
  heads: GitPullRequestStackHead[];
}

export interface GitPullRequest {
  number: number;
  url: string;
  title: string;
  isDraft: boolean;
  state: string;
  mergeState?: string;
  reviewDecision?: string;
  checks?: "pending" | "success" | "failure" | "none";
  checksSummary?: string;
  author?: string;
  headRefName?: string;
  /** The commit these checks and reviews are about. */
  headCommit?: string;
  createdAt?: string;
  updatedAt?: string;
  stack?: GitPullRequestStackMembership;
  /** In a list: the signed-in person was asked to review it and has not yet. */
  awaitsReview?: boolean;
}

export interface GitPullRequestActivity {
  id: string;
  kind: "comment" | "review";
  author?: string;
  body: string;
  createdAt?: string;
  state?: string;
  /** For a comment on the diff: its file, and its line unless that code has changed since. */
  path?: string;
  line?: number;
  /** For a comment on the diff, when GitHub said: whether its conversation was settled, or its code changed since. */
  thread?: { resolved: boolean; outdated: boolean };
  /** What was answered under it, oldest first. */
  replies?: GitPullRequestActivity[];
}

export interface GitPullRequestCommit {
  oid: string;
  title: string;
  body?: string;
  authoredAt?: string;
  authors: string[];
}

/** A label, with the colour the repository gave it. Repositories pick these deliberately, and they make a label scannable. */
export interface GitPullRequestLabel {
  name: string;
  /** Six hex digits, no leading `#`, exactly as GitHub stores it. */
  color?: string;
  description?: string;
}

/** One check run or status context reported against a pull request's head. */
export interface GitPullRequestCheck {
  name: string;
  /** The workflow it belongs to, when GitHub names one. */
  workflow?: string;
  state: "success" | "failure" | "pending" | "skipped" | "neutral" | "cancelled";
  url?: string;
  startedAt?: string;
  completedAt?: string;
}

export interface GitPullRequestFile {
  path: string;
  additions: number;
  deletions: number;
}

/** How the person signed in to GitHub stands with a pull request. */
export interface PullRequestViewer {
  /** They opened it, so GitHub only lets them comment. */
  author: boolean;
  /** They began a review on GitHub and have not submitted it. */
  pending?: boolean;
  /** Their latest submitted review, and the commit it was about. */
  review?: { state: string; commit?: string };
}

/** Host-backed detail for Capsule's in-app pull-request reader. */
export interface GitPullRequestDetail extends GitPullRequest {
  /** Absent when GitHub did not say. */
  viewer?: PullRequestViewer;
  /** Set when it comes from a fork: which one, and whether its author lets others push to it. */
  fork?: { repository: string; editable: boolean };
  body: string;
  mergedAt?: string;
  closedAt?: string;
  baseRefName?: string;
  additions: number;
  deletions: number;
  changedFiles: number;
  labels: GitPullRequestLabel[];
  reviewers: string[];
  /*
   * Avatars by GitHub login, as data URIs.
   *
   * Fetched in the main process and inlined, because the renderer's CSP
   * allows images only from itself and `data:` — and widening it to reach
   * github.com would put every pull request view on the network from inside
   * the renderer. Absent for anyone whose avatar could not be fetched, which
   * is what the initials fallback is for.
   */
  avatars?: Record<string, string>;
  activity: GitPullRequestActivity[];
  commits: GitPullRequestCommit[];
  files: GitPullRequestFile[];
  /*
   * Every check by name, not just the one word `checks` reduces them to. The
   * rollup answers "is anything failing"; this answers "what is failing", and
   * GitHub already sends it in the same response.
   */
  checkRuns: GitPullRequestCheck[];
  /** Full stack, when GitHub reports this pull request as a layer. */
  stackDetail?: GitPullRequestStack;
  diff: string;
  /*
   * Why there is no patch, when there is none. GitHub refuses a diff of more
   * than 300 files outright, and without this the Code tab said only "No patch
   * was returned" — which reads as a bug in Capsule rather than a limit at the
   * other end that no amount of retrying will move.
   */
  diffUnavailable?: string;
  /** Changed files left out of `diff`, when Capsule had to work it out here and it held too much. */
  diffOmitted?: OmittedDiffFile[];
}

/** Something a person does to a pull request on GitHub, tied to the commit they were looking at. */
export interface PullRequestAction {
  kind: "merge" | "ready" | "close" | "rerun";
  url: string;
  number: number;
  headCommit: string;
}

/**
 * What a commit takes: the index exactly as staged, or every change to these
 * paths (untracked included) while anything else staged stays out.
 */
export type GitCommitScope = { staged: true } | { paths: string[] };

/** How a pull joins the branch to its upstream: fast-forward only, or replay local commits on top. */
export type GitPullMode = "ff-only" | "rebase";

/** Something Git stopped part-way through, usually on conflicts. `am` applies patches from mail. */
export interface GitOperation {
  kind: "merge" | "rebase" | "cherry-pick" | "revert" | "am";
  /** The branch a rebase is moving; HEAD is on none until it ends. */
  branch?: string;
  step?: number;
  total?: number;
}

export interface GitStatus {
  available: boolean;
  /** A folder is set but is not there: moved, renamed, or on a drive that is not connected. */
  folderMissing?: boolean;
  isRepo: boolean;
  branch?: string;
  dirty: boolean;
  changed: number;
  summary: string;
  files: GitChange[];
  /** Where the folder sits in its repository, ending in a slash; absent at the root. `files` are named from the root. */
  prefix?: string;
  branches: string[];
  ghAvailable?: boolean;
  /** Commits on HEAD that `upstream` lacks, and the reverse. Absent with no upstream. */
  ahead?: number;
  behind?: number;
  /** The same-named remote branch HEAD tracks, as `remote/branch`. Absent: never published. */
  upstream?: string;
  /** Where a push goes: the branch's push remote, remote.pushDefault, its remote, the only remote, or origin. */
  pushRemote?: string;
  /** The push remote's HEAD branch, else a local main or master. */
  defaultBranch?: string;
  /** Remote-tracking branches with no local branch of that name, as `remote/branch`. */
  remoteBranches?: string[];
  /** Local branches checked out in another worktree, with that worktree's folder. */
  checkedOutElsewhere?: Record<string, string>;
  /** Local branches Git has open in a worktree whose folder is gone, with where it was. */
  missingWorktrees?: Record<string, string>;
  /** Client hooks a commit or push runs, so a slow one can say why. */
  hooks?: string[];
  operation?: GitOperation;
  /** Totals across `files`, for a one-line "+12 −3" summary. */
  added?: number;
  removed?: number;
  pullRequest?: GitPullRequest;
  /** True once a pull-request reading has landed; `pullRequest` undefined then means there is none. */
  pullRequestKnown?: boolean;
  /** Where this branch is pushed, when the GitHub command line has no account there and cannot open a pull request. */
  pullRequestHost?: string;
}

export interface MessageAttachment {
  name: string;
  path: string;
  size: number;
  mimeType?: string;
  /*
   * A small preview of an image attachment, as a data URI.
   *
   * The renderer cannot load the file itself — its CSP allows images from
   * `self` and `data:` only — so the main process makes the thumbnail and
   * inlines it.
   */
  thumbnail?: string;
  /** Set when the file is composer context (a conversation, a diff, a page) rather than a file the user picked. */
  context?: import("./composer-context.js").ContextAttachment;
}

export interface ChatMessage {
  id: string;
  sessionId: string;
  role: "user" | "assistant" | "system";
  content: string;
  /** Display excerpt only; the full message remains in local history. */
  contentTruncated?: boolean;
  attachments?: MessageAttachment[];
  /** Set when the turn is something other than a plain message: a steer sent
   *  into an in-flight run, or a prompt Capsule or a hook wrote. Carries
   *  intent the content should not. */
  kind?: "steer" | "automatic";
  runId?: string;
  createdAt: string;
}

/** What a direct agent has written of a message it has not finished. Never saved: the finished message replaces it. */
export interface ReplyProgress {
  sessionId: string;
  runId: string;
  /** Everything so far, so one that was missed costs nothing. */
  text: string;
}

/** One page of a conversation, oldest-first, with a cursor for the page before it. */
export interface MessagePage {
  messages: ChatMessage[];
  /** True when older messages exist before `messages[0]`. */
  hasMore: boolean;
}

export interface ContractRequirement {
  id: string;
  description: string;
  kind: "tests_pass" | "files_exist" | "output_contains" | "custom";
  value?: string;
}

export interface ContractForbidden {
  id: string;
  description: string;
  kind: "path" | "action" | "custom";
  value?: string;
}

export interface ExecutionContract {
  id: string;
  runId?: string;
  required: ContractRequirement[];
  forbidden: ContractForbidden[];
  humanSummary: string;
}

export interface PolicyRule {
  id: string;
  scope: PolicyScope;
  scopeId?: string;
  resource: "filesystem" | "terminal" | "network" | "git";
  action: string;
  decision: PolicyDecisionKind;
}

export interface PolicyDecision {
  id: string;
  runId: string;
  ruleId?: string;
  resource: string;
  action: string;
  target: string;
  decision: PolicyDecisionKind;
  reason: string;
  createdAt: string;
}

export interface ApprovalRequest {
  details?: import("./agent-reports.js").ApprovalToolDetails;
  id: string;
  runId: string;
  /** The thread the run belongs to, filled in when approvals are listed, so a view can open it. */
  sessionId?: string;
  agentId: string;
  agentName: string;
  action: string;
  target: string;
  reason: string;
  status: "pending" | "approved_once" | "approved_session" | "denied" | "cancelled";
  createdAt: string;
  resolvedAt?: string;
}

export interface RunEvent {
  id: string;
  runId: string;
  /** Live routing hint. Older persisted events are scoped by the requested run. */
  sessionId?: string;
  timestamp: string;
  type: string;
  message: string;
  data?: Record<string, unknown>;
}

export interface Artifact {
  id: string;
  workspaceId: string;
  projectId: string;
  sessionId: string;
  runId: string;
  agentId: string;
  kind: "file" | "patch" | "report" | "image" | "document" | "dataset" | "research" | "link" | "text";
  title: string;
  path?: string;
  mimeType?: string;
  content?: string;
  createdAt: string;
}

export interface WorkspaceRevision {
  cwd: string;
  head: string | null;
  tree: string;
  /** Repositories inside the folder with no commit yet. Git cannot record them, so `tree` leaves them out. */
  unsavedRepositories?: string[];
  /** New files too large for a turn's snapshot, from the repository root. `tree` leaves them out. */
  unsavedFiles?: string[];
  /** Links to other folders that Git would read as folders, from the repository root. `tree` leaves out what is behind them. */
  linkedFolders?: string[];
}

export type VerificationState = "passed" | "failed" | "unverified" | "stale";

export interface VerificationEvidence {
  runId: string;
  actionId: string;
  command: string;
  revision: WorkspaceRevision;
  after?: WorkspaceRevision;
  exitCode?: number;
  /** It ended well, and all its output says that no test ran. */
  noTests?: true;
  output: string;
  startedAt: string;
  completedAt: string;
}

export interface VerificationResult {
  id: string;
  runId: string;
  passed: boolean;
  status: VerificationState;
  summary: string;
  /** Persisted so a running check remains cancellable after navigating away. */
  inProgress?: boolean;
  evidence?: VerificationEvidence;
  checks: Array<{
    requirementId: string;
    description: string;
    passed: boolean;
    status: VerificationState;
    detail?: string;
    /**
     * Advisory checks are guidance to the agent, not testable postconditions —
     * a prose keyword match cannot decide whether a turn succeeded. They are
     * reported but never fail the run.
     */
    advisory?: boolean;
  }>;
  createdAt: string;
}

export interface TurnDiffOptions {
  /** Load only the bounded file list, without generating a patch. */
  summaryOnly?: boolean;
  /** A literal repository-relative filename, scoped to this saved turn. */
  relative?: string;
  /** Compare lines with all whitespace ignored (git diff -w). */
  ignoreWhitespace?: boolean;
  /** Every line of the file, not only those around a change. */
  whole?: boolean;
}

export interface GitDiffOptions {
  /** Compare lines with all whitespace ignored (git diff -w). */
  ignoreWhitespace?: boolean;
  /** Every line of the file, not only those around a change. */
  whole?: boolean;
  /** Branch: the ref to measure from, local or remote. Absent: the default branch. */
  base?: string;
  /** Commit: the full commit ID to show. */
  commit?: string;
}

export interface TurnDiffResult {
  patch: string;
  files: Array<{ path: string; added?: number; removed?: number; status?: "added" | "deleted" | "modified" }>;
  patchTruncated?: boolean;
  filesTruncated?: boolean;
  /** False when a pair of saved snapshots is unavailable; never a live diff. */
  available?: boolean;
  /** New files this turn's snapshot left out for their size, so nothing here says whether they changed. */
  unsavedFiles?: string[];
}

export interface Run {
  /** Summary reads omit the result body but preserve whether an answer exists. */
  hasResult?: boolean;
  id: string;
  sessionId: string;
  projectId: string;
  agentId: string;
  skillId?: string;
  contractId?: string;
  status: RunStatus;
  prompt: string;
  result?: string;
  error?: string;
  openclawRunId?: string;
  /** Hidden Git ref capturing the worktree when this turn finished. */
  checkpointRef?: string;
  /** Captured once; never resolve an old turn against a newly selected folder. */
  workingDirectory?: string;
  revision?: WorkspaceRevision;
  verification?: VerificationResult;
  /** Pictures the turn was asked to make, shown with its answer. */
  pictures?: import("./tool-pictures.js").ToolPicture[];
  /** What the project's checking agent made of this turn. */
  review?: import("./second-opinion.js").TurnReview;
  /** The mode the turn ran in, so a plan turn can be acted on later. */
  turnMode?: import("./plan-mode.js").TurnMode;
  /** The model chosen for the turn, empty for the agent's own. Turns from before it was recorded have none. */
  model?: string;
  createdAt: string;
  updatedAt: string;
  completedAt?: string;
}

export interface CreateProjectInput {
  name: string;
  description?: string;
  workingDirectory?: string;
  defaultAgentId?: string;
  defaultMode?: AgentMode;
}

export interface CloneRepositoryInput {
  url: string;
  parentDirectory: string;
  name?: string;
  /** Chosen by the window: names this clone in its progress, and to cancel it. */
  id?: string;
}

/** How far a clone has come through what it is doing now. */
export interface CloneProgress {
  step: "downloading" | "unpacking" | "writing";
  percent: number;
}

export interface CreateSessionInput {
  projectId: string;
  agentId?: string;
  title?: string;
  mode?: AgentMode;
  permissionProfile?: import("./harness.js").HarnessPermissionProfile;
  workingDirectory?: string;
  workspaceMode?: WorkspaceMode;
  turnMode?: import("./plan-mode.js").TurnMode;
  /** A thread that is never persisted. Always on the shared checkout, with no checkpoints. */
  temporary?: boolean;
  /** The worktree branch's name, before the branch prefix; e.g. issue-123-short-title. */
  branchName?: string;
  /** An agent profile's id. Its agent, mode, permission, workspace and model apply unless the input names its own. */
  profileId?: string;
  /** The conversation whose agent asked for this one, through the capsule command. It gets no more freedom than that one has. */
  startedFrom?: string;
}

/**
 * Set in the environment of every agent Capsule starts itself: its
 * conversation's id. An agent could unset it, so what follows from it is a
 * guard against accidents and not a boundary.
 */
export const AGENT_THREAD_ENV = "CAPSULE_THREAD";

export interface AgentMessage {
  sessionId: string;
  content: string;
  agentId?: string;
  skillId?: string;
  mode?: AgentMode;
  attachments?: MessageAttachment[];
  /**
   * The conversation's permission profile, carried per turn so the runtime can
   * (re)apply it to a session that was created before the profile changed.
   */
  permissionProfile?: HarnessPermissionProfile;
  /** Written somewhere other than this computer, such as a paired device or a channel: a command in it may tighten the conversation's permission, never loosen it. */
  outside?: true;
  /** Nobody wrote it: Capsule or a hook did, such as after a failed check. */
  automatic?: true;
  /** Automatic, but in the person's own words, as an automation is. */
  scheduled?: true;
  /** Set by the engine for the runtime: a plan turn on the demo runtime replies with a plan. */
  turnMode?: import("./plan-mode.js").TurnMode;
}

export interface SearchResults {
  projects: Project[];
  sessions: Session[];
  /** Always empty: no client reads it, and filling it loaded every run. Kept for older paired apps. */
  runs: Run[];
  messages: Array<{
    id: string;
    sessionId: string;
    projectId: string;
    sessionTitle: string;
    role: ChatMessage["role"];
    excerpt: string;
    /** The matching words as the message has them, for find to open on. */
    match?: string;
    archived?: boolean;
  }>;
}

export interface DiagnosticsSnapshot {
  performance?: import("./performance.js").TimingSnapshot;
  capsuleVersion: string;
  electronVersion?: string;
  macosVersion?: string;
  openclawVersion?: string;
  gatewayStatus: ConnectionState;
  databaseStatus: ConnectionState;
  /** The end of Capsule's own log, oldest first, from before this launch too. */
  log?: import("./log-entry.js").LogEntry[];
}

/** A source-control tool Capsule uses, and whether this computer has it. */
export interface ToolStatus {
  id: "git" | "gh";
  name: string;
  command: string;
  installed: boolean;
  /** Parsed from the tool's own --version output. */
  version?: string;
  /** For tools that carry an identity of their own. */
  account?: string;
  /** What to do about it, when there is something to do. */
  guidance?: string;
}

/** What Capsule keeps on this computer, in bytes. */
export interface StorageUse {
  database: number;
  /** Left behind by deleted conversations and given back by Free up space. */
  reclaimable: number;
  attachments: number;
}

/** How long a conversation must have been idle, in days, before its tool output may be cleared. */
export const CLEAR_OUTPUT_AFTER_DAYS = [30, 90, 365] as const;

export type Unsubscribe = () => void;

/** One shell running in Capsule's terminal panel. */
export interface TerminalHandle {
  id: string;
  pid: number;
  cwd: string;
}

export interface TerminalDataEvent {
  sequence?: number;
  id: string;
  data: string;
}

export interface TerminalExitEvent {
  error?: string;
  id: string;
  code: number;
}

/** One process in the resource monitor. */
export interface MonitoredProcess {
  pid: number;
  name: string;
  /** Percent of one core. Summing these across processes can exceed 100. */
  cpuPercent: number;
  memoryBytes: number;
  uptimeMs?: number;
  /** Electron's own process type, for the app's own processes. */
  type?: string;
  /** Set for agent processes: a pid alone is not an identity. */
  startTimeMs?: number;
}

export interface ResourceSample {
  sampledAt: number;
  /** Capsule's own processes, from Electron. */
  app: MonitoredProcess[];
  /** The agent CLIs and whatever they spawned, read from the OS. */
  agents: MonitoredProcess[];
}

/** Totals kept per sample so a long window stays small. */
export interface ResourceHistoryPoint {
  sampledAt: number;
  appCpuPercent: number;
  appMemoryBytes: number;
  agentCpuPercent: number;
  agentMemoryBytes: number;
  agentCount: number;
}

/** This computer's own connection to the relay. `error` says why there is none, in words for a person. */
export interface RelayStatus {
  state: "connecting" | "online" | "offline";
  error?: string;
}

/** What the Settings screen shows about devices reading this Capsule. */
export interface RemoteAccessStatus {
  reach: "off" | "loopback" | "network";
  /** Set when Capsule was started with remote access on; the setting cannot change it until Capsule quits. */
  heldByLaunch?: boolean;
  url?: string;
  /** The last browser link made, while it can still be used. */
  pairingUrl?: string;
  pairingExpiresAt?: number;
  /** The same link for the web app at cpcl.dev, when it is allowed and can reach this address. */
  hostedPairingUrl?: string;
  /** The HTTPS address set by the launch environment, which wins over the setting. */
  fixedPublicUrl?: string;
  controlAvailable?: boolean;
  /** Whether the encrypted phone listener is running, so a phone code can be made. */
  phoneAvailable?: boolean;
  /** Absent while no relay is used. */
  relay?: RelayStatus;
  devices: Array<{
    id: string;
    label: string;
    /** "phone" for a device paired with a phone code. */
    transport?: "browser" | "phone";
    /** Its connection is open right now. */
    connected?: boolean;
    /** Paired from the web app at cpcl.dev. */
    hosted?: boolean;
    scopes: string[];
    createdAt: number;
    lastSeenAt: number;
    expiresAt: number;
  }>;
  error?: string;
}
