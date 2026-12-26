import { modalOpen } from "./modal-focus";
import { applyAppearance } from "./appearance";
import { CYCLE_FAVORITE_MODEL_EVENT, useFavoriteModels, useTurnMode } from "./turn-mode";
import { ACT_ON_PLAN_PROMPT, agentEnabled, type TurnMode } from "@capsule/shared";
import { RequestScope } from "./request-scope";
import { blankConversation, resolveWorkspaceSelection, selectionAfterLeaving, selectionFor } from "./workspace-selection";
import { requestsFor } from "./thread-waiting";
import { discardWording } from "./discard";
import { SingleFlight } from "./single-flight";
import { projectForFolder } from "./paths";
import { movePinned, oldestWaitingSession } from "./sidebar";
import { DEFAULT_SIDEBAR_WIDTH, clampSidebarWidth } from "./panel-resize";
import { HarnessStatusCache, harnessStatusIdentity } from "./harness-status-cache";
import { batchRunFrames, mergeMessagePage, mergeRunEvents, mergeRuns } from "./run-updates";
import { boundTranscript, retainRunReceipts } from "./transcript-window";
import { boundRunEvents, compactRunEvent, runEventBytes, LIVE_EVENT_LIMIT, LIVE_EVENT_BYTES, summarizeRun } from "@capsule/shared";
import { useScopedState } from "./scoped-state";
import { SteeringDrafts } from "./steering-drafts";
import { DraftRecovery, type DraftSaved } from "./draft-recovery";
import { changeDraft, replaceTyped, returnText, withFiles, type DraftPlaces } from "./draft-delivery";
import { fileMentionTarget, parentFolder } from "./file-context";
import { activityFromEvents, type RunActivity } from "./activity";
import { useCommandList, type CommandListState } from "./commands";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type Context,
  type ReactNode,
} from "react";
import { flushSync } from "react-dom";
import { canSteerTurn, harnessDisplayName } from "./harness";
import {
  addFolderToProject,
  folderBasename,
  projectActionOverrides,
  makePrimaryFolder as promoteProjectFolder,
  removeFolderFromProject,
  type Agent,
  type AgentMode,
  type ApprovalRequest,
  type Artifact,
  type CapsuleSettings,
  type CloneRepositoryInput,
  type ChatMessage,
  type FileEntry,
  type GitStatus,
  type GitCommitScope,
  type NewPullRequestInput,
  type GitPullMode,
  type GitPullRequestStackAction,
  type HarnessDoctorReport,
  type HarnessLiveStatus,
  type HarnessPermissionProfile,
  type HarnessStatus,
  type MessageAttachment,
  type ResolvedContext,
  EMPTY_FOLLOW_UPS,
  type FollowUpOp,
  type FollowUps,
  type ScheduledResume,
  type Project,
  type ProjectAction,
  type Run,
  type RunEvent,
  type RuntimeStatus,
  type Session,
  type Skill,
  type SkillCatalogPage,
  type SubsystemStatus,
  type WorkspaceMode,
  type SessionDeletion,
  type WorktreeRemoval,
  removalNeedsAsking,
  worktreeRemovalSentences,
  type HunkApply,
  type StartPullRequestInput,
  directAttachmentProblem,
  harnessCapabilities,
} from "@capsule/shared";

import { jumpCommandIndex, parseKeymapAction, type ConfigDiagnostics, type ConfigSnapshot, type EffectiveBinding, type KeyChord, type SetConfigValueInput } from "@capsule/shared";
import type { SettingsSectionId } from "../features/settings/settings-search";
import { TOGGLE_DICTATION_EVENT } from "./dictation";
import { fromProjectFile, projectSettingsFor } from "./config-view";
import { effectiveKeymap, INSERT_COMMAND_EVENT, KEY_COMMAND_EVENT } from "./keybindings";
import { useKeymap } from "./use-keymap";
import { clearedBackdrop } from "../features/customization/customization-commands";
import { adjacentSession, sidebarOrder } from "./session-cycle";
import { restoredPinOrder } from "./sidebar";
import { isNarrow } from "./narrow";
import { setDisplayPrefs } from "./display-prefs";
import { openComposerControl, type ComposerControl } from "./composer-controls";
import { OPEN_IN_EVENT, SHOW_SHORTCUTS_EVENT } from "./shortcuts-event";
import { formatUserError } from "./errors";
import { loadQueue, saveQueue, type QueuedPrompt } from "./prompt-queue";
import { EMPTY_NAVIGATION, canGoBack as navigationCanGoBack, canGoForward as navigationCanGoForward, goBack as navigationBack, goForward as navigationForward, pruneNavigation, recordNavigation, type NavigationHistory } from "./navigation-history";
import { contextUsageFromEvents, type ContextUsage } from "./context-window";
import { harnessPreflightReason } from "./harness-preflight";
import { useToasts } from "./toasts";
import { requestBrowserCommand } from "./browser-commands";
import { requestTerminalCommand, stepTerminalTab } from "./terminal-requests";
import { rememberLastAction } from "./project-actions";
import { BROWSER_FIND_EVENT, FILES_FIND_EVENT } from "./browser-find";
import { findInPane } from "./pane-find";
import { requestLabel, withSlowNotice } from "./slow-requests";
import { MAX_ATTACHMENTS, MAX_PROMPT_STASH_ENTRIES,
  promptDraftKey,
  queuedEditKey,
  unsentKey,
  takeInterruptedEdits,
  readPromptStash,
  recoverFailedPrompt,
  stashPrompt,
  writePromptStash,
  type PromptStashEntry,
  type DraftOwner,
  type PromptDraft,
} from "./prompt-stash";

export type View =
  | "channels"
  | "chat"
  | "project"
  | "skills"
  | "usage"
  | "settings"
  | "board";
export type InspectorTab =
  | "launcher"
  | "files"
  | "preview"
  | "changes"
  | "diff"
  | "run"
  | "agents"
  | "side"
  | "browser"
  | "simulator"
  | "compare"
  | "team";

const SIDEBAR_WIDTH_KEY = "capsule.sidebarWidth";
const SIDEBAR_COLLAPSED_KEY = "capsule.sidebarCollapsed";
const INSPECTOR_OPEN_KEY = "capsule.inspectorOpen";
const TERMINAL_OPEN_KEY = "capsule.terminalOpen";
const LAST_PROJECT_ID_KEY = "capsule.lastProjectId";
const LAST_SESSION_ID_KEY = "capsule.lastSessionId";

function storedFlag(key: string, fallback = false): boolean {
  try {
    const value = localStorage.getItem(key);
    if (value == null) return fallback;
    return value === "1";
  } catch {
    return fallback;
  }
}

function storedNumber(key: string, fallback: number): number {
  try {
    const value = Number(localStorage.getItem(key));
    return Number.isFinite(value) && value > 0 ? value : fallback;
  } catch {
    return fallback;
  }
}

export interface PendingResume {
  sessionId: string;
  /** The run that stopped on the limit, so the same stop is not scheduled twice. */
  runId: string;
  prompt: string;
  /** The stopped turn's files, so the resumed prompt is the same turn again. */
  attachments?: MessageAttachment[];
  at: number;
}

export interface ConfirmState {
  title: string;
  detail: string;
  /** What it covers, one row each: a name, a short value beside it and a command below. */
  items?: ReadonlyArray<{ name: string; value: string; command?: string }>;
  danger?: boolean;
  confirmLabel?: string;
  onConfirm: () => void;
  /** A second way to say yes, for a choice such as "and restore files". */
  secondary?: { label: string; onConfirm: () => void };
}

/** How a new conversation starts, beyond its project and first prompt. */
export interface CreateTaskOptions {
  /** Held in memory only, on the shared checkout, until kept. */
  temporary?: boolean;
  title?: string;
  workspaceMode?: WorkspaceMode;
  /** The worktree branch's name before the branch prefix. */
  branchName?: string;
}

export interface WorkspaceValue {
  api: typeof window.capsule;
  view: View;
  setView: (view: View) => void;
  /** Which settings section is open. Lives here because the sidebar renders
      the settings nav while the panel renders the section's body. */
  settingsTab: SettingsSectionId;
  setSettingsTab: (tab: SettingsSectionId) => void;
  /** Settings, Agents: where installed agents, their sign-in and their defaults are. */
  openAgents: () => void;
  /** Reset one settings section to its defaults. */
  resetSettingsSection: (section: string) => Promise<void>;
  status?: RuntimeStatus;
  subsystems?: SubsystemStatus;
  projects: Project[];
  sessions: Session[];
  agents: Agent[];
  skills: Skill[];
  messages: ChatMessage[];
  historyLoad: { state: "loading" | "loaded" } | { state: "error"; detail: string };
  hasOlderMessages: boolean;
  loadingOlder: boolean;
  loadOlderMessages: () => Promise<void>;
  hasNewerMessages: boolean;
  returnToLatest: () => Promise<void>;
  /** Replace the open thread's messages and runs after turns were removed or put back. Merging would keep removed ones on screen. */
  reloadThread: (id: string) => Promise<void>;
  runs: Run[];
  events: RunEvent[];
  artifacts: Artifact[];
  approvals: ApprovalRequest[];
  /** Agents that are turned on. */
  harnesses: HarnessStatus[];
  /** Every agent, including ones turned off, for the Agents view. */
  allHarnesses: HarnessStatus[];
  harnessSessions: Session[];
  doctors: Partial<Record<string, HarnessDoctorReport>>;
  harnessStatuses: Partial<Record<string, HarnessLiveStatus>>;
  loadHarnessStatus: (sessionId: string) => Promise<void>;
  projectId?: string;
  sessionId?: string;
  agentId: string;
  mode: AgentMode;
  draft: string;
  attachments: MessageAttachment[];
  preparingAttachments: number;
  promptStashes: PromptStashEntry[];
  busy: boolean;
  sendBlockReason?: string;
  palette: boolean;
  paletteQuery: string;
  newProjectName: string;
  notice?: string;
  setNotice: (value: string | undefined) => void;
  steerDraft: string;
  project?: Project;
  session?: Session;
  activeRun?: Run;
  /** The first request waiting on the user; pendingApprovals holds all of them. */
  pendingApproval?: ApprovalRequest;
  /** Every approval or question waiting on the user in this workspace's runs. */
  pendingApprovals: ApprovalRequest[];
  connected: boolean;
  steps: RunActivity[];
  /** How full the harness's context window is, when it has said. */
  contextUsage?: ContextUsage;
  setProjectId: (id: string, nextSessionId?: string) => void;
  setSessionId: (id?: string) => void;
  setAgentId: (id: string) => void;
  setMode: (mode: AgentMode) => void;
  setDraft: (value: string | ((current: string) => string)) => void;
  pickAttachments: () => Promise<void>;
  attachClipboardImage: () => Promise<boolean>;
  /** Attach a PNG the app made, such as a simulator screenshot, to the message being written. */
  attachImage: (png: Uint8Array | Promise<Uint8Array>) => Promise<boolean>;
  attachPastedText: (text: string) => Promise<boolean>;
  /** Text an action took from the composer and could not use. It goes back to that conversation, or to Stash. */
  giveBackText: (value: PromptDraft) => void;
  /** Puts a removed prompt back in its conversation's composer. True when what was being written went to Stash. */
  takeBackPrompt: (value: PromptDraft) => boolean;
  /** Replaces `typed` at `at` in the draft it was read from, if it is still there. Returns the new draft. */
  replaceDraftText: (at: number, typed: string, text: string) => string | undefined;
  attachFiles: (paths: string[]) => Promise<boolean>;
  /** Save composer context (a conversation, a diff, a page, a selection) and attach it with its chip. */
  attachContext: (resolved: ResolvedContext) => Promise<boolean>;
  /** Send a prompt the app wrote, such as `/init`, without touching the draft. */
  sendPrompt: (text: string) => Promise<boolean>;
  removeAttachment: (path: string) => void;
  stashCurrentPrompt: () => void;
  /** Empties the composer for text about to take its place, keeping what was there in Stash. True when there was something to keep. */
  setAsideDraft: () => boolean;
  /** The first message is with the agent, which is still starting: a follow-up can queue behind it. */
  turnStarting: boolean;
  restorePromptStash: (id: string) => void;
  deletePromptStash: (id: string) => void;
  setPalette: (open: boolean) => void;
  setPaletteQuery: (value: string) => void;
  setNewProjectName: (value: string) => void;
  setSteerDraft: (value: string) => void;
  steeringPending: boolean;
  refresh: () => Promise<void>;
  loadSession: (id: string) => Promise<void>;
  eventLoad?: { runId: string; state: "loading" | "loaded" | "error"; detail?: string };
  /** Start a conversation, in the given project or the selected one. */
  /** Opens a new conversation, in another project when one is named, optionally with a prompt waiting in its composer. */
  /** Resolves false when nothing was started; either way the person is told why. */
  createTask: (projectId?: string, initialPrompt?: string, options?: CreateTaskOptions) => Promise<boolean>;
  /** Start a new conversation from an agent profile, in the open project or the one named. */
  startWithProfile: (profileId: string, projectId?: string) => Promise<void>;
  /** Visited conversations, like a browser's history. */
  canGoBack: boolean;
  canGoForward: boolean;
  goBack: () => void;
  goForward: () => void;
  send: () => Promise<boolean>;
  /** Pick the conversation's goal up again, leaving whatever is in the message field. */
  resumeGoal: () => Promise<boolean>;
  /** Send the draft into the running turn as a steer, or queue it, whatever Settings says follow-ups do. */
  sendFollowUp: (how: "steer" | "queue") => Promise<boolean>;
  runAgentCommand: (name: string, input?: string) => Promise<boolean>;
  /** Capsule commands for the selected project, for the `/` menu, the palette and Settings. */
  commands: CommandListState;
  createProject: () => Promise<void>;
  git?: GitStatus;
  /** Why the last background status read failed. Shown in Conversation details, never in the thread. */
  gitError?: string;
  files: FileEntry[];
  confirm?: ConfirmState;
  setConfirm: (value?: ConfirmState) => void;
  /** Choose the folder a project works in, replacing the one it has. */
  pickProjectDirectory: (id?: string) => Promise<void>;
  /** Choose a folder and open its project, adding one when no project has it. The open project keeps its folder. */
  openFolder: () => Promise<void>;
  pickFilesToMention: () => Promise<void>;
  createProjectFromFolder: () => Promise<void>;
  /** Opens the new project, unless `watched` says the person has gone on to something else. */
  cloneRepository: (input: CloneRepositoryInput, watched?: () => boolean) => Promise<Project>;
  addProjectFolder: (projectId?: string) => Promise<void>;
  removeProjectFolder: (path: string, projectId?: string) => Promise<void>;
  makePrimaryFolder: (path: string, projectId?: string) => Promise<void>;
  renameProject: (id: string, name: string) => Promise<boolean>;
  deleteProject: (id: string) => void;
  /** Resolves false when the title was empty or could not be saved; either way the person is told. */
  renameSession: (id: string, title: string) => Promise<boolean>;
  deleteSession: (id: string) => void;
  /** Drops the unsent text of deleted conversations. An archived one keeps its own. */
  forgetDrafts: (of: DraftOwner) => void;
  archiveSession: (id: string) => Promise<void>;
  /** Whether it came back. A failure has already been said. */
  restoreSession: (id: string) => Promise<boolean>;
  openTerminal: () => Promise<void>;
  initializeGit: () => Promise<void>;
  saveProjectActions: (actions: ProjectAction[]) => Promise<{ saved: true } | { saved: false; error: string }>;
  /** Runs a project action in the terminal dock and remembers it as this project's one-click action. */
  runProjectAction: (action: ProjectAction) => void;
  workspaceMode: WorkspaceMode;
  setWorkspaceMode: (mode: WorkspaceMode) => Promise<void>;
  /** Move a not-yet-started worktree thread to another base branch. */
  setWorktreeBase: (ref: string) => Promise<void>;
  /** Check a pull request out and open a thread on it with a draft that names it. Throws on failure. */
  startPullRequestThread: (input: Omit<StartPullRequestInput, "projectId">) => Promise<{ detail: string }>;
  browserUrl: string;
  setBrowserUrl: (url: string) => void;
  projectRuns: Run[];
  openPath: (target: string) => Promise<void>;
  mentionFile: (relative: string) => void;
  spawnHarness: (
    harnessId: string,
    prompt?: string,
    options?: { mode?: "persistent" | "oneshot"; },
  ) => Promise<void>;
  draftHarnessConfig: { model?: string; options: Record<string, string> };
  setDraftHarnessConfig: (config: { model?: string; options: Record<string, string> }) => void;
  /** Ask, Auto or Full for the conversation this draft will start; undefined uses the Settings default. */
  draftApproval?: HarnessPermissionProfile;
  setDraftApproval: (profile: HarnessPermissionProfile | undefined) => void;
  dedicateHarness: (harnessId: string) => Promise<void>;
  undedicateHarness: () => Promise<void>;
  doctorHarness: (harnessId: string) => Promise<void>;
  cancelHarness: (id?: string) => Promise<void>;
  steerHarness: () => Promise<void>;
  closeHarness: (id?: string) => Promise<void>;
  refreshHarnessStatus: (id?: string) => Promise<void>;
  setHarnessOption: (
    key: "model" | "permissions" | "cwd" | "mode" | "timeout",
    value: string,
    sessionId?: string,
  ) => Promise<void>;
  ready: boolean;
  startupError?: string;
  sidebarCollapsed: boolean;
  inspectorOpen: boolean;
  terminalOpen: boolean;
  setTerminalOpen: (value: boolean) => void;
  sidebarWidth: number;
  setSidebarCollapsed: (value: boolean) => void;
  setInspectorOpen: (value: boolean) => void;
  setSidebarWidth: (value: number) => void;
  toggleSidebar: () => void;
  toggleInspector: () => void;
  stopRun: () => Promise<void>;
  /** End the agent of a turn that ignores Stop; the next message starts it again. */
  forceStopRun: (runId: string) => Promise<void>;
  stoppingRunIds: string[];
  skillId?: string;
  setSkillId: (id?: string) => void;
  filePicker: boolean;
  setFilePicker: (open: boolean) => void;
  pinSession: (id: string, pinned: boolean) => Promise<void>;
  /** Drop one pinned conversation onto another in the same project. */
  movePinnedSession: (projectId: string, sourceId: string, targetId: string) => Promise<void>;
  setPermissionProfile: (profile: string) => Promise<void>;
  sendAndContinue: () => Promise<void>;
  checkoutBranch: (branch: string) => Promise<void>;
  inspectorTab: InspectorTab;
  setInspectorTab: (tab: InspectorTab) => void;
  openInspector: (tab?: InspectorTab) => void;
  /** Opens a file from the transcript in the inspector's preview. */
  openFile: (path: string, root?: string) => void;
  /** The file the inspector has been asked to show, if any. */
  requestedFile?: { path: string; root?: string; projectId?: string; sessionId?: string };
  clearRequestedFile: () => void;
  contentSearch: boolean;
  /** Follow-ups waiting for the running turn to finish, in send order. */
  queue: QueuedPrompt[];
  /** Why the first follow-up could not be sent yet; it stays first and is retried. */
  followUpsBlocked?: string;
  removeQueued: (id: string) => void;
  moveQueued: (id: string, direction: "up" | "down") => void;
  /** Why the queue waits for the person after a turn that was stopped or did not finish. */
  followUpsHeld?: string;
  /** Let a held queue go; with an id, that follow-up goes first. */
  releaseQueued: (id?: string) => void;
  /** Open a queued follow-up in the composer to rewrite it where it stands in line. */
  editQueued: (id: string) => void;
  /** The queued follow-up open in the composer, if any. */
  queuedEdit?: { id: string };
  cancelQueuedEdit: () => void;
  /** Save the composer over the queued follow-up being edited. */
  saveQueuedEdit: () => Promise<boolean>;
  /** Send a queued follow-up now as a steer, where the route supports it. */
  steerQueued: (id: string) => Promise<void>;
  /** A prompt waiting for a usage limit to lift, then sent through the queue. */
  pendingResume?: PendingResume;
  scheduleResume: (runId: string, prompt: string, at: number) => void;
  cancelResume: () => void;
  /** Send a stopped turn's prompt again now. */
  /** Re-send a stopped turn's prompt; with its run, its attachments go too. */
  retryPrompt: (prompt: string, runId?: string) => void;
  /** The find bar over the current conversation. */
  threadFind: boolean;
  setThreadFind: (open: boolean | ((current: boolean) => boolean)) => void;
  /** What find starts with when a search hit opened it. */
  threadFindQuery: string;
  /** Opens a thread with find seeded, as a message search hit does. */
  findInThread: (projectId: string, sessionId: string, query: string, messageId?: string) => void;
  /** The message a search hit named, for find to open on. */
  threadFindMessage?: string;
  /** The jump list of this conversation's prompts. */
  promptJump: boolean;
  setPromptJump: (open: boolean | ((current: boolean) => boolean)) => void;
  /** Scrolls the open conversation to one of its loaded messages. */
  showMessage: (messageId: string) => void;
  shownMessage?: { id: string; nonce: number };
  setContentSearch: (open: boolean) => void;
  /** Commits the index as staged by default, or the named paths. */
  gitCommit: (message: string, scope?: GitCommitScope) => Promise<boolean>;
  gitStage: (relative: string) => Promise<void>;
  gitUnstage: (relative: string) => Promise<void>;
  gitDiscard: (relative: string) => void;
  /** Keep, Reject or Unstage a hunk. Throws git's reason when it no longer applies. */
  gitApplyHunk: (apply: HunkApply) => Promise<void>;
  gitCreateBranch: (branch: string) => Promise<boolean>;
  /** Pushing to the default branch needs `toDefaultBranch`, given only after the user confirms it. */
  gitPush: (options?: { toDefaultBranch?: boolean; }) => Promise<boolean>;
  gitPull: (mode?: GitPullMode) => Promise<boolean>;
  /** Stops the commit, push or pull running in this folder. False when it is too late. */
  gitCancel: () => Promise<boolean>;
  /** Continues or aborts what Git left part-way. */
  gitOperation: (action: "continue" | "abort") => Promise<boolean>;
  /** A throttled background fetch; quiet whatever happens. */
  gitFetch: () => Promise<void>;
  /** Read the status and every open diff again. */
  reloadGit: () => Promise<void>;
  /** Moves on whenever files may have changed on disk: a turn ended, a restore, or a refresh. */
  fileRevision: number;
  /** Why the last git action failed, with `prefix` ahead of it. Read it right after one returns false. */
  gitFailure: (prefix?: string) => string | undefined;
  gitCreatePullRequest: (input?: NewPullRequestInput) => Promise<boolean>;
  /** The new pull request form, while it is open. */
  pullRequestForm?: { title?: string };
  setPullRequestForm: (value?: { title?: string }) => void;
  gitMergePullRequest: (shown?: Pick<NonNullable<GitStatus["pullRequest"]>, "url" | "headCommit">) => Promise<void>;
  gitMergePullRequestStack: (action: GitPullRequestStackAction) => Promise<boolean>;
  gitRebasePullRequestStack: (action: GitPullRequestStackAction) => Promise<boolean>;
  installSkill: (skill: Skill) => Promise<Skill>;
  uninstallSkill: (skillId: string) => Promise<void>;
  searchSkillCatalog: (query: string, refresh?: boolean) => Promise<SkillCatalogPage>;
  fetchSkillDetail: (id: string) => Promise<string | undefined>;
  aboutOpen: boolean;
  setAboutOpen: (open: boolean) => void;
  settings?: CapsuleSettings;
  updateSettings: (patch: Partial<CapsuleSettings>) => Promise<CapsuleSettings>;
  /** Plan or Act for the next turn of the selected thread, or of the thread a first message creates. */
  turnMode: TurnMode;
  setTurnMode: (mode: TurnMode) => Promise<boolean>;
  /** Switch to Act, apply the Act model, and ask the agent to implement the plan it just wrote. */
  actOnPlan: () => Promise<void>;
  /** Stay in Plan and return to the composer for another planning turn. */
  keepPlanning: () => Promise<void>;
  favoriteModels: string[];
  toggleFavoriteModel: (agentId: string, modelId: string) => Promise<CapsuleSettings>;
  /** The settings files' effective values and where each came from, for the selected project. */
  config?: ConfigSnapshot;
  /** What the customization doctor shows for the selected project: files, problems, trust and runs. */
  configDiagnostics?: ConfigDiagnostics;
  /** Settings for work in the selected project, its files over yours. New conversations start from these. */
  projectSettings?: CapsuleSettings;
  /** Write or remove one key in one settings file, then show the result. */
  setConfigValue: (input: SetConfigValueInput) => Promise<ConfigSnapshot>;
  /** The default shortcuts with keybindings.json laid over them. */
  keyBindings: EffectiveBinding[];
  /** The first chord of a sequence, while Capsule waits up to 1.5 s for the second. */
  keyChordPending?: KeyChord;
}

const workspaceContextSlot = globalThis as typeof globalThis & {
  __capsuleWorkspaceContext?: Context<WorkspaceValue | null>;
};
const WorkspaceContext =
  workspaceContextSlot.__capsuleWorkspaceContext ?? createContext<WorkspaceValue | null>(null);
workspaceContextSlot.__capsuleWorkspaceContext = WorkspaceContext;

export function useWorkspace(): WorkspaceValue {
  const value = useContext(WorkspaceContext);
  if (!value) throw new Error("useWorkspace must be used inside WorkspaceProvider");
  return value;
}

/** The agent host's answer when a cancel went unacknowledged. */
const UNCONFIRMED_STOP = /has not confirmed cancellation/i;

/** The panels live beside the conversation, so on Settings or the board an open one is not on screen: its key shows it rather than closing it unseen. */
const panelShowing = (view: View, open: boolean) => view === "chat" && open;

/** How long a retry that went through still counts as the same press. */
const RETRY_SETTLE_MS = 1_500;

/** Files one message can carry. */
/** At most one write-out this often while someone types. */
const STORAGE_FLUSH_MS = 2_000;
const tooManyAttachments = (over: number) => `A message can carry up to ${MAX_ATTACHMENTS} files. Remove ${over} to add these.`;

/** Messages fetched per page; older pages load on demand. */
const MESSAGE_PAGE_SIZE = 60;

export function WorkspaceProvider({ children }: { children: ReactNode; }) {
  /* Set below, once toasts exist; the bridge is wrapped once and stays stable. */
  const slowNotice = useRef<(name: string, waiting: boolean) => void>(() => undefined);
  const api = useMemo(() => withSlowNotice(window.capsule, (name, waiting) => slowNotice.current(name, waiting)), []);
  const stoppingRuns = useRef(new Set<string>());
  const [stoppingRunIds, setStoppingRunIds] = useState<string[]>([]);
  const [view, setView] = useState<View>("chat");
  const [settingsTab, setSettingsTab] = useState<SettingsSectionId>("general");
  const openAgents = useCallback(() => { setSettingsTab("agents"); setView("settings"); }, []);
  const [status, setStatus] = useState<RuntimeStatus>();
  const [subsystems, setSubsystems] = useState<SubsystemStatus>();
  const [projects, setProjects] = useState<Project[]>([]);
  const [sessions, setSessions] = useState<Session[]>([]);
  const cycleSession = useRef<(step: 1 | -1) => void>(() => undefined);
  const [agents, setAgents] = useState<Agent[]>([]);
  const [skills, setSkills] = useState<Skill[]>([]);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [approvals, setApprovals] = useState<ApprovalRequest[]>([]);
  const [projectId, setProjectId] = useState<string | undefined>(() => {
    try {
      return localStorage.getItem(LAST_PROJECT_ID_KEY) || undefined;
    } catch {
      return undefined;
    }
  });
  const [sessionId, setSessionId] = useState<string | undefined>(() => {
    try {
      return localStorage.getItem(LAST_SESSION_ID_KEY) || undefined;
    } catch {
      return undefined;
    }
  });
  /*
   * Back and Forward over visited places: a conversation and the view it was
   * shown in, so Back from Settings or the board returns to the thread under
   * it. Changes are recorded by effect, so every way of moving counts; a move
   * made by Back or Forward itself is marked so it is not recorded again.
   */
  const [navigation, setNavigation] = useState<NavigationHistory>(EMPTY_NAVIGATION);
  const navigating = useRef(false);
  useEffect(() => {
    if (navigating.current) { navigating.current = false; return; }
    setNavigation((current) => recordNavigation(current, { projectId, sessionId, view }));
  }, [projectId, sessionId, view]);
  const travel = (direction: "back" | "forward") => {
    const move = direction === "back" ? navigationBack(navigation) : navigationForward(navigation);
    if (!move) return;
    navigating.current = true;
    setNavigation(move.history);
    if (move.entry.projectId) setProjectId(move.entry.projectId);
    setSessionId(move.entry.sessionId);
    setView(move.entry.view ?? "chat");
  };
  const goBack = () => travel("back");
  const goForward = () => travel("forward");
  /* The mouse's side buttons and a trackpad swipe arrive outside React; they read the latest history. */
  const travelLatest = useRef(travel);
  travelLatest.current = travel;
  useEffect(() => {
    const onMouse = (event: MouseEvent) => {
      if (event.button !== 3 && event.button !== 4) return;
      event.preventDefault();
      if (event.type === "mouseup") travelLatest.current(event.button === 3 ? "back" : "forward");
    };
    const onState = (payload: unknown) => {
      const command = (payload as { command?: string } | undefined)?.command;
      if (command === "history-back" || command === "history-forward") travelLatest.current(command === "history-back" ? "back" : "forward");
    };
    window.addEventListener("mousedown", onMouse);
    window.addEventListener("mouseup", onMouse);
    const off = api.on("state", onState);
    return () => {
      window.removeEventListener("mousedown", onMouse);
      window.removeEventListener("mouseup", onMouse);
      off();
    };
  }, [api]);
  const [ready, setReady] = useState(false);
  const [startupError, setStartupError] = useState<string>();
  const refreshError = useRef<{ scope: object; detail: string } | undefined>(undefined);
  const requests = useRef(new RequestScope()).current;
  const scope = requests.select(JSON.stringify([projectId, sessionId,
    projects.find((p) => p.id === projectId)?.workingDirectory,
    sessions.find((s) => s.id === sessionId && s.projectId === projectId)?.workingDirectory]));
  // Drafts belong to the thread, not its mutable folder configuration.
  const draftScopes = useRef(new RequestScope()).current;
  const draftScope = draftScopes.select(JSON.stringify([projectId, sessionId]));
  const [transcript, setTranscript] = useScopedState(scope, { messages: [] as ChatMessage[], olderEvicted: false, hasNewer: false });
  const messages = transcript.messages;
  const [historyLoad, setHistoryLoad] = useScopedState<WorkspaceValue["historyLoad"]>(scope, { state: "loading" });
  const historyWindow = useMemo(() => ({ edge: "newest" as "newest" | "oldest", detached: false }), [scope]);
  historyWindow.detached = transcript.hasNewer;
  const setMessages = useCallback((update: ChatMessage[] | ((messages: ChatMessage[]) => ChatMessage[])) => {
    const edge = historyWindow.edge;
    setTranscript((current) => {
      const next = typeof update === "function" ? update(current.messages) : update;
      const bounded = boundTranscript(next, edge);
      return {
        messages: bounded.messages,
        olderEvicted: current.olderEvicted || (bounded.trimmed && edge === "newest"),
        hasNewer: current.hasNewer || (bounded.trimmed && edge === "oldest"),
      };
    });
  }, [scope, historyWindow]);
  const [hasOlderMessages, setHasOlderMessages] = useScopedState(scope, false);
  const [loadingOlder, setLoadingOlder] = useScopedState(scope, false);
  const [runs, setRuns] = useScopedState<Run[]>(scope, []);
  const [events, setEvents] = useScopedState<RunEvent[]>(scope, []);
  const [eventLoad, setEventLoad] = useScopedState<WorkspaceValue["eventLoad"]>(scope, undefined);
  const [artifacts, setArtifacts] = useScopedState<Artifact[]>(scope, []);
  const [agentId, setAgentId] = useState<string>("general");
  const [mode, setMode] = useState<AgentMode>("code");
  const [draft, setDraftValue] = useScopedState(draftScope, "");
  const [draftHarnessConfigs, setDraftHarnessConfigs] = useScopedState<Record<string, { model?: string; options: Record<string, string> }>>(draftScope, {});
  const draftHarnessConfig = draftHarnessConfigs[agentId] ?? { options: {} };
  const setDraftHarnessConfig = (config: { model?: string; options: Record<string, string> }) => setDraftHarnessConfigs((current) => ({ ...current, [agentId]: config }));
  const [draftApproval, setDraftApproval] = useScopedState<HarnessPermissionProfile | undefined>(draftScope, undefined);
  /* A queued follow-up open in the composer, and the draft it set aside until the edit ends. */
  const [queuedEdit, setQueuedEdit] = useScopedState<{ id: string; original: PromptDraft; saved: PromptDraft } | undefined>(draftScope, undefined);
  const [attachments, setAttachmentValues] = useScopedState<MessageAttachment[]>(draftScope, []);
  const attachmentState = useRef({ scope: draftScope, value: attachments });
  attachmentState.current = { scope: draftScope, value: attachments };
  /* By conversation, so one left and opened again still waits for its files. */
  const attachmentReservations = useRef(new Map<string, number>()).current;
  const [reservations, setReservations] = useState<Record<string, number>>({});
  const preparingAttachments = reservations[promptDraftKey(projectId, sessionId)] ?? 0;
  const reserveAttachments = (key: string, change: number) => {
    const count = Math.max(0, (attachmentReservations.get(key) ?? 0) + change);
    if (count) attachmentReservations.set(key, count); else attachmentReservations.delete(key);
    setReservations(Object.fromEntries(attachmentReservations));
  };
  const draftRevision = useRef(0);
  const setDraft = useCallback((value: Parameters<typeof setDraftValue>[0]) => {
    draftRevision.current++;
    setDraftValue(value);
  }, [setDraftValue]);
  const setAttachments = useCallback((value: Parameters<typeof setAttachmentValues>[0]) => {
    if (attachmentState.current.scope !== draftScope) return;
    const next = typeof value === "function" ? value(attachmentState.current.value) : value;
    attachmentState.current = { scope: draftScope, value: next };
    draftRevision.current++;
    setAttachmentValues(next);
  }, [setAttachmentValues, draftScope]);
  const [promptStashes, setPromptStashes] = useState<PromptStashEntry[]>(() => {
    try {
      return readPromptStash(localStorage);
    } catch {
      return [];
    }
  });
  const [busy, setBusy] = useScopedState(scope, false);
  /* The conversation whose message the engine has been given and not yet reported as a turn. */
  const [delivering, setDelivering] = useState<string>();
  const turnStarting = delivering !== undefined && delivering === sessionId;
  const submissions = useRef(new Set<string>());
  const [palette, setPalette] = useState(false);
  const [paletteQuery, setPaletteQuery] = useState("");
  const [newProjectName, setNewProjectName] = useState("");
  const [harnesses, setHarnesses] = useState<HarnessStatus[]>([]);
  const [harnessSessions, setHarnessSessions] = useState<Session[]>([]);
  const [doctors, setDoctors] = useState<Partial<Record<string, HarnessDoctorReport>>>({});
  const statusCache = useRef(new HarnessStatusCache()).current;
  const [statusVersion, renderStatus] = useState(0);
  const statusContext = useRef({ sessions, projects });
  statusContext.current = { sessions, projects };
  const harnessStatuses = useMemo(() => {
    const values: Partial<Record<string, HarnessLiveStatus>> = {};
    for (const thread of sessions) {
      values[thread.id] = statusCache.get(thread, projects.find((project) => project.id === thread.projectId));
    }
    return values;
  }, [sessions, projects, statusCache, statusVersion]);
  const [notice, setNotice] = useScopedState<string | undefined>(scope, undefined);
  const toasts = useToasts();
  const { show: showToast } = toasts;
  /*
   * Slow requests share one notice, so several at once (git status and the
   * turn diff together, say) read as one line instead of a stack over the panel.
   */
  const slowWaiting = useRef(new Map<string, number>());
  slowNotice.current = (name, waiting) => {
    const label = requestLabel(name);
    const count = (slowWaiting.current.get(label) ?? 0) + (waiting ? 1 : -1);
    if (count > 0) slowWaiting.current.set(label, count); else slowWaiting.current.delete(label);
    const labels = [...slowWaiting.current.keys()];
    if (labels.length === 0) { toasts.dismissKey("slow"); return; }
    const list = labels.length === 1 ? labels[0] : `${labels.slice(0, -1).join(", ")} and ${labels.at(-1)}`;
    toasts.show({ key: "slow", tone: "info", title: `Still waiting on ${list}…`, detail: "This is taking longer than usual. The notice goes away when it finishes.", timeoutMs: 0 });
  };
  /* For a failure away from the open thread, or behind a dialog; the thread's own notice would name the wrong one. */
  const showFailure = (title: string, error: unknown) => showToast({ key: title, tone: "error", title, detail: formatUserError(error) });
  const flights = useRef(new SingleFlight()).current;
  const archiving = useRef(new Set<string>());
  const restoring = useRef(new Set<string>());
  const currentSelection = useRef({ projectId, sessionId });
  currentSelection.current = { projectId, sessionId };
  const steering = useRef(new SteeringDrafts()).current;
  const [steeringVersion, renderSteering] = useState(0);
  const steeringKey = JSON.stringify([projectId, sessionId]);
  const steerDraft = steering.get(steeringKey).text;
  const steeringPending = steering.get(steeringKey).pending;
  const setSteerDraft = (value: string) => {
    if (!steering.edit(steeringKey, value)) {
      setNotice("Saved drafts are full. Send or clear a draft in another conversation before adding more text.");
      return;
    }
    renderSteering((version) => version + 1);
  };
  const [git, setGit] = useScopedState<GitStatus | undefined>(scope, undefined);
  const [gitError, setGitError] = useScopedState<string | undefined>(scope, undefined);
  const [files, setFiles] = useScopedState<FileEntry[]>(scope, []);
  const [confirm, setConfirm] = useScopedState<ConfirmState | undefined>(scope, undefined);
  const [pullRequestForm, setPullRequestForm] = useScopedState<{ title?: string } | undefined>(scope, undefined);
  /* On a narrow screen the sidebar is a drawer, so it starts closed whatever the desktop last chose. */
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => isNarrow() || storedFlag(SIDEBAR_COLLAPSED_KEY));
  const [inspectorOpen, setInspectorOpen] = useState(() => storedFlag(INSPECTOR_OPEN_KEY));
  const [terminalOpen, setTerminalOpen] = useState(() => storedFlag(TERMINAL_OPEN_KEY));
  const [sidebarWidth, setSidebarWidthState] = useState(() =>
    clampSidebarWidth(storedNumber(SIDEBAR_WIDTH_KEY, DEFAULT_SIDEBAR_WIDTH)),
  );
  const [skillId, setSkillValue] = useScopedState<string | undefined>(draftScope, undefined);
  const setSkillId = useCallback((id?: string) => { draftRevision.current++; setSkillValue(id); }, [setSkillValue]);
  const [filePicker, setFilePicker] = useState(false);
  const [contentSearch, setContentSearch] = useState(false);
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>("launcher");
  const [requestedFile, setRequestedFile] = useState<WorkspaceValue["requestedFile"]>();
  const [projectRuns, setProjectRuns] = useState<Run[]>([]);
  const [settings, setSettings] = useState<CapsuleSettings>();
  const [configView, setConfigView] = useState<{ snapshot: ConfigSnapshot; diagnostics: ConfigDiagnostics }>();
  const config = configView?.snapshot;
  const configDiagnostics = configView?.diagnostics;
  const projectSettings = projectSettingsFor(config, projectId) ?? settings;
  const [workspaceMode, setWorkspaceModeState] = useState<WorkspaceMode>("local");
  // A page address belongs to its thread. A small in-memory cache preserves
  // recent tabs without keeping browser guests running in the background.
  const [browserAddresses, setBrowserAddresses] = useState<Record<string, string>>({});
  const browserOwner = sessionId ?? projectId ?? "inbox";
  const browserUrl = browserAddresses[browserOwner] ?? "";
  const setBrowserUrl = useCallback((url: string) => {
    setBrowserAddresses((current) => Object.fromEntries([
      ...Object.entries(current).filter(([key]) => key !== browserOwner).slice(-19),
      [browserOwner, url],
    ]));
  }, [browserOwner]);
  const skipDraftSave = useRef(true);
  const settingsDefaultsApplied = useRef(false);
  /*
   * macOS hides the window controls in fullscreen, so the inset reserved for
   * them is dead space there. One attribute drives the token, which both the
   * sidebar header and the page header already read.
   */
  useEffect(() => {
    const apply = (value: unknown) => {
      document.documentElement.dataset.fullscreen = value ? "true" : "false";
    };
    apply(false);
    const dispose = api.on("fullscreen", apply);
    // The buttons keep their size when the window zooms, so their inset must not grow or shrink with it.
    const disposeZoom = api.on("zoom", (zoom) => document.documentElement.style.setProperty("--window-zoom", String(zoom)));
    return () => {
      dispose();
      disposeZoom();
    };
  }, [api]);

  /* Set during render, before the transcript and diffs that read them draw. */
  useMemo(() => setDisplayPrefs({
    timeFormat: settings?.timeFormat ?? "system",
    toolCallDisplay: projectSettings?.toolCallDisplay ?? "compact",
    diffLayout: projectSettings?.diffLayout ?? "split",
    diffFileState: projectSettings?.diffFileState ?? "expanded",
  }), [settings?.timeFormat, projectSettings?.toolCallDisplay, projectSettings?.diffLayout, projectSettings?.diffFileState]);

  const keyBindings = useMemo(() => effectiveKeymap(configView?.snapshot.keybindings), [configView?.snapshot.keybindings]);


  const project = projects.find((item) => item.id === projectId);
  const session = sessions.find((item) => item.id === sessionId && item.projectId === projectId);
  const selectionExists = Boolean(project && (!sessionId || session));

  /*
   * The settings files as the renderer sees them, reloaded whenever a file,
   * a save or a trust decision changes them, so an edit made in another
   * editor shows here the way a change in Settings does. The user-level
   * settings come with each snapshot.
   */
  const configLoad = useRef(0);
  const loadConfig = useCallback(async () => {
    const generation = ++configLoad.current;
    try {
      const [snapshot, diagnostics] = await Promise.all([api.configGetEffective(projectId), api.configGetDiagnostics(projectId)]);
      if (generation !== configLoad.current) return;
      setConfigView({ snapshot, diagnostics });
      setSettings(snapshot.settings);
      applyAppearance(snapshot.settings, snapshot.themes);
    } catch (error) {
      console.warn("Could not read the settings files", error);
    }
  }, [api, projectId]);
  useEffect(() => {
    void loadConfig();
    const off = api.on("state", (payload) => {
      const command = (payload as { command?: string }).command;
      if (command === "config-updated" || command === "settings-updated" || command === "projects-updated" || command === "automations-updated") void loadConfig();
    });
    return () => { off(); };
  }, [api, loadConfig]);

  /*
   * A new conversation starts from the project's defaults: its record first,
   * then its settings files. Once per project, so a later file edit does not
   * undo a choice made in the composer.
   */
  const projectDefaultsApplied = useRef<string | undefined>(undefined);
  useEffect(() => {
    const scoped = config?.project;
    if (!ready || !agents.length || !scoped || scoped.projectId !== projectId || projectDefaultsApplied.current === projectId) return;
    projectDefaultsApplied.current = projectId;
    if (sessionId) return;
    setWorkspaceModeState(project?.defaultWorkspaceMode ?? scoped.settings.defaultWorkspaceMode);
    if (fromProjectFile(scoped.provenance.defaultMode)) setMode(scoped.settings.defaultMode);
    const fileAgent = fromProjectFile(scoped.provenance.defaultAgentId) ? scoped.settings.defaultAgentId : undefined;
    if (!project?.defaultAgentId && fileAgent && agents.some((item) => item.id === fileAgent)) setAgentId(fileAgent);
  }, [ready, agents, config, projectId, sessionId, project?.defaultWorkspaceMode, project?.defaultAgentId]);
  const currentDraftKey = promptDraftKey(projectId, sessionId);
  const latestDraft = useRef({ key: currentDraftKey, value: { prompt: draft, attachments, skillId } });
  latestDraft.current = { key: currentDraftKey, value: { prompt: draft, attachments, skillId } };
  const promotedDrafts = useRef(new Map<string, PromptDraft>());
  const draftRecovery = useRef(new DraftRecovery()).current;
  const latestStashes = useRef(promptStashes);
  latestStashes.current = promptStashes;
  // An archived or deleted conversation is not a place to go back to.
  useEffect(() => {
    if (!ready || sessions.length === 0) return;
    setNavigation((current) => pruneNavigation(current, (entry) => !entry.sessionId || sessions.some((item) => item.id === entry.sessionId && item.state === "active")));
  }, [ready, sessions]);
  const activeRun = runs.find(
    (run) => run.sessionId === sessionId && ["running", "approval_required", "waiting"].includes(run.status),
  );
  const { turnMode, draftTurnMode, setTurnMode } = useTurnMode({ api, session, settings, setNotice });
  const pendingApprovals = useMemo(() => requestsFor(approvals, runs, sessionId), [approvals, runs, sessionId]);
  const pendingApproval = pendingApprovals[0];
  const loadGeneration = useRef(0);
  /* What the menu bar, a notification and the tray run, from the newest render rather than the one that subscribed. */
  const shellCommands = useRef<Pick<WorkspaceValue, "createTask" | "openFolder" | "createProjectFromFolder" | "pickFilesToMention" | "openInspector"> & { openThread: (id: string) => Promise<void>; openWaitingThread: () => Promise<void> }>(undefined!);
  const liveRunState = useMemo(() => ({ runs: new Map<string, Run>(), events: new Map<string, RunEvent>(), eventBytes: 0, latest: undefined as Run | undefined, loadedOlder: false }), [scope]);
  const connected = status?.state === "connected" && status.kind === "openclaw";
  const selectedHarness = harnesses.find((item) => item.id === agentId);
  const harnessLive = Boolean(
    session?.harnessId === selectedHarness?.id && session?.openclawSessionKey && ["spawning", "running", "waiting"].includes(session.harnessState ?? ""),
  );
  const directRoute = mode === "code" && harnessCapabilities({ harness: selectedHarness, session, status: sessionId ? harnessStatuses[sessionId] : undefined }).route === "direct";
  const sendBlockReason = api.isDesktop === false && api.remoteMode === "share"
    ? "This device can only read."
    : api.isDesktop === false && api.remoteMode !== "control"
    ? "To send from here, pair this device with conversation control on the computer running Capsule."
    : session?.state === "archived"
    ? "This conversation is archived. Restore it to continue."
    : session?.paused
    ? "This conversation is paused. Resume it to continue."
    : harnessPreflightReason({
    harness: mode === "code" ? selectedHarness : undefined,
    connected,
    folder: session?.workingDirectory ?? project?.workingDirectory,
    live: harnessLive,
    session,
  });

  /*
   * The agent control names the agent this thread talks to, so it follows the
   * thread. It used to hold one selection for the whole app: opening a thread
   * that had been running on another agent still showed the last one picked.
   * Only on a thread change — after that the choice is the user's.
   */
  const threadAgentSynced = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!sessionId || threadAgentSynced.current === sessionId) return;
    const current = sessions.find((item) => item.id === sessionId);
    if (!current) return;
    threadAgentSynced.current = sessionId;
    const threadAgent = current.harnessId ?? current.agentId;
    if (threadAgent && agents.some((item) => item.id === threadAgent)) setAgentId(threadAgent);
    // A profile chose this thread's mode; the composer sends its own mode with every message.
    if (current.profileId) setMode(current.mode);
  }, [agents, sessionId, sessions]);

  const loadSession = useCallback(
    async (id: string) => {
      if (id !== sessionId || !requests.isCurrent(scope)) return;
      const current = requests.capture("messages");
      const generation = ++loadGeneration.current;
      const runsCurrent = requests.capture("project-runs");
      setHistoryLoad((current) => current.state === "loaded" ? current : { state: "loading" });
      // Only the most recent page. Loading an entire conversation on every
      // streamed chunk made a long thread quadratic to render.
      const result = await Promise.all([
        api.listMessagePage(id, { limit: MESSAGE_PAGE_SIZE }),
        api.listRunPage({ sessionId: id }),
      ]).catch((error: unknown) => {
        if (generation === loadGeneration.current && current()) setHistoryLoad({ state: "error", detail: formatUserError(error) });
        throw error;
      });
      const [page, history] = result;
      const nextMessages = page.messages;
      if (generation !== loadGeneration.current || !current()) return;
      setHistoryLoad({ state: "loaded" });
      const nextRuns = mergeRuns(history.runs, [...liveRunState.runs.values()].filter((run) => run.sessionId === id));
      if (!historyWindow.detached) {
        historyWindow.edge = "newest";
        setMessages((current) => mergeMessagePage(current, nextMessages));
      }
      if (!liveRunState.loadedOlder || !page.hasMore) setHasOlderMessages(page.hasMore);
      // Older message pages keep their run receipts when the newest page refreshes.
      setRuns((current) => mergeRuns(current, nextRuns));
      if (runsCurrent()) setProjectRuns((current) => {
        const others = current.filter((item) => item.sessionId !== id);
        return [...nextRuns, ...others];
      });
      const latest = nextRuns[0];
      liveRunState.latest = latest;
      if (latest) {
        setEventLoad({ runId: latest.id, state: "loading" });
        const artifactsCurrent = requests.capture("artifacts");
        const [eventResult, artifactResult] = await Promise.allSettled([
          api.listRunEventPage(latest.id),
          api.listArtifacts(latest.id),
        ]);
        if (generation !== loadGeneration.current || !current()) return;
        if (liveRunState.latest?.id === latest.id) {
          if (eventResult.status === "fulfilled") {
            const eventPage = eventResult.value;
            setEvents((current) => mergeRunEvents(boundRunEvents(eventPage.events, eventPage.hasMore), mergeRunEvents(current, [...liveRunState.events.values()], latest.id), latest.id));
            setEventLoad({ runId: latest.id, state: "loaded" });
          } else setEventLoad({ runId: latest.id, state: "error", detail: formatUserError(eventResult.reason) });
          if (artifactsCurrent() && artifactResult.status === "fulfilled") setArtifacts(artifactResult.value);
        }
      } else {
        setEventLoad(undefined);
        setEvents([]);
        setArtifacts([]);
      }
    },
    [api, scope, sessionId, liveRunState, historyWindow],
  );

  const returnToLatest = useCallback(async () => {
    if (!sessionId) return;
    const current = requests.capture("older-messages");
    // Keep the readable window until its replacement has actually arrived.
    const page = await api.listMessagePage(sessionId, { limit: MESSAGE_PAGE_SIZE });
    if (!current()) return;
    historyWindow.edge = "newest";
    historyWindow.detached = false;
    liveRunState.loadedOlder = false;
    const bounded = boundTranscript(page.messages, "newest");
    setTranscript({ messages: bounded.messages, olderEvicted: bounded.trimmed, hasNewer: false });
    setHasOlderMessages(page.hasMore);
    await loadSession(sessionId);
  }, [api, sessionId, scope, historyWindow, liveRunState, loadSession]);

  const reloadThread = useCallback(async (id: string) => {
    if (id !== sessionId) return;
    const current = requests.capture("older-messages");
    const [page, history] = await Promise.all([api.listMessagePage(id, { limit: MESSAGE_PAGE_SIZE }), api.listRunPage({ sessionId: id })]);
    if (!current()) return;
    const kept = new Set(history.runs.map((run) => run.id));
    for (const [runId, run] of liveRunState.runs) if (run.sessionId === id && !kept.has(runId)) liveRunState.runs.delete(runId);
    historyWindow.edge = "newest";
    historyWindow.detached = false;
    liveRunState.loadedOlder = false;
    const bounded = boundTranscript(page.messages, "newest");
    setTranscript({ messages: bounded.messages, olderEvicted: bounded.trimmed, hasNewer: false });
    setHasOlderMessages(page.hasMore);
    setRuns(history.runs);
    setProjectRuns((runs) => [...history.runs, ...runs.filter((run) => run.sessionId !== id)]);
    await loadSession(id);
  }, [api, sessionId, scope, historyWindow, liveRunState, loadSession]);

  useEffect(() => {
    setRuns((current) => {
      const retained = retainRunReceipts(current, messages);
      return retained.length === current.length ? current : retained;
    });
  }, [messages, runs]);

  const loadOlderMessages = useCallback(async () => {
    if (!sessionId || loadingOlder) return;
    const oldest = messages.find((item) => !item.id.startsWith("local-"));
    if (!oldest) return;
    const current = requests.capture("older-messages");
    setLoadingOlder(true);
    try {
      const page = await api.listMessagePage(sessionId, {
        limit: MESSAGE_PAGE_SIZE,
        before: { createdAt: oldest.createdAt, id: oldest.id },
      });
      const history = await api.listRunPage({ sessionId, before: { createdAt: oldest.createdAt, id: "\uffff" } });
      if (!current()) return;
      historyWindow.edge = "oldest";
      setRuns((current) => mergeRuns(current, history.runs));
      liveRunState.loadedOlder = true;
      setMessages((current) => mergeMessagePage(current, page.messages));
      setHasOlderMessages(page.hasMore);
      setTranscript((current) => ({ ...current, olderEvicted: false }));
    } catch (error) {
      if (current()) setNotice(`Older messages could not be loaded. ${formatUserError(error)}`);
    } finally {
      setLoadingOlder(false);
    }
  }, [api, scope, sessionId, messages, loadingOlder, liveRunState, historyWindow]);

  const refresh = useCallback(async () => {
    if (!requests.isCurrent(scope)) return;
    const current = requests.capture("workspace");
    setStartupError(undefined);
    try {
      // Resolve persisted navigation before calling APIs that require ownership.
      // A deleted project or thread must not reject the entire startup snapshot.
      const [nextProjects, nextSessions] = await Promise.all([api.listProjects(), api.listSessions()]);
      if (!current()) return;
      const selected = resolveWorkspaceSelection(nextProjects, nextSessions, projectId, sessionId);
      const runsCurrent = requests.capture("project-runs");
      const [
        nextAgents,
        nextSkills,
        nextStatus,
        nextSub,
        nextApprovals,
        nextHarnesses,
        nextSettings,
        nextHarnessSessions,
        nextRuns,
      ] = await Promise.all([
          api.listAgents(),
          api.listSkills(selected.projectId, selected.sessionId),
          api.getStatus(),
          api.getSubsystemStatus(),
          api.listApprovals("pending"),
          api.listHarnesses(),
          api.getSettings(),
          selected.projectId ? api.listHarnessSessions(selected.projectId) : Promise.resolve([]),
          api.listLatestRuns(),
        ]);
      if (!current()) return;
      setProjects(nextProjects);
      setSessions(nextSessions);
      setAgents(nextAgents);
      setSkills(nextSkills);
      setStatus(nextStatus);
      setSubsystems(nextSub);
      setApprovals(nextApprovals);
      setHarnesses(nextHarnesses);
      setSettings(nextSettings as CapsuleSettings);
      applyAppearance(nextSettings as CapsuleSettings);
      if (!settingsDefaultsApplied.current && nextSettings) {
        const loaded = nextSettings as CapsuleSettings;
        settingsDefaultsApplied.current = true;
        setMode("code");
        setWorkspaceModeState(loaded.defaultWorkspaceMode);
        const defaultAgent =
          loaded.defaultAgentId && nextAgents.some((item: Agent) => item.id === loaded.defaultAgentId)
            ? loaded.defaultAgentId
            : nextAgents[0]?.id;
        if (defaultAgent) setAgentId(defaultAgent);
      } else if (!nextAgents.some((item: Agent) => item.id === agentId)) {
        // The stored choice can be a mock-only agent from an offline session.
        // Never keep it selected once the live Gateway reports its real catalog.
        const fallbackAgent = nextAgents[0]?.id;
        if (fallbackAgent) setAgentId(fallbackAgent);
      }
      if (selected.projectId !== projectId) {
        applyProjectDefaults(nextProjects.find((item: Project) => item.id === selected.projectId), nextHarnesses);
        setProjectId(selected.projectId);
      }
      if (selected.sessionId !== sessionId) setSessionId(selected.sessionId);
      setHarnessSessions(nextHarnessSessions);
      if (runsCurrent()) setProjectRuns(mergeRuns(nextRuns, [...liveRunState.runs.values()]));
      const recoveredError = refreshError.current;
      if (recoveredError?.scope === scope) {
        setNotice((notice) => notice === recoveredError.detail ? undefined : notice);
        refreshError.current = undefined;
      }
      setReady(true);
    } catch (error) {
      if (!current()) return;
      console.error("Failed to load Capsule state", error);
      const detail = formatUserError(error);
      refreshError.current = { scope, detail };
      setStartupError(detail);
      setNotice(detail);
    }
  }, [agentId, api, scope, projectId, sessionId, liveRunState]);

  const loadGit = useCallback(async () => {
    if (!projectId || !selectionExists || !requests.isCurrent(scope)) return;
    const current = requests.capture("git");
    try {
      const result = await api.gitStatus(projectId, sessionId);
      if (current()) { setGit(result); setGitError(undefined); }
    } catch (error) {
      // Nobody asked for this read: the last good status stays, and the reason waits in Conversation details.
      if (current()) setGitError(formatUserError(error));
    }
  }, [api, scope, projectId, sessionId, selectionExists]);

  const [fileRevision, setFileRevision] = useState(0);
  const reloadGit = useCallback(async () => {
    setFileRevision((value) => value + 1);
    await loadGit();
  }, [loadGit]);

  /* Remote-tracking refs go stale between pushes; a quiet fetch keeps ahead and behind true. Desktop only: it writes refs. */
  const gitFetch = useCallback(async () => {
    if (!projectId || !selectionExists || api.isDesktop === false || !requests.isCurrent(scope)) return;
    try {
      if (await api.gitFetch(projectId, sessionId)) await loadGit();
    } catch { /* A fetch that cannot run leaves the last status. */ }
  }, [api, scope, projectId, sessionId, selectionExists, loadGit]);

  useEffect(() => {
    void refresh();
    const batch = batchRunFrames((frames) => {
      if (!requests.isCurrent(scope)) return;
      const records = frames.filter((frame): frame is Run => "status" in frame).map(summarizeRun);
      const threadRecords = records.filter((run) => run.sessionId === sessionId);
      if (records.length) setProjectRuns((current) => mergeRuns(current, records));
      if (threadRecords.length) setRuns((current) => mergeRuns(current, threadRecords));
      const latest = liveRunState.latest;
      const updates = frames.filter((frame): frame is RunEvent => "runId" in frame);
      if (latest) setEvents((current) => mergeRunEvents(current, updates, latest.id));
      // Artifacts are durable outputs, not a reason to reload all history on every token.
      if (latest && threadRecords.some((run) => run.id === latest.id && run.completedAt)) {
        const artifactsCurrent = requests.capture("artifacts");
        void api.listArtifacts(latest.id).then((items) => {
          if (artifactsCurrent() && liveRunState.latest?.id === latest.id) setArtifacts(items);
        }).catch((error) => { if (requests.isCurrent(scope)) setNotice(formatUserError(error)); });
      }
    });
    // Several agents reporting at once ask for the same lists; one read answers them all.
    let refreshSoon: ReturnType<typeof setTimeout> | undefined;
    const refreshOnce = () => { refreshSoon ??= setTimeout(() => { refreshSoon = undefined; void refresh(); }, 60); };
    const off = [
      () => clearTimeout(refreshSoon),
      api.on("connection", () => {
        if (!api.isDesktop && api.remoteMode === "connecting") return;
        void refresh();
        if (sessionId && selectionExists) void loadSession(sessionId).catch(() => { /* History owns its loading and retry UI. */ });
      }),
      api.on("message", (incoming) => {
        const message = incoming as ChatMessage;
        if (!sessionId || message?.sessionId !== sessionId) return;
        if (historyWindow.detached) return;
        historyWindow.edge = "newest";
        // Append the frame we were handed rather than re-reading the whole
        // conversation; a full reload per chunk is what made this quadratic.
        setMessages((current) => {
          if (current.some((item) => item.id === message.id)) return current;
          const withoutOptimistic = current.filter(
            (item) =>
              !(item.id.startsWith("local-") && item.role === message.role && item.content === message.content),
          );
          return [...withoutOptimistic, message];
        });
      }),
      api.on("run", (payload) => {
        let frame = payload as Run | RunEvent;
        if (!frame?.id) return;
        if ("status" in frame) {
          frame = summarizeRun(frame);
          const previous = liveRunState.runs.get(frame.id) ?? (liveRunState.latest?.id === frame.id ? liveRunState.latest : undefined);
          if (previous && previous.updatedAt > frame.updatedAt) return;
          liveRunState.runs.set(frame.id, frame);
          while (liveRunState.runs.size > 1000) liveRunState.runs.delete(liveRunState.runs.keys().next().value!);
          if (frame.sessionId === sessionId && (!liveRunState.latest || frame.createdAt >= liveRunState.latest.createdAt)) {
            if (liveRunState.latest?.id !== frame.id) {
              requests.capture("artifacts"); // Invalidate a previous turn's pending read.
              setArtifacts([]);
            }
            liveRunState.latest = frame;
            for (const [id, event] of liveRunState.events) if (event.runId !== frame.id) {
              liveRunState.events.delete(id); liveRunState.eventBytes -= runEventBytes(event);
            }
          }
        } else if (!sessionId || (frame.sessionId !== sessionId && liveRunState.latest?.id !== frame.runId)) return;
        else {
          frame = compactRunEvent(frame);
          const previous = liveRunState.events.get(frame.id);
          liveRunState.eventBytes += runEventBytes(frame) - (previous ? runEventBytes(previous) : 0);
          liveRunState.events.set(frame.id, frame);
          while (liveRunState.events.size > LIVE_EVENT_LIMIT || liveRunState.eventBytes > LIVE_EVENT_BYTES) {
            const oldest = liveRunState.events.values().next().value;
            if (!oldest) break;
            liveRunState.eventBytes -= runEventBytes(oldest); liveRunState.events.delete(oldest.id);
          }
        }
        batch.push(frame);
      }),
      api.on("approval", refreshOnce),
      api.on("state", (payload) => {
        const command = (payload as { command?: string; }).command;
        if (command === "harness-configuration") {
          const target = (payload as { sessionId?: string }).sessionId;
          if (target) void readHarnessStatus(target, true).catch(() => undefined);
        }
        if (command === "palette") setPalette(true);
        if (command === "new-task") {
          // It opens a conversation, so whatever is searching for one steps aside.
          setPalette(false); setPaletteQuery(""); setFilePicker(false); setContentSearch(false);
          void shellCommands.current.createTask();
        }
        if (command === "skills") setView("skills");
        if (command === "about") setAboutOpen(true);
        if (command === "check-updates") { setAboutOpen(true); void api.checkForUpdates?.().catch(() => undefined); }
        // An older link to the list of requests: open the conversation that has waited longest.
        if (command === "approvals") void shellCommands.current.openWaitingThread();
        /*
         * Opened from the menu bar, which lists the threads waiting on a
         * person. Landing on the thread is the whole point of the entry, so
         * the chat view comes with it.
         */
        if (command === "open-session") {
          const { sessionId: target, side } = payload as { sessionId?: string; side?: boolean };
          if (target) void shellCommands.current.openThread(target).then(() => { if (side) shellCommands.current.openInspector("side"); });
        }
        if (command === "harness") openAgents();
        if (command === "new-project") void shellCommands.current.createProjectFromFolder();
        if (command === "open-folder") void shellCommands.current.openFolder();
        if (command === "open-files") void shellCommands.current.pickFilesToMention();
        /*
         * The agent was refused the browser. The grant lives in the Browser
         * panel behind a small shield; offer it here, where the person is
         * reading the agent's reply. Only for the thread on screen, because a
         * grant belongs to the visible thread.
         */
        if (command === "browser-access-requested") {
          const owner = (payload as { threadId?: string }).threadId;
          if (!owner || owner !== sessionId) return;
          showToast({
            key: `browser-access:${owner}`, tone: "info", timeoutMs: 0,
            title: "The agent wants to use the browser",
            detail: "Allowing opens this conversation's Browser panel. Access ends when you switch conversations or close the panel.",
            action: { label: "Allow", run: () => { openInspector("browser"); requestBrowserCommand({ type: "allow-agent" }); } },
          });
        }
        if (command === "open-browser") {
          const owner = (payload as { threadId?: string }).threadId;
          if (owner && owner !== sessionId) return;
          const url = (payload as { url?: string }).url;
          if (url && /^https?:\/\//i.test(url)) {
            setBrowserUrl(url);
            setInspectorTab("browser");
            setInspectorOpen(true);
          }
        }
        if (command === "settings") {
          setPalette(false); setPaletteQuery("");
          setView("settings");
        }
        if (
          command === "harness" ||
          command === "harness-updated" ||
          command === "skills-updated" ||
          command === "projects-updated" ||
          command === "sessions-updated"
        ) {
          refreshOnce();
        }
        if ((command === "git-updated" || command === "files-updated") && projectId) {
          void loadGit();
          setFileRevision((value) => value + 1);
        }
      }),
    ];
    return () => {
      batch.dispose();
      off.forEach((fn) => fn());
    };
  }, [api, loadGit, loadSession, projectId, refresh, sessionId, scope, liveRunState, setBrowserUrl, selectionExists, showToast]);

  useEffect(() => {
    if (sessionId && selectionExists) void loadSession(sessionId).catch(() => { /* History owns its loading and retry UI. */ });
  }, [sessionId, loadSession, selectionExists]);

  useEffect(() => {
    if (session?.workspaceMode) setWorkspaceModeState(session.workspaceMode);
  }, [session?.id, session?.workspaceMode]);

  // Restore before the new composer can receive input. A passive effect can
  // otherwise overwrite the first keystroke after opening a project.
  /* A queued message open for editing when the person moves away: a changed one goes to Stash, since the queue still holds the old text. */
  const openEdit = useRef<{ edit?: { original: PromptDraft }; value: PromptDraft; keep: (value: PromptDraft) => boolean }>(undefined);
  useLayoutEffect(() => () => {
    // The sidebar marks conversations with unsent text from what is saved.
    draftRecovery.flush();
    const { edit, value, keep } = openEdit.current ?? {};
    if (edit) draftRecovery.save(localStorage, queuedEditKey(currentDraftKey), { prompt: "", attachments: [] });
    if (!edit || !value || !keep || (value.prompt === edit.original.prompt && value.attachments.length === edit.original.attachments.length && value.skillId === edit.original.skillId)) return;
    if (keep(value)) showToast({ key: "queued-edit", tone: "info", title: "Your edit is in Stash", detail: "The queued message was not changed, because you left before saving." });
  }, [currentDraftKey, showToast]);
  useLayoutEffect(() => { openEdit.current = { edit: queuedEdit, value: { prompt: draft, attachments, skillId }, keep: keepInStash }; });
  useLayoutEffect(() => {
    skipDraftSave.current = true;
    try {
      let saved = promotedDrafts.current.get(currentDraftKey) ?? draftRecovery.read(localStorage, currentDraftKey);
      promotedDrafts.current.delete(currentDraftKey);
      // A message Capsule closed on before the agent had it. One being sent now is not that.
      const unsent = submissions.current.has(currentDraftKey) ? undefined : draftRecovery.read(localStorage, unsentKey(currentDraftKey));
      if (unsent && (unsent.prompt || unsent.attachments.length || unsent.skillId)) {
        draftRecovery.save(localStorage, unsentKey(currentDraftKey), { prompt: "", attachments: [] });
        if (saved.prompt.trim() || saved.attachments.length) keepInStash(unsent);
        else saved = { ...saved, ...unsent };
        showToast({ key: `unsent:${currentDraftKey}`, tone: "info", title: "A message was not sent", detail: "Capsule closed before the agent had it. The text is still here." });
      }
      setDraft(saved.prompt);
      setAttachments(saved.attachments);
      setSkillId(saved.skillId);
      setDraftHarnessConfigs(saved.settings?.harness ?? {});
      setDraftApproval(saved.settings?.approval);
    } catch {
      setDraft("");
      setAttachments([]);
      setSkillId(undefined);
    }
    setQueuedEdit(undefined);
  }, [currentDraftKey]);

  /* The browser engine keeps what it was given for a few seconds before it reaches the disk, which a crash would lose. */
  const storageTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const storageChanged = useCallback(() => {
    if (api.isDesktop === false) return;
    storageTimer.current ??= setTimeout(() => { storageTimer.current = undefined; void api.flushStorage?.().catch(() => { /* The engine writes it out in its own time. */ }); }, STORAGE_FLUSH_MS);
  }, [api]);
  useEffect(() => {
    const flush = () => { if (document.visibilityState === "hidden") draftRecovery.flush(); };
    const leave = () => draftRecovery.flush();
    document.addEventListener("visibilitychange", flush);
    window.addEventListener("pagehide", leave);
    window.addEventListener("blur", leave);
    const stopListening = api.on("state", (payload) => { if ((payload as { command?: string } | undefined)?.command === "app-shutting-down") leave(); });
    return () => { leave(); stopListening(); document.removeEventListener("visibilitychange", flush); window.removeEventListener("pagehide", leave); window.removeEventListener("blur", leave); };
  }, [api, draftRecovery]);
  /* An edit of a queued message that was open when Capsule went away. The queue still has the old text. */
  useEffect(() => {
    try {
      const edits = takeInterruptedEdits(localStorage);
      if (!edits.length) return;
      let entries = latestStashes.current;
      for (const edit of edits) entries = recoverFailedPrompt(localStorage, entries, edit).entries;
      latestStashes.current = entries;
      setPromptStashes(entries);
      showToast({ key: "queued-edit", tone: "info", title: "Your edit is in Stash", detail: "Capsule closed before it was saved to its queued message." });
    } catch { /* Storage that cannot be read holds nothing to bring back. */ }
  }, [showToast]);
  /* Drafts, sent prompts and stashed ones come back without their pictures' previews. */
  const previewed = useRef(new Set<string>());
  useEffect(() => {
    if (api.isDesktop === false) return;
    for (const file of attachments) {
      if (file.thumbnail || !file.mimeType?.startsWith("image/") || previewed.current.has(file.path)) continue;
      previewed.current.add(file.path);
      void api.validateAttachments([{ name: file.name, path: file.path }]).then((checked: MessageAttachment[]) => {
        const thumbnail = checked[0]?.thumbnail;
        const state = attachmentState.current;
        if (!thumbnail || !state.value.some((item) => item.path === file.path && !item.thumbnail)) return;
        // Not a change the person made, so it does not count as one.
        const next = state.value.map((item) => item.path === file.path ? { ...item, thumbnail } : item);
        attachmentState.current = { ...state, value: next };
        latest.current.setAttachmentValues(next);
      }, () => { /* Sending says what is wrong with the file. */ }).finally(() => previewed.current.delete(file.path));
    }
  }, [api, attachments]);

  const editing = useRef(false);
  useEffect(() => {
    if (skipDraftSave.current) {
      skipDraftSave.current = false;
      return;
    }
    try {
      // A conversation that has started keeps its settings itself; only one that has not needs them here.
      const settings = messages.length === 0 && (draftApproval || Object.keys(draftHarnessConfigs).length) ? { settings: { harness: draftHarnessConfigs, ...(draftApproval ? { approval: draftApproval } : {}) } } : {};
      // While a queued message is being edited, the draft it set aside is the one to keep.
      const saved = (result: DraftSaved) => {
        if (result === "saved") storageChanged();
        else setNotice(result === "temporary"
          ? "This draft is kept temporarily until the app closes because local storage could not save it. Copy it before quitting."
          : "Draft recovery storage is full. Copy this draft before switching conversations or quitting; these edits could not be saved.");
      };
      draftRecovery.queue(localStorage, currentDraftKey, queuedEdit ? queuedEdit.saved : { prompt: draft, attachments, skillId, ...settings }, saved);
      // The edit itself is kept beside it, so quitting part-way through does not lose it.
      if (queuedEdit) draftRecovery.queue(localStorage, queuedEditKey(currentDraftKey), unsavedQueuedEdit() ?? { prompt: "", attachments: [] }, saved);
      else if (editing.current) draftRecovery.save(localStorage, queuedEditKey(currentDraftKey), { prompt: "", attachments: [] });
      editing.current = Boolean(queuedEdit);
    } catch {
      // Draft persistence is a convenience; storage policy must not break chat.
    }
  }, [attachments, currentDraftKey, draft, skillId, draftHarnessConfigs, draftApproval, queuedEdit, messages.length]);

  useEffect(() => {
    // The drawer's open and closed states on a phone are not the desktop's preference.
    if (isNarrow()) return;
    try {
      localStorage.setItem(SIDEBAR_COLLAPSED_KEY, sidebarCollapsed ? "1" : "0");
    } catch {
      /* ignore quota */
    }
  }, [sidebarCollapsed]);

  /* Picking a conversation or a view from the drawer closes it, so what was picked is visible. */
  useEffect(() => {
    if (isNarrow()) setSidebarCollapsed(true);
  }, [sessionId, view]);

  useEffect(() => {
    try {
      localStorage.setItem(INSPECTOR_OPEN_KEY, inspectorOpen ? "1" : "0");
    } catch {
      /* ignore quota */
    }
  }, [inspectorOpen]);

  useEffect(() => {
    try {
      localStorage.setItem(TERMINAL_OPEN_KEY, terminalOpen ? "1" : "0");
    } catch {
      /* ignore quota */
    }
  }, [terminalOpen]);

  useEffect(() => {
    try {
      localStorage.setItem(SIDEBAR_WIDTH_KEY, String(sidebarWidth));
    } catch {
      // Storage unavailable.
    }
  }, [sidebarWidth]);

  useEffect(() => {
    try {
      if (projectId) localStorage.setItem(LAST_PROJECT_ID_KEY, projectId);
      else localStorage.removeItem(LAST_PROJECT_ID_KEY);
    } catch {
      // Storage unavailable.
    }
  }, [projectId]);

  useEffect(() => {
    try {
      if (sessionId) localStorage.setItem(LAST_SESSION_ID_KEY, sessionId);
      else localStorage.removeItem(LAST_SESSION_ID_KEY);
    } catch {
      // Storage unavailable.
    }
  }, [sessionId]);

  function setSidebarWidth(value: number) {
    setSidebarWidthState(clampSidebarWidth(value));
  }

  function applyProjectDefaults(nextProject: Project | undefined, nextHarnesses = harnesses) {
    if (!nextProject) return;
    const dedicatedHarness = nextHarnesses.some((item) => item.id === nextProject.defaultAgentId);
    if (dedicatedHarness && nextProject.defaultAgentId) {
      setAgentId(nextProject.defaultAgentId);
      setMode("code");
      return;
    }
    if (nextProject.defaultAgentId && agents.some((item) => item.id === nextProject.defaultAgentId)) {
      setAgentId(nextProject.defaultAgentId);
    }
    setMode("code");
  }

  /*
   * Review reads its diff fresh when it opens, but the status beside it was
   * only loaded with the project, so an edit made outside the app showed a
   * diff next to "Working tree clean". Reload it with Review, and on focus.
   */
  const reviewShowing = inspectorOpen && inspectorTab === "changes";
  useEffect(() => {
    if (!reviewShowing || !projectId || !selectionExists) return;
    void loadGit();
    const onFocus = () => void reloadGit();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [reviewShowing, projectId, selectionExists, loadGit, reloadGit]);

  useEffect(() => {
    if (!projectId || !selectionExists) {
      setGit(undefined);
      setFiles([]);
      return;
    }
    void loadGit().then(() => gitFetch());
    void api
      .listFiles(projectId, ".", session?.workingDirectory)
      .then((entries: FileEntry[]) =>
        setFiles(
          entries.filter(
            (entry) =>
              !entry.name.startsWith(".") &&
              entry.name !== "node_modules" &&
              entry.name !== "dist" &&
              entry.name !== "out",
          ),
        ),
      )
      .catch(() => setFiles([]));
  }, [api, scope, loadGit, gitFetch, projectId, project?.workingDirectory, sessionId, session?.workingDirectory, selectionExists]);

  async function createTask(inProject?: string, initialPrompt?: string, options?: CreateTaskOptions): Promise<boolean> {
    if (api.isDesktop === false && api.remoteMode !== "control") {
      setNotice("This device can only read. Pair it with conversation control to start a conversation.");
      return false;
    }
    const targetProject = inProject ?? projectId ?? projects[0]?.id;
    if (!targetProject) return false;
    return flights.run(JSON.stringify(["create", targetProject, initialPrompt, options]), async () => {
      try {
        await startConversation(targetProject, initialPrompt, options);
        return true;
      } catch (error) {
        showFailure("Could not start a new conversation", error);
        return false;
      }
    });
  }

  /* The blank conversation a plain "New conversation" goes back to, once the engine confirms nothing is in it. */
  async function findBlankConversation(targetProject: string): Promise<Session | undefined> {
    const snapshot = await api.configGetEffective(targetProject);
    const defaults = projectSettingsFor(snapshot, targetProject) ?? snapshot.settings;
    const target = projects.find((item) => item.id === targetProject);
    const ran = new Set(projectRuns.map((run) => run.sessionId));
    const candidate = blankConversation(sessions, {
      projectId: targetProject, agentId, mode,
      workspaceMode: target?.defaultWorkspaceMode ?? defaults.defaultWorkspaceMode,
      permissionProfile: draftApproval ?? defaults.defaultPermission,
      turnMode: defaults.startInPlanMode ? "plan" : undefined,
    }, (item) => {
      const open = item.id === sessionId;
      const saved = draftRecovery.read(localStorage, promptDraftKey(targetProject, item.id));
      return ran.has(item.id) || Boolean(saved.settings) || (open && Object.keys(draftHarnessConfigs).length > 0)
        || [saved, ...(open ? [latestDraft.current.value] : [])].some((value) => value.prompt.trim() || value.attachments.length || value.skillId);
    });
    if (!candidate) return undefined;
    const [page, waiting] = await Promise.all([api.listMessagePage(candidate.id), api.getFollowUps(candidate.id)]);
    return page.messages.length || waiting.queue.length || waiting.resume ? undefined : candidate;
  }

  async function startConversation(targetProject: string, initialPrompt?: string, options?: CreateTaskOptions) {
    // Not being able to tell is a reason to start a new one, never to fail.
    const blank = initialPrompt || options ? undefined : await findBlankConversation(targetProject).catch(() => undefined);
    if (blank) {
      if (!requests.isCurrent(scope)) return;
      setProjectId(targetProject);
      setSessionId(blank.id);
      setView("chat");
      requestAnimationFrame(() => document.querySelector<HTMLTextAreaElement>("textarea.composer-field")?.focus());
      return;
    }
    // Permission and workspace come from the target project's record and
    // settings files, which the engine reads; it also keeps a folder that is
    // not a Git repository local.
    const created = await api.createSession({
      projectId: targetProject,
      agentId,
      mode,
      ...(draftApproval ? { permissionProfile: draftApproval } : {}),
      ...(options?.temporary ? { temporary: true, workspaceMode: "local" as const } : options?.workspaceMode ? { workspaceMode: options.workspaceMode } : {}),
      title: options?.title ?? "New conversation",
      ...(options?.branchName ? { branchName: options.branchName } : {}),
    });
    if (!requests.isCurrent(scope)) return;
    // The draft scope moves with the selection, so a prompt written after the
    // switch was dropped. Hand it to the new thread's own draft instead.
    if (initialPrompt) promotedDrafts.current.set(promptDraftKey(targetProject, created.id), { prompt: initialPrompt, attachments: [] });
    // A thread is looked up within the selected project; selecting only the
    // thread left it unfound, and the view fell back to the old project.
    setProjectId(targetProject);
    setSessionId(created.id);
    setView("chat");
    await refresh();
  }

  /* A profile picks the agent, mode, permission, workspace and model; the engine applies it. */
  async function startWithProfile(profileId: string, inProject?: string) {
    if (api.isDesktop === false && api.remoteMode !== "control") {
      setNotice("This device can only read. Pair it with conversation control to start a conversation.");
      return;
    }
    const targetProject = inProject ?? projectId ?? projects[0]?.id;
    if (!targetProject) return;
    await flights.run(JSON.stringify(["profile", targetProject, profileId]), async () => {
      try {
        const created = await api.createSession({ projectId: targetProject, profileId, title: "New conversation" });
        if (!requests.isCurrent(scope)) return;
        setProjectId(targetProject);
        setSessionId(created.id);
        setView("chat");
        await refresh();
      } catch (error) {
        showFailure("Could not start a new conversation", error);
      }
    });
  }

  /*
   * Open a project, or one thread in it. The project's default agent applies
   * only when the selection moves: opening the thread already on screen must
   * not change the agent it is talking to.
   */
  function selectProject(id: string, nextSessionId?: string) {
    const next = selectionFor(sessions, sessionId, id, nextSessionId);
    if (next.projectId === projectId && next.sessionId === sessionId) return;
    applyProjectDefaults(projects.find((item) => item.id === id));
    setProjectId(next.projectId);
    setSessionId(next.sessionId);
  }

  /* From a notification, or the menu bar, which know a thread only by its id. */
  async function openThread(id: string) {
    let target = sessions.find((item) => item.id === id);
    if (!target) {
      try {
        target = (await api.listSessions()).find((item: Session) => item.id === id);
      } catch (error) {
        showFailure("Could not open that conversation", error);
        return;
      }
    }
    if (!target) {
      showToast({ key: "open-thread", tone: "info", title: "That conversation is no longer here", detail: "It may have been deleted." });
      return;
    }
    selectProject(target.projectId, target.id);
    setView("chat");
  }

  /*
   * Follow-ups while a turn runs, and a turn scheduled to resume when a usage
   * limit lifts. The engine keeps and sends both, so they go out in a thread
   * that is not on screen, or with the window closed; this mirrors the
   * selected conversation's and sends each change as one operation.
   */
  const [followUps, setFollowUps] = useScopedState<FollowUps>(draftScope, EMPTY_FOLLOW_UPS);
  const queue = followUps.queue;
  useEffect(() => {
    setFollowUps(EMPTY_FOLLOW_UPS);
    if (!sessionId) return;
    let current = true;
    const unsubscribe = api.on("state", (payload) => {
      const event = payload as { command?: string; sessionId?: string; followUps?: FollowUps; messageIds?: string[] };
      if (event.command === "messages-removed" && event.sessionId === sessionId && event.messageIds) {
        const removed = new Set(event.messageIds);
        setMessages((current) => current.filter((message) => !removed.has(message.id)));
      }
      if (event.command === "follow-ups-updated" && event.sessionId === sessionId && event.followUps) setFollowUps(event.followUps);
    });
    void (async () => {
      try {
        let state = await api.getFollowUps(sessionId);
        // A queue or plan an older build kept in this window moves to the engine once.
        const legacy = loadQueue(localStorage, sessionId);
        for (const item of legacy) {
          state = await api.updateFollowUps(sessionId, { type: "add", prompt: { content: item.content, attachments: item.attachments, ...(item.skillId ? { skillId: item.skillId } : {}) } });
        }
        if (legacy.length) saveQueue(localStorage, sessionId, []);
        const legacyResume = localStorage.getItem(`capsule.resume:${sessionId}`);
        if (legacyResume) {
          const parsed = JSON.parse(legacyResume) as Partial<ScheduledResume>;
          if (!state.resume && typeof parsed.runId === "string" && typeof parsed.prompt === "string" && typeof parsed.at === "number") {
            state = await api.updateFollowUps(sessionId, { type: "schedule", resume: { runId: parsed.runId, prompt: parsed.prompt, attachments: parsed.attachments ?? [], at: parsed.at } });
          }
          localStorage.removeItem(`capsule.resume:${sessionId}`);
        }
        if (current) setFollowUps(state);
      } catch {
        /* A viewer without the channel, or an engine still starting: the queue stays empty here. */
      }
    })();
    return () => { current = false; unsubscribe(); };
  }, [api, sessionId, setFollowUps]);
  const changeFollowUps = async (op: FollowUpOp) => {
    if (!sessionId) return;
    try {
      setFollowUps(await api.updateFollowUps(sessionId, op));
    } catch (error) {
      setNotice(formatUserError(error));
    }
  };
  /*
   * Find belongs to the thread it was opened on, so a search hit can open it
   * on another thread, with the words that matched, as it selects that thread.
   * Moving to any other thread closes it.
   */
  const [find, setFind] = useState<{ sessionId?: string; query: string; messageId?: string }>();
  useEffect(() => { setFind((current) => current && current.sessionId !== sessionId ? undefined : current); }, [sessionId]);
  const threadFind = find !== undefined && find.sessionId === sessionId;
  const threadFindQuery = threadFind ? find.query : "";
  const threadFindMessage = threadFind ? find.messageId : undefined;
  const setThreadFind = (open: boolean | ((current: boolean) => boolean)) => setFind((current) => {
    const here = currentSelection.current.sessionId;
    const showing = current !== undefined && current.sessionId === here;
    const next = typeof open === "function" ? open(showing) : open;
    return !next ? undefined : showing ? current : { sessionId: here, query: "" };
  });
  /* Selects the thread and opens find on it, seeded with the query that found it. */
  const findInThread = (targetProjectId: string, targetSessionId: string, query: string, messageId?: string) => {
    if (targetProjectId !== currentSelection.current.projectId) applyProjectDefaults(projects.find((item) => item.id === targetProjectId));
    setProjectId(targetProjectId);
    setSessionId(targetSessionId);
    setView("chat");
    setFind({ sessionId: targetSessionId, query: query.trim(), messageId });
  };
  const [promptJump, setPromptJump] = useState(false);
  useEffect(() => { setPromptJump(false); }, [sessionId]);
  const [shownMessage, setShownMessage] = useState<{ id: string; nonce: number }>();
  useEffect(() => { setShownMessage(undefined); }, [sessionId]);
  const showMessage = useCallback((id: string) => { setView("chat"); setShownMessage((current) => ({ id, nonce: (current?.nonce ?? 0) + 1 })); }, []);

  const pendingResume: PendingResume | undefined = sessionId && followUps.resume ? { sessionId, ...followUps.resume } : undefined;
  // A limit stop's files live on its prompt message, not on the run.
  const attachmentsForRun = (runId: string): MessageAttachment[] =>
    messages.find((message) => message.runId === runId && message.role === "user")?.attachments ?? [];
  const scheduleResume = (runId: string, prompt: string, at: number) => {
    if (!prompt.trim()) return;
    const skill = runs.find((run) => run.id === runId)?.skillId;
    void changeFollowUps({ type: "schedule", resume: { runId, prompt, attachments: attachmentsForRun(runId), ...(skill ? { skillId: skill } : {}), at } });
  };
  const cancelResume = () => { void changeFollowUps({ type: "cancel-resume" }); };
  const retryPrompt = (prompt: string, runId?: string) => {
    if (!prompt.trim() || !sessionId) return;
    const threadId = sessionId;
    const skill = runs.find((run) => run.id === runId)?.skillId;
    // Retry is the person asking for it now, so it goes first even past a held queue.
    void flights.run(JSON.stringify(["retry", threadId, runId ?? prompt]), async () => {
      try {
        const added = await api.updateFollowUps(threadId, { type: "add", prompt: { content: prompt, attachments: runId ? attachmentsForRun(runId) : [], ...(skill ? { skillId: skill } : {}) } });
        const id = added.queue.at(-1)?.id;
        setFollowUps(id ? await api.updateFollowUps(threadId, { type: "release", id }) : added);
        // The button stays on screen until the new turn shows, so a second click must still find this one.
        await new Promise((resolve) => setTimeout(resolve, RETRY_SETTLE_MS));
      } catch (error) {
        setNotice(formatUserError(error));
      }
    });
  };

  /*
   * The newest render's handles on the selected conversation. A first message
   * selects the conversation it creates part-way through send(), and the rest
   * of that send writes into the new conversation's state, not the empty
   * one it started from.
   */
  const handles = { setMessages, setNotice, setBusy, setDraft, setAttachments, setSkillId, loadSession, refresh, draftScope, sessions, setAttachmentValues };
  const latest = useRef(handles);
  latest.current = handles;

  /** Select a conversation the engine just created, before a refresh lists it. */
  const showConversation = (created: Session) => {
    setSessions((current) => current.some((item) => item.id === created.id) ? current : [created, ...current]);
    setProjectId(created.projectId);
    setSessionId(created.id);
  };

  async function send(continueToNew = false, command?: string, followUp?: "steer" | "queue") {
    if (attachmentReservations.get(currentDraftKey)) {
      setNotice("Attachments are still being prepared. Wait for them before sending.");
      return false;
    }
    const inTurn = Boolean(activeRun) || turnStarting;
    // The first message holds its own key until the agent has started; a follow-up to it must not wait for that.
    const submissionKey = currentDraftKey, guardKey = inTurn ? `follow-up:${submissionKey}` : submissionKey;
    const submittedRevision = draftRevision.current;
    const typedText = command ?? draft;
    const content = command ?? (draft.trim() || (skillId ? `Use the ${skills.find((item) => item.id === skillId)?.name ?? "selected"} skill.` : ""));
    const filesToSend = command ? [] : attachmentState.current.value;
    const promptSkill = command ? undefined : skillId;
    if ((!content && filesToSend.length === 0) || (busy && !inTurn) || submissions.current.has(guardKey)) return false;
    // Only what no thumbnail could settle: a picture that could not be opened was refused when it was attached.
    const tooLarge = directRoute ? directAttachmentProblem(filesToSend.map((item) => ({ ...item, thumbnail: item.thumbnail ?? "unknown" }))) : undefined;
    if (tooLarge) { setNotice(tooLarge); return false; }
    if (inTurn) {
      // A read-only viewer would queue a prompt that can never be sent.
      if (api.isDesktop === false && api.remoteMode !== "control" && sendBlockReason) {
        setNotice(sendBlockReason);
        return false;
      }
      if (!sessionId) return false;
      const threadId = sessionId;
      const agent = harnesses.find((item) => item.id === session?.harnessId);
      /*
       * Settings › General › Follow-ups: steer sends the text into the running
       * turn when this agent can take it. Attachments, skills, commands and an
       * agent that cannot steer queue instead, quietly: for them that is the
       * expected path, not a failure.
       */
      const steerable = (followUp ?? settings?.followUpBehavior) === "steer" && Boolean(agent) && Boolean(activeRun)
        && !command && !content.startsWith("/") && filesToSend.length === 0 && !promptSkill
        && canSteerTurn({ harness: agent, session, status: harnessStatuses[threadId], mayControl: api.isDesktop !== false || api.remoteMode === "control" });
      // Clear first and hold the key, so a second Enter cannot send the same text twice.
      submissions.current.add(guardKey);
      if (!command) {
        setDraft("");
        setAttachments([]);
        setSkillId(undefined);
      }
      const clearedRevision = draftRevision.current;
      try {
        let steered = false;
        if (steerable) {
          try {
            await api.steerHarness(threadId, content);
            steered = true;
            void loadSession(threadId).catch(() => { /* The live stream carries it too. */ });
          } catch {
            setNotice(`${agent?.name ?? "This agent"} can't take messages mid-turn, so yours is queued and will send when this turn ends.`);
          }
        }
        if (!steered) {
          try {
            const state = await api.updateFollowUps(threadId, { type: "add", prompt: { content, attachments: filesToSend, ...(promptSkill ? { skillId: promptSkill } : {}) } });
            if (draftScopes.isCurrent(draftScope)) setFollowUps(state);
          } catch (error) {
            if (!command && draftScopes.isCurrent(draftScope) && draftRevision.current === clearedRevision) {
              setDraft(draft);
              setAttachments(filesToSend);
              setSkillId(promptSkill);
              setNotice(formatUserError(error));
            } else {
              // The composer has moved on, so the refused message goes where it can be found again.
              if (!command) keepInStash({ prompt: draft, attachments: filesToSend, ...(promptSkill ? { skillId: promptSkill } : {}) });
              setNotice(command ? formatUserError(error) : `The message was not queued and is in Stash. ${formatUserError(error)}`);
            }
            return false;
          }
        }
        // ⌘Enter: the message goes to this turn, and the composer moves to a new conversation.
        const targetProject = session?.projectId ?? projectId;
        if (continueToNew && targetProject && draftScopes.isCurrent(draftScope)) {
          try {
            const next = await api.createSession({
              projectId: targetProject,
              agentId,
              mode,
              ...(draftApproval ? { permissionProfile: draftApproval } : {}),
              title: "New conversation",
            });
            if (draftScopes.isCurrent(draftScope)) {
              // Anything typed while the message went out moves with the composer.
              const typed = draftRevision.current !== clearedRevision ? latestDraft.current.value : { prompt: "", attachments: [] };
              promotedDrafts.current.set(promptDraftKey(next.projectId, next.id), typed);
              draftRecovery.save(localStorage, submissionKey, { prompt: "", attachments: [] });
              showConversation(next);
            }
          } catch (error) {
            setNotice(`Your message was ${steered ? "sent" : "queued"}, but a new conversation could not start: ${formatUserError(error)}`);
          }
        }
        return true;
      } finally {
        submissions.current.delete(guardKey);
      }
    }
    if (sendBlockReason) {
      setNotice(sendBlockReason);
      return false;
    }
    submissions.current.add(submissionKey);
    setBusy(true);
    setNotice(undefined);
    // Where the composer is. A first message moves it to the conversation it creates.
    let shown = { projectId, sessionId, key: submissionKey };
    let ui = latest.current;
    let opened = false;
    let preparedThread = false;
    let accepted = false;
    /* The message has left the composer, so whatever is there now was typed after it. */
    let cleared = false;
    let clearedRevision: number | undefined;
    let submittedKey = submissionKey;
    const submitted: PromptDraft = { prompt: typedText, attachments: filesToSend, ...(promptSkill ? { skillId: promptSkill } : {}) };
    const stillHere = () => draftScopes.isCurrent(ui.draftScope);
    const recoverSubmission = (error: unknown, targetProjectId = projectId) => {
      const recovery = recoverFailedPrompt(localStorage, latestStashes.current, {
        prompt: typedText, attachments: filesToSend, skillId: promptSkill, projectId: targetProjectId,
      });
      latestStashes.current = recovery.entries;
      setPromptStashes(recovery.entries);
      const location = recovery.persisted ? "saved in Stash" : "kept temporarily in Stash until the app closes; local storage could not save it";
      ui.setNotice(`The message was not sent and was ${location}. Your new draft is unchanged. ${formatUserError(error)}`);
    };
    /* The person opened another conversation while this one was being set up. Its composer kept the text. */
    const leftBeforeSending = () => {
      if (cleared) returnText(draftPlaces(), shown.key, submitted);
      showToast({ key: `unsent:${submissionKey}`, tone: "info", title: "Message not sent", detail: "You opened another conversation before it could go. The text is still in its composer." });
    };
    // What failed goes back into the composer it left, wherever the person is now, or to Stash if that composer is in use.
    const giveBack = (error: unknown) => {
      const place = command ? undefined : changeDraft(draftPlaces(), shown.key, (now) =>
        now.prompt.trim() || now.attachments.length || now.skillId ? undefined : { ...now, ...submitted });
      if (place === "shown") ui.setNotice(formatUserError(error));
      else if (place === "saved") showToast({ key: `unsent:${shown.key}`, tone: "error", title: "Message not sent", detail: `It is back in its composer. ${formatUserError(error)}` });
      else recoverSubmission(error, shown.projectId);
    };
    /*
     * Starting the agent can take a while. The message leaves the composer
     * first, so what is typed meanwhile is the next one, and it is kept until
     * the agent has it in case Capsule closes before then.
     */
    const leaveComposer = () => {
      if (command) return;
      if (!opened) {
        // Drawn now: a refusal can arrive at once, and has to find the composer empty to give the message back.
        flushSync(() => {
          setDraft("");
          setAttachments([]);
          setSkillId(undefined);
        });
        clearedRevision = draftRevision.current;
      }
      cleared = true;
      submittedKey = shown.key;
      draftRecovery.save(localStorage, unsentKey(submittedKey), submitted);
      storageChanged();
    };
    try {
      if (sessionId) leaveComposer();
      if (historyWindow.detached) await returnToLatest();
      let currentSessionId = sessionId;
      let currentProjectId = projectId ?? projects[0]?.id;
      if (!currentProjectId) {
        const createdProject = await api.createProject({ name: "Inbox" });
        currentProjectId = createdProject.id;
      }
      if (!currentSessionId) {
        const created = await api.createSession({
          projectId: currentProjectId,
          agentId,
          mode,
          ...(draftApproval ? { permissionProfile: draftApproval } : {}),
          workspaceMode: git?.isRepo ? workspaceMode : "local",
          title: "New conversation",
          turnMode: draftTurnMode,
        });
        if (!draftScopes.isCurrent(draftScope)) { leftBeforeSending(); return false; }
        currentSessionId = created.id;
        /*
         * Open the new conversation now, not once the agent has started. The
         * message, the agent starting and Stop then show together, and the
         * turn's live frames, kept only for the conversation on screen, are
         * not dropped while the agent spawns. Its composer starts empty, or
         * with whatever was typed while the conversation was being created.
         */
        const key = promptDraftKey(created.projectId, created.id);
        promotedDrafts.current.set(key, draftRevision.current !== submittedRevision ? latestDraft.current.value : { prompt: "", attachments: [] });
        draftRecovery.save(localStorage, submissionKey, { prompt: "", attachments: [] });
        flushSync(() => showConversation(created));
        ui = latest.current;
        shown = { projectId: created.projectId, sessionId: created.id, key };
        opened = true;
        submissions.current.add(key);
        ui.setBusy(true);
      }
      if (!currentSessionId) return false;
      if (opened) leaveComposer();
      if (!stillHere()) { leftBeforeSending(); return false; }
      preparedThread = true;
      if (api.isDesktop === false) {
        // A paired browser names the model; the computer starts the agent with it when the message arrives.
        if (draftHarnessConfig.model) {
          await api.setSessionModel(currentSessionId, draftHarnessConfig.model, agentId);
          if (!opened && !stillHere()) { leftBeforeSending(); return false; }
          setDraftHarnessConfigs((current) => { const next = { ...current }; delete next[agentId]; return next; });
        }
      } else if (draftHarnessConfig.model || Object.keys(draftHarnessConfig.options).length) {
        await api.spawnHarness({ projectId: currentProjectId, sessionId: currentSessionId, harnessId: agentId,
          model: draftHarnessConfig.model, permissionProfile: draftApproval ?? projectSettings?.defaultPermission ?? settings?.defaultPermission });
        if (draftHarnessConfig.model) await api.setHarnessOption({ sessionId: currentSessionId, key: "model", value: draftHarnessConfig.model });
        for (const [id, value] of Object.entries(draftHarnessConfig.options)) await api.setHarnessConfig(currentSessionId, id, value);
        // A conversation this send opened keeps going if the person looks elsewhere.
        if (!opened && !stillHere()) { leftBeforeSending(); return false; }
        setDraftHarnessConfigs((current) => { const next = { ...current }; delete next[agentId]; return next; });
      }
      const optimisticId = `local-${Date.now()}`;
      ui.setMessages((current) => [
        ...current.filter((item) => !item.id.startsWith("local-")),
        {
          id: optimisticId,
          sessionId: currentSessionId,
          role: "user",
          content,
          attachments: filesToSend.length > 0 ? filesToSend : undefined,
          createdAt: new Date().toISOString(),
        },
      ]);
      setDelivering(currentSessionId);
      try {
        await api.sendMessage({
          sessionId: currentSessionId,
          content,
          agentId,
          mode,
          skillId: promptSkill,
          attachments: filesToSend,
        });
        accepted = true;
        if (draftScopes.isCurrent(draftScope) && draftRevision.current === clearedRevision) {
          setSkillId(undefined);
          // That was this send's own change, not the person typing a follow-up.
          clearedRevision = draftRevision.current;
        }
        let selectionChanged = false;
        if (stillHere()) {
          const next = continueToNew ? await api.createSession({
            projectId: currentProjectId,
            agentId,
            mode,
            ...(draftApproval ? { permissionProfile: draftApproval } : {}),
            title: "New conversation",
          }) : undefined;
          if (stillHere()) {
            selectionChanged = Boolean(next) || shown.projectId !== currentProjectId || shown.sessionId !== currentSessionId;
            if (selectionChanged) {
              // Promote any follow-up typed during creation or sending with its
              // new thread. Keep an in-memory handoff if storage is unavailable.
              const targetKey = promptDraftKey(currentProjectId, next?.id ?? currentSessionId);
              const followup = latestDraft.current.key === shown.key
                && draftRevision.current !== clearedRevision ? latestDraft.current.value : { prompt: "", attachments: [] };
              promotedDrafts.current.set(targetKey, followup);
              draftRecovery.save(localStorage, targetKey, followup);
              draftRecovery.save(localStorage, shown.key, { prompt: "", attachments: [] });
            }
            setProjectId(currentProjectId);
            setSessionId(next?.id ?? currentSessionId);
            if (!next && currentSessionId === shown.sessionId) await latest.current.loadSession(currentSessionId);
          }
        }
        // The new selection's effect owns its refresh. The old selection's
        // refresh can otherwise auto-select the first thread over the new one.
        if (!selectionChanged) await latest.current.refresh();
        return true;
      } catch (error) {
        if (!accepted) {
          ui.setMessages((current) => current.filter((item) => item.id !== optimisticId));
          if (opened || cleared) throw error;
          recoverSubmission(error, currentProjectId);
          return false;
        } else {
          if (stillHere()) {
            setProjectId(currentProjectId);
            setSessionId(currentSessionId);
          }
          ui.setNotice(`Your message was sent, but the view could not refresh: ${formatUserError(error)}`);
          return true;
        }
        throw error;
      }
    } catch (error) {
      if ((opened || cleared) && !accepted) giveBack(error);
      else if (!preparedThread && draftRevision.current !== submittedRevision) recoverSubmission(error);
      else ui.setNotice(formatUserError(error));
      return false;
    } finally {
      // The agent has it, or it is back where it came from.
      if (cleared) draftRecovery.save(localStorage, unsentKey(submittedKey), { prompt: "", attachments: [] });
      submissions.current.delete(submissionKey);
      submissions.current.delete(shown.key);
      setDelivering((current) => current === shown.sessionId ? undefined : current);
      setBusy(false);
      ui.setBusy(false);
    }
  }

  /* What is in the composer while a queued message is edited, when it differs from that message. */
  function unsavedQueuedEdit(): PromptDraft | undefined {
    if (!queuedEdit) return undefined;
    const { original } = queuedEdit;
    const same = draft === original.prompt && skillId === original.skillId && attachments.length === original.attachments.length
      && attachments.every((file, index) => file.path === original.attachments[index]!.path);
    return same ? undefined : { prompt: draft, attachments, ...(skillId ? { skillId } : {}) };
  }
  const removedWhileEditing = useRef<string | undefined>(undefined);
  function removeQueued(id: string) {
    removedWhileEditing.current = queuedEdit?.id === id ? id : undefined;
    void changeFollowUps({ type: "remove", id });
  }
  function moveQueued(id: string, direction: "up" | "down") {
    void changeFollowUps({ type: "move", id, direction });
  }
  function editQueued(id: string) {
    const item = queue.find((entry) => entry.id === id);
    if (!item || queuedEdit?.id === id) return;
    // A file still on its way would land in the queued message instead of the draft it was added to.
    if (attachmentReservations.get(currentDraftKey)) { setNotice("An attachment is still being added. Edit the queued message when it is ready."); return; }
    removedWhileEditing.current = undefined;
    const unsaved = unsavedQueuedEdit();
    if (unsaved && keepInStash(unsaved)) showToast({ key: "queued-edit", tone: "info", title: "Your other edit is in Stash", detail: "It was not saved to its queued message." });
    const original = { prompt: item.content, attachments: item.attachments, ...(item.skillId ? { skillId: item.skillId } : {}) };
    setQueuedEdit({ id, original, saved: queuedEdit?.saved ?? { prompt: draft, attachments, ...(skillId ? { skillId } : {}) } });
    setDraft(item.content);
    setAttachments(item.attachments);
    setSkillId(item.skillId);
  }
  function restoreDraft(value: PromptDraft) {
    setDraft(value.prompt);
    setAttachments(value.attachments);
    setSkillId(value.skillId);
  }
  function cancelQueuedEdit() {
    if (!queuedEdit) return;
    setQueuedEdit(undefined);
    restoreDraft(queuedEdit.saved);
  }
  function saveQueuedEdit(): Promise<boolean> {
    return flights.run(`queued-edit:${queuedEdit?.id}`, commitQueuedEdit);
  }
  async function commitQueuedEdit(): Promise<boolean> {
    if (!queuedEdit || !sessionId) return false;
    const revision = draftRevision.current;
    if (attachmentReservations.get(currentDraftKey)) {
      setNotice("Attachments are still being prepared. Wait for them before updating the message.");
      return false;
    }
    if (!draft.trim() && attachments.length === 0) {
      setNotice("A queued message needs text. Remove it from the queue instead.");
      return false;
    }
    try {
      setFollowUps(await api.updateFollowUps(sessionId, { type: "replace", id: queuedEdit.id, prompt: { content: draft, attachments, ...(skillId ? { skillId } : {}) } }));
    } catch (error) {
      setNotice(formatUserError(error));
      return false;
    }
    // More was typed while this saved: keep editing, with what was saved as the new starting point.
    if (draftRevision.current !== revision) {
      setQueuedEdit({ ...queuedEdit, original: { prompt: draft, attachments, ...(skillId ? { skillId } : {}) } });
      return true;
    }
    cancelQueuedEdit();
    return true;
  }
  /*
   * The prompt went out while it was open here. An untouched edit just ends;
   * a changed one stays in the composer as a new draft, and the draft it had
   * set aside goes to Stash rather than being lost.
   */
  useEffect(() => {
    if (!queuedEdit || queue.some((item) => item.id === queuedEdit.id)) return;
    setQueuedEdit(undefined);
    const unsaved = unsavedQueuedEdit();
    if (!unsaved) { restoreDraft(queuedEdit.saved); return; }
    if (removedWhileEditing.current === queuedEdit.id) {
      if (keepInStash(unsaved)) showToast({ key: "queued-edit", tone: "info", title: "Message removed", detail: "Your edit of it is in Stash." });
      restoreDraft(queuedEdit.saved);
      return;
    }
    keepInStash(queuedEdit.saved);
    setNotice("That queued message was sent before your edit was saved. Your edit is still in the composer as a new message.");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queue, queuedEdit]);
  function steerQueued(id: string): Promise<void> {
    return flights.run(`steer:${id}`, () => steerQueuedOnce(id));
  }
  async function steerQueuedOnce(id: string) {
    const item = queue.find((entry) => entry.id === id);
    if (!item || !sessionId) return;
    const following = queue[queue.indexOf(item) + 1]?.id;
    try {
      // Out of the queue first: a turn that ends meanwhile would send it as well.
      const taken = await api.updateFollowUps(sessionId, { type: "remove", id });
      if (draftScopes.isCurrent(draftScope)) setFollowUps(taken);
      try { await api.steerHarness(sessionId, item.content); }
      catch (error) {
        const { content, attachments: files, skillId: skill } = item;
        try {
          const back = await api.updateFollowUps(sessionId, { type: "add", prompt: { content, attachments: files, ...(skill ? { skillId: skill } : {}) }, ...(following ? { before: following } : {}) });
          if (draftScopes.isCurrent(draftScope)) setFollowUps(back);
        } catch { keepInStash({ prompt: content, attachments: files, ...(skill ? { skillId: skill } : {}) }); throw new Error(`The message was not sent and is in Stash. ${formatUserError(error)}`); }
        throw error;
      }
      await refresh();
      await loadSession(sessionId);
    } catch (error) {
      setNotice(formatUserError(error));
    }
  }

  async function createProject() {
    if (!newProjectName.trim()) return;
    try {
      const created = await api.createProject({ name: newProjectName.trim() });
      setNewProjectName("");
      setProjectId(created.id);
      await refresh();
    } catch (error) {
      showFailure("Could not create the project", error);
    }
  }

  function folderName(directory: string): string {
    return folderBasename(directory) || "Project";
  }

  /* A folder is one project: choosing one that has a project opens it rather than adding a second. */
  async function openFolderProject(directory: string, name = folderName(directory)) {
    const existing = projectForFolder(projects, directory);
    if (existing) selectProject(existing.id);
    else {
      const created = await api.createProject({ name, workingDirectory: directory });
      setProjectId(created.id);
    }
    setView("chat");
    setNotice(undefined);
    await refresh();
    if (existing) showToast({ key: `folder:${directory}`, tone: "info", title: `Opened “${existing.name}”`, detail: "That folder is already a project." });
  }

  async function openFolder() {
    try {
      const directory = await api.pickDirectory();
      if (directory) await openFolderProject(directory);
    } catch (error) {
      showFailure("Could not open the folder", error);
    }
  }

  async function pickProjectDirectory(id = projectId) {
    try {
      const directory = await api.pickDirectory();
      if (!directory) return;
      const target = id ?? projects[0]?.id;
      const current = projects.find((item) => item.id === target);
      if (!target || current?.name === "Inbox") {
        await openFolderProject(directory);
        return;
      }
      await api.updateProject(target, { workingDirectory: directory });
      // Its own page is where this was asked; anywhere else, it was to start working.
      if (view !== "project") setView("chat");
      setNotice(undefined);
      await refresh();
    } catch (error) {
      setNotice(formatUserError(error));
    }
  }

  async function pickFilesToMention() {
    try {
      const paths = await api.pickFiles() as string[] | undefined;
      if (!paths?.length) return;
      const first = paths[0];
      if (!first) return;
      let root = project?.workingDirectory;
      if (!root) {
        const parent = parentFolder(first);
        const target = projectId ?? projects[0]?.id;
        if (!target) {
          const created = await api.createProject({
            name: folderName(parent),
            workingDirectory: parent,
          });
          setProjectId(created.id);
        } else {
          await api.updateProject(target, { workingDirectory: parent });
        }
        root = parent;
        await refresh();
      }
      for (const absolute of paths) {
        mentionFile(fileMentionTarget(root, absolute));
      }
      setView("chat");
    } catch (error) {
      setNotice(formatUserError(error));
    }
  }

  async function attachFiles(paths: string[]) {
    const existing = new Set(attachmentState.current.value.map((item) => item.path));
    const unique = [...new Set(paths)].filter((path) => !existing.has(path));
    return prepareAttachments(unique.length, async () => unique);
  }

  const attachNotice = useRef<string | undefined>(undefined);
  /* When each file was added, so a slow one still lands in its place. */
  const attachmentTurn = useRef(0);
  const attachmentOrder = useRef(new Map<string, number>());
  /* A draft as it is now, whichever conversation is open. */
  const draftPlaces = (): DraftPlaces => ({
    shown: () => ({ key: latestDraft.current.key, value: { ...latestDraft.current.value, attachments: attachmentState.current.value } }),
    show: (value) => {
      const now = latestDraft.current.value;
      if (value.prompt !== now.prompt) latest.current.setDraft(value.prompt);
      if (value.attachments !== attachmentState.current.value) latest.current.setAttachments(value.attachments);
      if (value.skillId !== now.skillId) latest.current.setSkillId(value.skillId);
    },
    exists: (key) => key === promptDraftKey(projectId, undefined) || latest.current.sessions.some((item) => item.state === "active" && promptDraftKey(item.projectId, item.id) === key),
    read: (key) => draftRecovery.read(localStorage, key),
    save: (key, value) => draftRecovery.save(localStorage, key, value) !== "full",
    stash: (value) => void keepInStash(value),
  });

  /** Give back text a failed action took from this conversation's composer. Never over anything typed since. */
  function giveBackText(value: PromptDraft) {
    const place = returnText(draftPlaces(), currentDraftKey, value);
    if (place === "saved") showToast({ key: `returned:${currentDraftKey}`, tone: "info", title: "Your text was kept", detail: "It could not be used, so it is back in the conversation you wrote it in." });
    if (place === "stash") showToast({ key: `returned:${currentDraftKey}`, tone: "info", title: "Your text is in Stash", detail: "It could not be used, and the message box holds something else now." });
  }

  /** Put a prompt in this conversation's composer. Returns true when what was there went to Stash. */
  function takeBackPrompt(value: PromptDraft): boolean {
    let kept = false;
    const place = changeDraft(draftPlaces(), currentDraftKey, (now) => { kept = keepInStash(now); return { ...now, skillId: undefined, ...value }; });
    if (!place) keepInStash(value);
    return kept;
  }

  /** Replace words in this conversation's draft, if they are still there after a wait. */
  function replaceDraftText(at: number, typed: string, text: string): string | undefined {
    let next: string | undefined;
    const place = changeDraft(draftPlaces(), currentDraftKey, (value) => {
      next = replaceTyped(value.prompt, at, typed, text);
      return next === undefined ? undefined : { ...value, prompt: next };
    });
    return place && next;
  }

  /** Reserve slots before clipboard writes or validation can yield. */
  async function prepareAttachments(count: number, resolvePaths: () => Promise<string[]>, context?: MessageAttachment["context"]) {
    if (!count) return false;
    const owner = currentDraftKey, places = draftPlaces();
    const held = () => places.shown().key === owner ? places.shown().value : places.read(owner);
    const pending = attachmentReservations.get(owner) ?? 0;
    const over = held().attachments.length + pending + count - MAX_ATTACHMENTS;
    if (over > 0) {
      setNotice(tooManyAttachments(over));
      return false;
    }
    reserveAttachments(owner, count);
    const turn = ++attachmentTurn.current;
    try {
      const paths = await resolvePaths();
      if (!paths?.length) return false;
      for (const path of paths) attachmentOrder.current.set(path, turn);
      const files = paths.map((filePath) => ({ name: folderBasename(filePath) ?? filePath, path: filePath }));
      let validated: MessageAttachment[];
      let refused: string[] = [];
      try { validated = await api.validateAttachments(files); }
      catch (error) {
        if (files.length === 1) throw error;
        /* One of them cannot be attached. Ask again one at a time, so it does not cost the others. */
        const checks = await Promise.allSettled(files.map((file) => api.validateAttachments([file]) as Promise<MessageAttachment[]>));
        validated = checks.flatMap((check) => check.status === "fulfilled" ? check.value : []);
        refused = checks.flatMap((check) => check.status === "rejected" ? [formatUserError(check.reason)] : []);
        if (!validated.length) throw new Error(refused.join("\n"));
      }
      if (directRoute) {
        /* Say it while the file is being chosen, not when the message is sent. */
        const fits = held().attachments;
        validated = validated.filter((item) => {
          const problem = directAttachmentProblem([...fits, item]);
          if (problem) refused.push(problem); else fits.push(item);
          return !problem;
        });
        if (!validated.length) throw new Error(refused.join("\n"));
      }
      const added = validated.map((item) => context ? { ...item, context } : item);
      const place = changeDraft(places, owner, (value) => withFiles(value, added, attachmentOrder.current));
      if (!place) {
        const over = new Set([...held().attachments, ...added].map((item) => item.path)).size - MAX_ATTACHMENTS;
        throw new Error(over > 0 ? tooManyAttachments(over) : `${added.map((item) => item.name).join(", ")} could not be added to that conversation. Attach ${added.length === 1 ? "it" : "them"} again there.`);
      }
      if (place === "saved") showToast({ key: `attached:${owner}`, tone: "info", title: added.length === 1 ? "File added to the other conversation" : "Files added to the other conversation",
        detail: `${added.map((item) => item.name).join(", ")} ${added.length === 1 ? "is" : "are"} in the draft you left.` });
      // Only an earlier attachment problem is over; any other notice still stands.
      const earlier = attachNotice.current;
      attachNotice.current = refused.length ? refused.join("\n") : undefined;
      if (place === "shown") latest.current.setNotice((current) => attachNotice.current ?? (current === earlier ? undefined : current));
      else if (attachNotice.current) showToast({ key: `refused:${owner}`, tone: "error", title: "Some files were not attached", detail: attachNotice.current });
      return true;
    } catch (error) {
      attachNotice.current = formatUserError(error);
      if (places.shown().key === owner) latest.current.setNotice(attachNotice.current);
      else showToast({ key: `attached:${owner}`, tone: "error", title: "A file was not attached", detail: attachNotice.current });
      return false;
    } finally {
      reserveAttachments(owner, -count);
    }
  }

  /**
   * Attach whatever image the clipboard is holding.
   *
   * A pasted screenshot is bitmap data, not a file, so there is no path for
   * attachFiles to take. The main process writes it out and hands back one.
   * Returns false when the clipboard held no image, so the composer can let an
   * ordinary text paste through untouched.
   */
  async function attachImage(png: Uint8Array | Promise<Uint8Array>): Promise<boolean> {
    return prepareAttachments(1, async () => [await api.saveImageAttachment(await png)]);
  }

  async function attachClipboardImage(): Promise<boolean> {
    return prepareAttachments(1, async () => {
      const saved = (await api.saveClipboardImage()) as string | undefined;
      return saved ? [saved] : [];
    });
  }

  async function attachPastedText(text: string): Promise<boolean> {
    const accepted = await prepareAttachments(1, async () => [await api.saveTextAttachment(text)]);
    if (!accepted) {
      const recovery = recoverFailedPrompt(localStorage, latestStashes.current, { prompt: text, attachments: [], projectId });
      latestStashes.current = recovery.entries;
      setPromptStashes(recovery.entries);
      const message = `Pasted text could not be attached. It is ${recovery.persisted ? "saved" : "kept temporarily until the app closes"} in Stash; your draft is unchanged.`;
      if (latestDraft.current.key === currentDraftKey) latest.current.setNotice(message);
      else showToast({ key: "pasted-text", tone: "error", title: "Pasted text is in Stash", detail: message });
    }
    return accepted;
  }

  async function pickAttachments() {
    try {
      const paths = await api.pickFiles() as string[] | undefined;
      if (paths?.length) await attachFiles(paths);
    } catch (error) { setNotice(formatUserError(error)); }
  }

  async function attachContext(resolved: ResolvedContext): Promise<boolean> {
    return prepareAttachments(1, async () => [await api.saveTextAttachment(resolved.text, resolved.fileName)], resolved.context);
  }

  function removeAttachment(filePath: string) {
    setAttachments((current) => current.filter((item) => item.path !== filePath));
  }

  /* Keeps a draft in Stash when something else is about to take the composer. */
  function keepInStash(value: PromptDraft) {
    if (!value.prompt.trim() && !value.attachments.length && !value.skillId) return false;
    const recovery = recoverFailedPrompt(localStorage, latestStashes.current, { ...value, projectId });
    latestStashes.current = recovery.entries;
    setPromptStashes(recovery.entries);
    return true;
  }
  function setAsideDraft() {
    if (!keepInStash(latestDraft.current.value)) return false;
    setDraft("");
    setAttachments([]);
    setSkillId(undefined);
    return true;
  }

  function stashCurrentPrompt() {
    // The file would arrive in the emptied composer, apart from the text it belongs to.
    if (preparingAttachments > 0) { setNotice("An attachment is still being added. Stash the prompt when it is ready."); return; }
    if (promptStashes.length >= MAX_PROMPT_STASH_ENTRIES && (draft.trim() || attachments.length > 0 || skillId)) {
      setNotice(`The stash is full at ${MAX_PROMPT_STASH_ENTRIES} prompts. Restore or delete one, then stash this one.`);
      return;
    }
    try {
      const next = stashPrompt(localStorage, promptStashes, {
        prompt: draft,
        attachments,
        skillId,
        projectId,
      });
      if (next === promptStashes) {
        if (draft.trim() || attachments.length > 0 || skillId) setNotice("Could not save the prompt stash.");
        return;
      }
      setPromptStashes(next);
      setDraft("");
      setAttachments([]);
      setSkillId(undefined);
      toasts.show({ key: "stash", tone: "success", title: "Prompt stashed", detail: "Press ⌘S with an empty composer to open the stash." });
    } catch {
      setNotice("Could not save the prompt stash.");
    }
  }

  function restorePromptStash(id: string) {
    const entry = promptStashes.find((item) => item.id === id);
    if (!entry) return;
    const next = promptStashes.filter((item) => item.id !== id);
    try {
      writePromptStash(localStorage, next);
    } catch {
      // Keep the in-memory restore useful even if persistence is unavailable.
    }
    setPromptStashes(next);
    setDraft(entry.prompt);
    setAttachments(entry.attachments);
    setSkillId(entry.skillId);
    setNotice(undefined);
  }

  function deletePromptStash(id: string) {
    const next = promptStashes.filter((item) => item.id !== id);
    try {
      writePromptStash(localStorage, next);
    } catch {
      // The current session can still remove it even when storage is blocked.
    }
    setPromptStashes(next);
  }

  async function createProjectFromFolder() {
    try {
      const directory = await api.pickDirectory();
      if (!directory) return;
      await openFolderProject(directory, newProjectName.trim() || undefined);
      setNewProjectName("");
    } catch (error) {
      showFailure("Could not add the project", error);
    }
  }

  async function cloneRepository(input: CloneRepositoryInput, watched: () => boolean = () => true) {
    setNotice(undefined);
    const created = await api.cloneRepository(input) as Project;
    if (watched()) {
      setProjectId(created.id);
      setSessionId(undefined);
      setView("chat");
    }
    await refresh();
    return created;
  }

  async function applyFolderPatch(
    targetId: string,
    patch: { workingDirectory?: string; extraFolders: string[]; },
  ) {
    await api.updateProject(targetId, {
      workingDirectory: patch.workingDirectory ?? null,
      extraFolders: patch.extraFolders,
    });
    await refresh();
  }

  async function addProjectFolder(id = projectId) {
    try {
      const directory = await api.pickDirectory();
      if (!directory || !id) return;
      const current = projects.find((item) => item.id === id);
      if (!current || current.name === "Inbox") {
        await openFolderProject(directory);
        return;
      }
      await applyFolderPatch(id, addFolderToProject(current, directory));
      if (view !== "project") setView("chat");
    } catch (error) {
      setNotice(formatUserError(error));
    }
  }

  async function removeProjectFolder(path: string, id = projectId) {
    if (!id) return;
    const current = projects.find((item) => item.id === id);
    if (!current) return;
    await applyFolderPatch(id, removeFolderFromProject(current, path));
  }

  async function makePrimaryFolder(path: string, id = projectId) {
    if (!id) return;
    const current = projects.find((item) => item.id === id);
    if (!current) return;
    await applyFolderPatch(id, promoteProjectFolder(current, path));
  }

  /* Never rejects, like a conversation's rename: the old name stays and the reason is said. */
  async function renameProject(id: string, name: string) {
    const trimmed = name.trim();
    if (!trimmed) {
      setNotice("A project needs a name. It keeps its old one.");
      return false;
    }
    if (projects.find((item) => item.id === id)?.name === trimmed) return true;
    try {
      await api.updateProject(id, { name: trimmed });
    } catch (error) {
      setNotice(`Could not rename the project. ${formatUserError(error)}`);
      return false;
    }
    await refresh();
    return true;
  }

  function forgetDrafts(of: DraftOwner) {
    try { draftRecovery.forget(localStorage, of); }
    catch { /* Storage that cannot be read holds nothing to remove. */ }
  }

  function deleteProject(id: string) {
    const target = projects.find((item) => item.id === id);
    setConfirm({
      title: `Delete “${target?.name ?? "project"}”?`,
      detail: "Conversations, runs, and artifacts in this project are removed. The folder on disk is not deleted. Work saved for conversations that were set aside or paused is deleted too.",
      danger: true,
      confirmLabel: "Delete project",
      onConfirm: () => {
        setConfirm(undefined);
        void (async () => {
          try {
            await api.deleteProject(id);
          } catch (error) {
            showFailure(`Could not delete “${target?.name ?? "project"}”`, error);
            return;
          }
          forgetDrafts({ projectId: id });
          if (currentSelection.current.projectId === id) {
            setProjectId(undefined);
            // Its settings page would otherwise turn into another project's.
            setView((current) => current === "project" ? "chat" : current);
          }
          await refresh();
        })();
      },
    });
  }

  /* Never rejects: an empty title or a failed write is said, and the old title stays. */
  async function renameSession(id: string, title: string) {
    const trimmed = title.trim();
    if (!trimmed) {
      setNotice("A conversation needs a title. It keeps its old one.");
      return false;
    }
    if (sessions.find((item) => item.id === id)?.title === trimmed) return true;
    try {
      await api.renameSession(id, trimmed);
    } catch (error) {
      setNotice(`Could not rename the conversation. ${formatUserError(error)}`);
      return false;
    }
    await refresh();
    return true;
  }

  function deleteSession(id: string) {
    const target = sessions.find((item) => item.id === id);
    const remove = async () => {
      let outcome: SessionDeletion | undefined;
      try {
        outcome = await api.deleteSession(id);
      } catch (error) {
        showFailure(`Could not delete “${target?.title ?? "conversation"}”`, error);
        return;
      }
      forgetDrafts({ sessionIds: [id] });
      if (currentSelection.current.sessionId === id) setSessionId(selectionAfterLeaving(sidebarOrder(), sessions, id));
      const left = outcome?.kept ? { title: "The worktree folder is still there", detail: `${outcome.kept.path}. ${outcome.kept.reason}`, path: outcome.kept.path }
        : outcome?.localFiles?.folder ? { title: "Files that are not in Git were kept", detail: `They could not go to the Trash, so they are in ${outcome.localFiles.folder}.`, path: outcome.localFiles.folder } : undefined;
      if (left) toasts.show({ key: `delete:${id}`, title: left.title, detail: left.detail, timeoutMs: 0, action: { label: "Open folder", run: () => { void api.openPath(left.path).catch((error: unknown) => setNotice(formatUserError(error))); } } });
      await refresh();
    };
    const ask = (removal?: WorktreeRemoval, unread?: string) => {
      // Settings › General › Confirm before deleting. A project's deletion always asks: it takes every conversation with it.
      if (settings?.confirmDelete === false && !removalNeedsAsking(removal) && !unread) { void remove(); return; }
      setConfirm({
        title: `Delete “${target?.title ?? "conversation"}”?`,
        detail: [
          "Messages and runs in this conversation are removed.",
          ...(target?.workspaceMode === "worktree" ? ["Work saved when it was set aside or paused is deleted too."] : []),
          ...worktreeRemovalSentences(removal),
          ...(unread ? [`Its folder could not be checked. ${unread}`] : []),
        ].join(" "),
        danger: true,
        confirmLabel: "Delete",
        onConfirm: () => { setConfirm(undefined); void remove(); },
      });
    };
    if (target && target.workspaceMode !== "worktree") { ask(); return; }
    void api.inspectSessionRemoval(id).then((removal) => ask(removal), (error: unknown) => ask(undefined, formatUserError(error)));
  }

  async function archiveSession(id: string, confirmed = false) {
    // Settings › General › Confirm before archiving; off by default, since Archive offers Undo.
    if (settings?.confirmArchive && !confirmed) {
      const target = sessions.find((item) => item.id === id);
      setConfirm({
        title: `Archive “${target?.title ?? "conversation"}”?`,
        detail: "It leaves the sidebar. Search for its name to read it or restore it.",
        confirmLabel: "Archive",
        onConfirm: () => { setConfirm(undefined); void archiveSession(id, true); },
      });
      return;
    }
    if (archiving.current.has(id)) return;
    archiving.current.add(id);
    try {
      const archived = await api.archiveSession(id);
      const wasOpen = currentSelection.current.sessionId === id;
      const opened = wasOpen ? selectionAfterLeaving(sidebarOrder(), sessions, id) : undefined;
      if (wasOpen) setSessionId(opened);
      toasts.show({
        key: `archive:${id}`,
        title: `Archived “${archived.title}”`,
        action: { label: "Undo", undo: true, run: async () => {
          if (!(await restoreSession(id))) return;
          // Back to where they were, unless they have opened something else since.
          const here = currentSelection.current;
          if (wasOpen && here.sessionId === opened && here.projectId === archived.projectId) setSessionId(id);
        } },
      });
      await refresh();
    } catch (error) { setNotice(formatUserError(error)); }
    finally { archiving.current.delete(id); }
  }

  async function restoreSession(id: string): Promise<boolean> {
    if (restoring.current.has(id)) return false;
    restoring.current.add(id);
    try {
      await api.restoreSession(id);
      toasts.dismissKey(`archive:${id}`);
      await refresh();
      return true;
    } catch (error) { setNotice(formatUserError(error)); return false; }
    finally { restoring.current.delete(id); }
  }

  async function openTerminal() {
    if (!projectId) return;
    try {
      if (!project?.workingDirectory) {
        const directory = await api.pickDirectory();
        if (!directory) return;
        await api.updateProject(projectId, { workingDirectory: directory });
        await refresh();
      }
      await api.openTerminal(projectId, sessionId);
    } catch (error) {
      setNotice(formatUserError(error));
    }
  }

  async function initializeGit() {
    if (!projectId) return;
    if (await performGit(() => api.gitInit(projectId))) {
      toasts.show({ key: "git-init", tone: "success", title: "Git initialized", detail: "Create the first commit before using worktree conversations." });
    }
  }

  async function saveProjectActions(actions: ProjectAction[]) {
    if (!projectId) return { saved: false as const, error: "Select a project before saving an action." };
    try {
      const declared = project?.projectFile?.status === "ok" ? project.projectFile.file.actions : [];
      await api.updateProject(projectId, { actions: projectActionOverrides(declared, actions) });
      setNotice(undefined);
      await refresh();
      return { saved: true as const };
    } catch (error) {
      const message = formatUserError(error);
      setNotice(message);
      return { saved: false as const, error: message };
    }
  }

  /*
   * An action runs in the terminal dock, in a tab named after it, so its
   * output stays live and Control-C stops it. A paired viewer has no shell.
   */
  function runProjectAction(action: ProjectAction) {
    if (!project) return;
    if (api.isDesktop === false) {
      setNotice("Project actions run in the terminal on the computer running Capsule.");
      return;
    }
    rememberLastAction(project.id, action.id);
    requestTerminalCommand({ kind: "run", command: action.command, tab: { key: `${project.id}:${action.id}`, label: action.name } });
    setView("chat");
    setTerminalOpen(true);
    if (action.previewUrl && action.openPreview !== false) {
      setBrowserUrl(action.previewUrl);
      openInspector("browser");
    }
  }

  async function setWorkspaceMode(mode: WorkspaceMode) {
    const previous = workspaceMode;
    setWorkspaceModeState(mode);
    if (!sessionId) return;
    try {
      await api.setSessionWorkspaceMode(sessionId, mode);
      setNotice(undefined);
      await refresh();
    } catch (error) {
      setWorkspaceModeState(previous);
      setNotice(formatUserError(error));
    }
  }

  async function setWorktreeBase(ref: string) {
    if (!sessionId) return;
    try {
      await api.setSessionWorktreeBase(sessionId, ref);
      setNotice(undefined);
      await refresh();
    } catch (error) {
      setNotice(formatUserError(error));
    }
  }

  async function startPullRequestThread(input: Omit<StartPullRequestInput, "projectId">) {
    if (!projectId) throw new Error("Select a project first.");
    const targetProject = projectId;
    const started = await api.startPullRequestThread({ ...input, projectId: targetProject });
    promotedDrafts.current.set(promptDraftKey(targetProject, started.session.id), { prompt: started.draft, attachments: [] });
    setProjectId(targetProject);
    setSessionId(started.session.id);
    setView("chat");
    await refresh();
    return { detail: started.detail };
  }

  async function openPath(target: string) {
    try {
      await api.openPath(target);
    } catch (error) {
      showFailure("Could not open the folder", error);
    }
  }

  function mentionFile(relative: string) {
    setDraft((current) => `${current}${current && !current.endsWith(" ") ? " " : ""}@${relative} `);
    setMode((current) => (current === "chat" ? "code" : current));
  }

  async function spawnHarness(
    harnessId: string,
    prompt?: string,
    options?: { mode?: "persistent" | "oneshot"; },
  ) {
    if (!projectId) return;
    setBusy(true);
    setNotice(undefined);
    try {
      const result = await api.spawnHarness({
        projectId,
        harnessId,
        prompt,
        cwd: session?.workingDirectory ?? project?.workingDirectory,
        mode: options?.mode ?? "persistent",
        permissionProfile:
          session?.permissionProfile === "strict" ||
          session?.permissionProfile === "approve-all" ||
          session?.permissionProfile === "default"
            ? (session.permissionProfile as HarnessPermissionProfile)
            : projectSettings?.defaultPermission,
      });
      setSessionId(result.session.id);
      setAgentId(harnessId);
      setMode("code");
      setView("chat");
      if (result.usedSlashCommand === false && result.detail) setNotice(result.detail);
      await refresh();
    } catch (error) {
      setNotice(formatUserError(error));
    } finally {
      setBusy(false);
    }
  }

  async function dedicateHarness(harnessId: string) {
    if (!projectId) return;
    await api.dedicateHarness(projectId, harnessId);
    setAgentId(harnessId);
    setMode("code");
    await refresh();
  }

  async function undedicateHarness() {
    if (!projectId) return;
    await api.undedicateHarness(projectId);
    await refresh();
  }

  async function doctorHarness(harnessId: string) {
    try {
      const report = await api.doctorHarness(harnessId);
      setDoctors((current) => ({ ...current, [harnessId]: report }));
      const name = harnessDisplayName(harnesses, harnessId);
      // The full report, with each check's detail, is in the Agents view.
      if (report.ready) {
        setNotice((current) => current?.startsWith(`${name} still can't start`) ? undefined : current);
        showToast({ key: `doctor:${harnessId}`, tone: "success", title: `${name} is ready.` });
      } else {
        const failing = report.checks.find((item: { ok: boolean; label: string }) => !item.ok)?.label;
        setNotice(`${name} still can't start${failing ? `: ${failing}` : ""}. Open Agents to see the full check.`);
      }
    } catch (error) {
      setNotice(formatUserError(error));
    }
  }

  async function cancelHarness(id?: string) {
    const target = id ?? sessionId;
    if (!target) return;
    try {
      await api.cancelHarness(target);
      await refresh();
      await loadSession(target);
    } catch (error) { setNotice(formatUserError(error)); }
  }

  async function steerHarness() {
    if (!sessionId) return;
    const submission = steering.begin(steeringKey);
    if (!submission) return;
    renderSteering((version) => version + 1);
    let accepted = false;
    try {
      await api.steerHarness(sessionId, submission.text);
      accepted = true;
      await refresh();
      await loadSession(sessionId);
    } catch (error) {
      setNotice(accepted ? `Steering was sent, but the view could not refresh: ${formatUserError(error)}` : formatUserError(error));
    } finally {
      submission.finish(accepted);
      renderSteering((version) => version + 1);
    }
  }

  async function closeHarness(id?: string) {
    const target = id ?? sessionId;
    if (!target) return;
    try {
      await api.closeHarness(target);
      await refresh();
    } catch (error) { setNotice(formatUserError(error)); }
  }

  /*
   * Read a live harness's status into the cache and nothing else.
   *
   * refreshHarnessStatus also reloads the whole workspace, which is right for
   * a button press and far too much for "the composer would like to know which
   * models this agent offers".
   */
  async function loadHarnessStatus(id: string) {
    try {
      await readHarnessStatus(id);
    } catch {
      // A status we could not read means no model list, not a broken thread.
    }
  }

  async function readHarnessStatus(id: string, force = false) {
    const context = statusContext.current;
    const thread = context.sessions.find((item) => item.id === id);
    if (!thread) return;
    const project = context.projects.find((item) => item.id === thread.projectId);
    const changed = await statusCache.load(thread, project, () => api.harnessStatus(id), () => {
      const current = statusContext.current;
      const live = current.sessions.find((item) => item.id === id);
      return live ? harnessStatusIdentity(live, current.projects.find((item) => item.id === live.projectId)) : undefined;
    }, force);
    if (changed) renderStatus((value) => value + 1);
  }

  async function refreshHarnessStatus(id?: string) {
    const target = id ?? sessionId;
    if (!target) return;
    await readHarnessStatus(target, true);
    await refresh();
  }

  async function setHarnessOption(
    key: "model" | "permissions" | "cwd" | "mode" | "timeout",
    value: string,
    targetSessionId?: string,
  ) {
    const target = targetSessionId ?? sessionId;
    if (!target) return;
    try {
      if (api.isDesktop === false && key === "model") await api.setSessionModel(target, value);
      else await api.setHarnessOption({ sessionId: target, key, value });
      if (harnessStatuses[target]) {
        await refreshHarnessStatus(target);
      } else {
        await refresh();
      }
    } catch (error) { setNotice(formatUserError(error)); }
  }

  async function stopRun() {
    if (!activeRun || stoppingRuns.current.has(activeRun.id)) return;
    const runId = activeRun.id;
    stoppingRuns.current.add(runId);
    setStoppingRunIds([...stoppingRuns.current]);
    try {
      await api.stopRun(runId);
      await refresh();
    } catch (error) {
      const detail = formatUserError(error);
      // The agent may still be working; Force stop ends its process, which a stop could not.
      if (UNCONFIRMED_STOP.test(detail) && (api.isDesktop !== false || api.remoteMode === "control")) {
        showToast({
          key: `stop:${runId}`, tone: "error", timeoutMs: 0,
          title: "The agent hasn't confirmed it stopped.",
          detail: "It may still be working. Force stop ends it.",
          action: { label: "Force stop", run: () => forceStopRun(runId) },
        });
      } else setNotice(detail);
    }
    finally { stoppingRuns.current.delete(runId); setStoppingRunIds([...stoppingRuns.current]); }
  }

  async function forceStopRun(runId: string) {
    try {
      await api.forceStopRun(runId);
      await refresh();
    } catch (error) { setNotice(formatUserError(error)); }
  }

  /* Unpinning drops the thread's place among the pins, so Undo puts the order back too. */
  async function pinSession(id: string, pinned: boolean) {
    const target = sessions.find((item) => item.id === id);
    const before = sessions.filter((item) => item.projectId === target?.projectId && item.pinned)
      .sort((a, b) => (a.pinOrder ?? Number.MAX_SAFE_INTEGER) - (b.pinOrder ?? Number.MAX_SAFE_INTEGER)).map((item) => item.id);
    try {
      await api.pinSession(id, pinned);
    } catch (error) {
      setNotice(formatUserError(error));
      return;
    }
    if (!pinned && target?.pinned) {
      toasts.show({
        key: `unpin:${id}`,
        title: `Unpinned “${target.title}”`,
        action: { label: "Undo", undo: true, run: () => restorePin(id, target.projectId, before) },
      });
    } else toasts.dismissKey(`unpin:${id}`);
    await refresh();
  }

  async function restorePin(id: string, targetProjectId: string, before: readonly string[]) {
    try {
      await api.pinSession(id, true);
      const pinnedNow = (await api.listSessions(targetProjectId)).filter((item: Session) => item.pinned);
      const order = restoredPinOrder(before, pinnedNow);
      if (order.join() !== pinnedNow.map((item: Session) => item.id).join()) await api.reorderPinnedSessions(targetProjectId, order);
    } catch (error) {
      setNotice(formatUserError(error));
    }
    await refresh();
  }

  async function movePinnedSession(targetProjectId: string, sourceId: string, targetId: string) {
    const order = movePinned(sessions, targetProjectId, sourceId, targetId);
    if (!order) return;
    try {
      await api.reorderPinnedSessions(targetProjectId, order);
    } catch (error) {
      showFailure("Could not reorder the pinned conversations", error);
    }
    await refresh();
  }

  async function setPermissionProfile(profile: string) {
    if (!sessionId) return;
    try {
      await api.setPermissionProfile(sessionId, profile);
      await refresh();
    } catch (error) { setNotice(formatUserError(error)); }
  }

  async function sendAndContinue() {
    await send(true);
  }

  async function checkoutBranch(branch: string) {
    if (!projectId) return;
    await performGit(() => api.checkoutBranch(projectId, branch, sessionId));
  }

  function openInspector(tab?: InspectorTab) {
    if (tab) setInspectorTab(tab);
    setInspectorOpen(true);
    setView("chat");
  }

  async function setConfigValue(input: SetConfigValueInput): Promise<ConfigSnapshot> {
    const snapshot = await api.configSetValue({ ...input, projectId: input.projectId ?? projectId });
    configLoad.current++;
    setConfigView((current) => current && { ...current, snapshot });
    setSettings(snapshot.settings);
    applyAppearance(snapshot.settings, snapshot.themes);
    return snapshot;
  }

  async function updateSettings(patch: Partial<CapsuleSettings>) {
    const next = await api.updateSettings(patch) as CapsuleSettings;
    setSettings(next);
    applyAppearance(next);
    if (patch.defaultAgentId) setAgentId(patch.defaultAgentId);
    if (patch.defaultWorkspaceMode) setWorkspaceModeState(patch.defaultWorkspaceMode);
    return next;
  }

  const { favorites: favoriteModels, toggleFavorite: toggleFavoriteModel } = useFavoriteModels(settings, updateSettings, api.isDesktop !== false);

  async function actOnPlan() {
    if (await setTurnMode("act")) await send(false, ACT_ON_PLAN_PROMPT);
  }

  async function keepPlanning() {
    if (turnMode !== "plan" && !await setTurnMode("plan")) return;
    document.querySelector<HTMLTextAreaElement>(".composer textarea[aria-label='Message']")?.focus();
  }

  const lastGitFailure = useRef<string | undefined>(undefined);
  const gitFailure = useCallback((prefix = "") => lastGitFailure.current && `${prefix}${lastGitFailure.current}`, []);

  async function performGit(operation: () => Promise<GitStatus>): Promise<boolean> {
    lastGitFailure.current = undefined;
    if (!requests.isCurrent(scope)) return false;
    const current = requests.capture("git");
    try {
      const next = await operation();
      if (!current()) {
        // Status can be read while this waits for a hook or a remote, so the newer reading may still show the time before it.
        if (requests.isCurrent(scope)) void loadGit();
        return requests.isCurrent(scope);
      }
      setGit(next);
      setGitError(undefined);
      setNotice(undefined);
      return true;
    } catch (error) {
      lastGitFailure.current = formatUserError(error);
      if (requests.isCurrent(scope)) setNotice(lastGitFailure.current);
      return false;
    }
  }

  async function gitCommit(message: string, scope?: GitCommitScope) {
    return projectId ? performGit(() => api.gitCommit(projectId, message, sessionId, scope)) : false;
    }

  async function gitStage(relative: string) {
    if (projectId) await performGit(() => api.gitStage(projectId, relative, sessionId));
  }

  async function gitUnstage(relative: string) {
    if (projectId) await performGit(() => api.gitUnstage(projectId, relative, sessionId));
  }

  function gitDiscard(relative: string) {
    if (!projectId) return;
    setConfirm({
      ...discardWording(relative, git?.files?.find((file) => file.path === relative)?.code),
      danger: true,
      onConfirm: () => {
        setConfirm(undefined);
        void performGit(() => api.gitDiscard(projectId, relative, sessionId));
      },
    });
  }

  async function gitApplyHunk(apply: HunkApply) {
    if (!projectId) return;
    const current = requests.capture("git");
    const next = await api.gitApplyHunk(projectId, apply, sessionId);
    if (current()) setGit(next);
  }

  async function gitCreateBranch(branch: string) {
    return projectId ? performGit(() => api.gitCreateBranch(projectId, branch, sessionId)) : false;
  }

  async function gitPush(options?: { toDefaultBranch?: boolean; }) {
    return projectId ? performGit(() => api.gitPush(projectId, sessionId, options?.toDefaultBranch)) : false;
  }

  async function gitPull(mode: GitPullMode = "ff-only") {
    return projectId ? performGit(() => api.gitPull(projectId, sessionId, mode)) : false;
  }

  async function gitOperation(action: "continue" | "abort") {
    return projectId ? performGit(() => api.gitOperation(projectId, action, sessionId)) : false;
  }

  /** The action itself reports how it ended, so nothing is said here. */
  async function gitCancel() {
    return projectId ? await api.gitCancel(projectId, sessionId).catch(() => false) : false;
  }

  async function gitCreatePullRequest(input?: NewPullRequestInput) {
    return projectId ? performGit(() => api.gitCreatePullRequest(projectId, { ...input, sessionId })) : false;
  }

  async function gitMergePullRequest(shown: Pick<NonNullable<GitStatus["pullRequest"]>, "url" | "headCommit"> | undefined = git?.pullRequest) {
    if (projectId) await performGit(() => api.gitMergePullRequest(projectId, sessionId, shown?.url, shown?.headCommit));
  }

  async function gitMergePullRequestStack(action: GitPullRequestStackAction) {
    return projectId
      ? performGit(() => api.gitMergePullRequestStack(projectId, action, sessionId) as Promise<GitStatus>)
      : false;
  }

  async function gitRebasePullRequestStack(action: GitPullRequestStackAction) {
    return projectId
      ? performGit(() => api.gitRebasePullRequestStack(projectId, action, sessionId) as Promise<GitStatus>)
      : false;
  }

  const installSkill = useCallback(
    async (skill: Skill) => {
      const result = await api.installSkill(skill) as Skill;
      await refresh();
      return result;
    },
    [api, refresh],
  );

  const uninstallSkill = useCallback(
    async (skillId: string) => {
      await api.uninstallSkill(skillId);
      await refresh();
    },
    [api, refresh],
  );

  const resetSettingsSection = useCallback(
    async (section: string) => {
      await api.resetSettingsSection(section);
      await refresh();
    },
    [api, refresh],
  );

  const searchSkillCatalog = useCallback(
    async (query: string, refresh?: boolean) => {
      return await api.searchSkillCatalog(query, refresh) as SkillCatalogPage;
    },
    [api],
  );

  const fetchSkillDetail = useCallback(
    async (id: string) => {
      return await api.fetchSkillDetail(id) as string | undefined;
    },
    [api],
  );

  // The harness reports this as activity text; nothing else parses it.
  const contextUsage = useMemo(
    () => contextUsageFromEvents(events),
    [events],
  );

  const steps = useMemo(() => activityFromEvents(events, !activeRun || activeRun.status !== "running", {
    reasoning: projectSettings?.reasoningSummary,
  }), [events, activeRun?.status, projectSettings?.reasoningSummary]);

  /* ⌃Tab reads the latest list and selection, not the ones its key handler closed over. */
  /* ⌃Tab and ⌘1–9 follow the sidebar as drawn, so they reach what the person can see. */
  const openSidebarThread = (id: string | undefined) => {
    const next = sessions.find((item) => item.id === id && item.state === "active");
    if (!next) return;
    selectProject(next.projectId, next.id);
    setView("chat");
  };
  const openWaitingThread = async () => {
    const waiting = oldestWaitingSession(approvals, sessions);
    if (waiting) await openThread(waiting);
    else showToast({ key: "nothing-waiting", tone: "info", title: "Nothing is waiting on you" });
  };
  shellCommands.current = { createTask, openThread, openWaitingThread, openFolder, createProjectFromFolder, pickFilesToMention, openInspector };
  cycleSession.current = (step) => {
    const next = adjacentSession(sidebarOrder(), sessionId, step);
    if (next !== sessionId) openSidebarThread(next);
  };

  const commands = useCommandList(api, projectId);

  /*
   * What a key binding runs: a registry command, a Capsule command (put in
   * the composer as the `/` menu would), a project action by name, or a
   * profile, which starts a new conversation from it.
   */
  const runKeyAction = (action: string) => {
    const { namespace, name } = parseKeymapAction(action);
    if (namespace === "command") {
      if (!commands.list?.commands.some((command) => command.name === name)) {
        setNotice(`There is no /${name} command.`);
        return;
      }
      setView("chat");
      window.dispatchEvent(new CustomEvent(INSERT_COMMAND_EVENT, { detail: { text: `/${name} ` } }));
      return;
    }
    if (namespace === "profile") {
      if (!config?.profiles.some((profile) => profile.id === name)) {
        setNotice(`There is no profile named ${name}.`);
        return;
      }
      void startWithProfile(name);
      return;
    }
    if (namespace === "action") {
      const found = project?.actions?.find((item) => item.name === name || item.id === name);
      if (!project || !found) {
        setNotice(`This project has no action named ${name}.`);
        return;
      }
      runProjectAction(found);
      return;
    }
    const row = jumpCommandIndex(name);
    if (row !== undefined) {
      // The open model picker numbers its own rows; its handler takes the key there.
      if (!document.activeElement?.closest(".agent-model-picker")) openSidebarThread(sidebarOrder()[row]);
      return;
    }
    switch (name) {
      case "search-files":
        setFilePicker((open) => !open);
        break;
      case "search-in-files":
        setContentSearch((open) => !open);
        break;
      case "toggle-sidebar":
        setSidebarCollapsed((open) => !open);
        break;
      case "toggle-inspector":
        setInspectorOpen(!panelShowing(view, inspectorOpen));
        setView("chat");
        break;
      case "toggle-terminal":
        setTerminalOpen(!panelShowing(view, terminalOpen));
        setView("chat");
        break;
      case "next-terminal-tab":
        stepTerminalTab(document.activeElement, 1);
        break;
      case "previous-terminal-tab":
        stepTerminalTab(document.activeElement, -1);
        break;
      case "history-back":
        goBack();
        break;
      case "history-forward":
        goForward();
        break;
      case "find-in-thread":
        // In the browser pane, ⌘F finds on the page rather than in the thread.
        if (document.activeElement?.closest(".panel-browser-pane")) window.dispatchEvent(new CustomEvent(BROWSER_FIND_EVENT));
        else if (document.activeElement?.closest(".panel-file-tree-pane")) window.dispatchEvent(new CustomEvent(FILES_FIND_EVENT));
        else if (findInPane(document.activeElement)) break;
        else {
          // From elsewhere the key returns to an open find; from its field it closes it.
          const field = document.querySelector<HTMLInputElement>(".thread-find input");
          if (panelShowing(view, threadFind) && field && document.activeElement !== field) { field.focus(); field.select(); }
          else setThreadFind(!panelShowing(view, threadFind));
          setView("chat");
        }
        break;
      case "jump-to-prompt":
        setView("chat");
        setPromptJump((open) => !open);
        break;
      case "open-review":
      case "open-side-chat":
      case "open-browser": {
        const tab = name === "open-review" ? "changes" : name === "open-side-chat" ? "side" : "browser";
        // Pressed again on its own surface, the key closes the panel.
        if (panelShowing(view, inspectorOpen && inspectorTab === tab)) setInspectorOpen(false);
        else openInspector(tab);
        break;
      }
      case "stop-turn":
        if (!activeRun) setNotice("Nothing is running in this conversation.");
        else if (api.isDesktop === false && api.remoteMode !== "control") setNotice("This device can only read.");
        else void stopRun();
        break;
      case "focus-composer":
        setView("chat");
        requestAnimationFrame(() => document.querySelector<HTMLTextAreaElement>("textarea.composer-field")?.focus());
        break;
      case "next-conversation":
      case "previous-conversation":
        cycleSession.current(name === "next-conversation" ? 1 : -1);
        break;
      case "show-shortcuts":
        window.dispatchEvent(new CustomEvent(SHOW_SHORTCUTS_EVENT));
        break;
      case "cycle-favorite-model":
        window.dispatchEvent(new CustomEvent(CYCLE_FAVORITE_MODEL_EVENT));
        break;
      case "open-in-favorite":
        window.dispatchEvent(new CustomEvent(OPEN_IN_EVENT));
        break;
      case "dictation":
        window.dispatchEvent(new CustomEvent(TOGGLE_DICTATION_EVENT));
        break;
      case "open-mode":
      case "open-model":
      case "open-effort": {
        const reason = openComposerControl(name.slice("open-".length) as ComposerControl);
        if (reason) setNotice(reason);
        break;
      }
      case "clear-backdrop":
        void api.configSetValue({ key: "theme", value: clearedBackdrop(configView?.snapshot.themes.selection), scope: "user" }).catch((error: unknown) => setNotice(formatUserError(error)));
        break;
      default:
        // Commands owned below the workspace, such as triage and the closed panel, listen for this.
        window.dispatchEvent(new CustomEvent(KEY_COMMAND_EVENT, { detail: { id: name } }));
    }
  };
  const keyChordPending = useKeymap(keyBindings, runKeyAction);
  /* ⌃` shows the terminal from anywhere but a text field, where it types, and the terminal itself. */
  useEffect(() => {
    if (api.isDesktop === false) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || !event.ctrlKey || (event.key !== "`" && event.code !== "Backquote")) return;
      if (modalOpen() || event.target instanceof Element && event.target.closest("input, textarea, select, [contenteditable]")) return;
      event.preventDefault();
      setTerminalOpen(true);
      setView("chat");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [api]);

  /* An agent turned off in Agents is hidden from every list but that one, where it can be turned back on. */
  const agentOverrides = settings?.agentOverrides;
  const shownHarnesses = useMemo(() => harnesses.filter((item) => agentEnabled(agentOverrides, item.id)), [harnesses, agentOverrides]);
  const shownAgents = useMemo(() => agents.filter((item) => agentEnabled(agentOverrides, item.id)), [agents, agentOverrides]);

  const value = useMemo<WorkspaceValue>(
    () => ({
      api,
      commands,
      keyBindings,
      keyChordPending,
      view,
      setView,
      settingsTab,
      setSettingsTab,
      openAgents,
      resetSettingsSection,
      status,
      subsystems,
      projects,
      sessions,
      agents: shownAgents,
      skills,
      installSkill,
      uninstallSkill,
      searchSkillCatalog,
      fetchSkillDetail,
      aboutOpen,
      setAboutOpen,
      messages,
      historyLoad,
      hasOlderMessages: hasOlderMessages || transcript.olderEvicted,
      hasNewerMessages: transcript.hasNewer,
      returnToLatest,
      reloadThread,
      loadingOlder,
      loadOlderMessages,
      runs,
      events,
      eventLoad,
      artifacts,
      approvals,
      harnesses: shownHarnesses,
      allHarnesses: harnesses,
      harnessSessions,
      doctors,
      harnessStatuses,
      loadHarnessStatus,
      projectId,
      sessionId,
      agentId,
      mode,
      draft,
      attachments,
      preparingAttachments,
      attachPastedText,
      giveBackText,
      takeBackPrompt,
      replaceDraftText,
      promptStashes,
      busy,
      sendBlockReason,
      palette,
      paletteQuery,
      newProjectName,
      notice,
      setNotice,
      steerDraft,
      project,
      session,
      activeRun,
      pendingApproval,
      pendingApprovals,
      connected,
      steps,
      contextUsage,
      git,
      gitError,
      files,
      confirm,
      setConfirm,
      setProjectId: selectProject,
      setSessionId,
      canGoBack: navigationCanGoBack(navigation),
      canGoForward: navigationCanGoForward(navigation),
      goBack,
      goForward,
      setAgentId,
      setMode,
      setDraft,
      pickAttachments,
      attachClipboardImage,
      attachImage,
      attachFiles,
      attachContext,
      sendPrompt: (text: string) => send(false, text),
      removeAttachment,
      stashCurrentPrompt,
      setAsideDraft,
      turnStarting,
      restorePromptStash,
      deletePromptStash,
      setPalette,
      setPaletteQuery,
      setNewProjectName,
      setSteerDraft,
      steeringPending,
      refresh,
      loadSession,
      createTask,
      startWithProfile,
      send,
      sendFollowUp: (how: "steer" | "queue") => send(false, undefined, how),
      createProject,
      pickProjectDirectory,
      openFolder,
      pickFilesToMention,
      createProjectFromFolder,
      cloneRepository,
      addProjectFolder,
      removeProjectFolder,
      makePrimaryFolder,
      renameProject,
      deleteProject,
      renameSession,
      deleteSession,
      forgetDrafts,
      archiveSession: (id: string) => archiveSession(id),
      restoreSession,
      openTerminal,
      initializeGit,
      saveProjectActions,
      runProjectAction,
      workspaceMode,
      setWorkspaceMode,
      setWorktreeBase,
      startPullRequestThread,
      browserUrl,
      setBrowserUrl,
      projectRuns,
      openPath,
      mentionFile,
      spawnHarness,
      draftHarnessConfig,
      setDraftHarnessConfig,
      dedicateHarness,
      undedicateHarness,
      doctorHarness,
      cancelHarness,
      steerHarness,
      closeHarness,
      refreshHarnessStatus,
      setHarnessOption,
      ready,
      startupError,
      sidebarCollapsed,
      inspectorOpen,
      terminalOpen,
      setTerminalOpen,
      sidebarWidth,
      setSidebarCollapsed,
      setInspectorOpen,
      setSidebarWidth,
      toggleSidebar: () => setSidebarCollapsed((value) => !value),
      toggleInspector: () => setInspectorOpen((value) => !value),
      stopRun,
      forceStopRun,
      stoppingRunIds,
      skillId,
      setSkillId,
      filePicker,
      setFilePicker,
      pinSession,
      movePinnedSession,
      setPermissionProfile,
      draftApproval,
      setDraftApproval,
      sendAndContinue,
      resumeGoal: () => send(false, "/goal resume"),
      runAgentCommand: async (name, input = "") => {
        if (api.isDesktop === false) { setNotice("Agent commands can only be sent from the desktop app."); return false; }
        const commands = sessionId ? harnessStatuses[sessionId]?.parsed?.availableCommands : undefined;
        const agentName = harnessDisplayName(harnesses, session?.harnessId, "This agent");
        if (!session?.openclawSessionKey?.startsWith("direct:acp:")) {
          setNotice(`${agentName} runs through the Gateway here, which doesn't share the agent's commands with Capsule, so /${name} can't run from this menu.`); return false;
        }
        if (!commands?.some((command) => command.name === name)) {
          setNotice(`${agentName} doesn't offer /${name}. Type / to see the commands it does.`); return false;
        }
        if (input.length > 4000 || /[\r\n\0]/.test(input)) { setNotice("Command input must be one line of at most 4,000 characters."); return false; }
        return send(false, `/${name}${input.trim() ? ` ${input.trim()}` : ""}`);
      },
      checkoutBranch,
      inspectorTab,
      setInspectorTab,
      openFile: (path: string, root?: string) => {
        setRequestedFile({ path, root: root ?? session?.workingDirectory ?? project?.workingDirectory, projectId, sessionId });
        openInspector("files");
      },
      requestedFile,
      clearRequestedFile: () => setRequestedFile(undefined),
      openInspector,
      contentSearch,
      setContentSearch,
      queue,
      followUpsBlocked: followUps.blocked,
      followUpsHeld: followUps.held,
      releaseQueued: (id?: string) => { void changeFollowUps(id ? { type: "release", id } : { type: "release" }); },
      queuedEdit: queuedEdit ? { id: queuedEdit.id } : undefined,
      cancelQueuedEdit,
      saveQueuedEdit,
      removeQueued,
      moveQueued,
      editQueued,
      steerQueued,
      threadFind,
      setThreadFind,
      threadFindQuery,
      threadFindMessage,
      findInThread,
      promptJump,
      setPromptJump,
      showMessage,
      shownMessage,
      pendingResume,
      scheduleResume,
      cancelResume,
      retryPrompt,
      gitCommit,
      gitStage,
      gitUnstage,
      gitDiscard,
      gitApplyHunk,
      gitCreateBranch,
      gitPush,
      gitPull,
      gitCancel,
      gitOperation,
      gitFetch,
      reloadGit,
      fileRevision,
      gitFailure,
      gitCreatePullRequest,
      pullRequestForm,
      setPullRequestForm,
      gitMergePullRequest,
      gitMergePullRequestStack,
      gitRebasePullRequestStack,
      settings,
      updateSettings,
      turnMode,
      setTurnMode,
      actOnPlan,
      keepPlanning,
      favoriteModels,
      toggleFavoriteModel,
      config,
      configDiagnostics,
      projectSettings,
      setConfigValue,
    }),
    [
      turnMode,
      favoriteModels,
      api,
      commands,
      view,
      stoppingRunIds,
      status,
      subsystems,
      projects,
      sessions,
      shownAgents,
      skills,
      messages,
      historyLoad,
      transcript,
      hasOlderMessages,
      loadingOlder,
      returnToLatest,
      reloadThread,
      runs,
      events,
      eventLoad,
      artifacts,
      approvals,
      shownHarnesses,
      harnesses,
      harnessSessions,
      doctors,
      harnessStatuses,
      loadHarnessStatus,
      projectId,
      sessionId,
      agentId,
      mode,
      draft,
      attachments,
      promptStashes,
      preparingAttachments,
      requestedFile,
      busy,
      sendBlockReason,
      palette,
      paletteQuery,
      newProjectName,
      notice,
      setNotice,
      steerDraft,
      steeringPending,
      steeringVersion,
      project,
      session,
      activeRun,
      pendingApproval,
      pendingApprovals,
      connected,
      steps,
      git,
      gitError,
      files,
      confirm,
      ready,
      startupError,
      sidebarCollapsed,
      inspectorOpen,
      terminalOpen,
      settingsTab,
      aboutOpen,
      draftHarnessConfig,
      turnStarting,
      sidebarWidth,
      skillId,
      filePicker,
      contentSearch,
      queue,
      followUps.blocked,
      followUps.held,
      queuedEdit,
      threadFind,
      threadFindQuery,
      threadFindMessage,
      promptJump,
      pendingResume,
      navigation,
      inspectorTab,
      projectRuns,
      settings,
      configView,
      projectSettings,
      workspaceMode,
      browserUrl,
      refresh,
      loadSession,
      draftApproval,
      keyBindings,
      keyChordPending,
    ],
  );

  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>;
}
