import { IPC_CHANNELS, IPC_EVENTS } from "./ipc.js";

/**
 * What a paired client is allowed to do.
 *
 * A viewer reads: transcripts, diffs, run history, status. Everything that
 * changes the machine — sending a prompt, starting a shell, running a project
 * action, writing a file, picking a folder — is a separate scope, because a
 * peer holding "read" must not be one flag away from a remote shell.
 */
export type IpcScope = "read" | "control" | "write";

type ChannelName = keyof typeof IPC_CHANNELS;

/**
 * Every channel a read-only viewer may call. The list is explicit rather than
 * derived from a naming convention: `getDiagnostics` reads, `getSettings`
 * reads, and `checkForUpdates` reaches the network — a rule based on the word
 * "get" would have been wrong three ways.
 */
const READ_CHANNELS: ChannelName[] = [
  "listProjects",
  "listAgents",
  "listSkills",
  "listSkillFiles",
  "previewSkillFile",
  "listSessions",
  "listMessages",
  "listMessagePage",
  "messageImage",
  "toolPicture",
  "messageText",
  "readSharedBrowser",
  "getRun",
  "listRuns",
  "getFollowUps",
  "listRunPage",
  "listLatestRuns",
  "listRunEvents",
  "listRunEventPage",
  "listArtifacts",
  "listApprovals",
  // Counts the files a waiting command would delete. Runs nothing but `git status`, `git diff` and a listing.
  "approvalReach",
  "readFile",
  "previewFile",
  "listFiles",
  "listProjectActionRuns",
  "getStatus",
  "getSubsystemStatus",
  "getSettings",
  "getDiagnostics",
  // Settings files are read-only here: values, provenance and problems.
  "configGetEffective",
  "configGetDiagnostics",
  // Command names, descriptions and paths. Expanding one may run shell, so it is a write.
  "commandsList",
  // Unlike checkForUpdates, this only reports what is already known: no
  // network call, no check started, nothing downloaded.
  "updateStatus",
  "search",
  "searchContents",
  "searchFiles",
  "gitStatus",
  "gitDiff",
  "gitScopedDiff",
  "gitReviewTargets",
  // `git apply --check` only: it reports whether a hunk applies and writes nothing.
  "gitCheckHunks",
  "listPullRequests",
  "getPullRequest",
  // The title and description a new pull request would start with, from its own commits.
  "pullRequestStart",
  "getCommitDiff",
  "listLocalServers",
  "listHarnesses",
  "harnessStatus",
  // Token counts and the names of the files the agent read on its own; never what is in them.
  "contextBreakdown",
  "listHarnessSessions",
  "processMetrics",
  "processHistory",
  "hostState",
  "sourceControlTools",
  "usageSummary",
  // Cached native observations only: no spawn, refresh request or provider I/O.
  "providerUsage",
  "turnDiff",
  "redoPoint",
  "forkBranches",
  // A summary built from the thread's own messages: nothing a reader cannot already read.
  "handoffDraft",
  // Which side chat, if any, sits beside a thread; its messages are read like any other thread's.
  "getSideChat",
  // Reads the worktree and the project folder; writes only Git objects, never a ref or a file.
  "worktreeApplyStatus",
  // The thread's messages, turns and tool activity as one document: nothing a
  // reader of the thread cannot already read.
  "threadMarkdown",
  // Best-of-N reads: the groups, one group's comparison (git diffs of each worktree).
  "listThreadGroups",
  "compareThreadGroup",
  // A project's notes and a team's board: words a reader already sees in the conversations they came from.
  "listProjectNotes",
  "listTeams",
  "listChannels",
  "readChannel",
  "readChannelThread",
  "channelPicture",
  "readTaskReport",
  "rendererReady",
  "windowBackground",
  // Names and icons of installed apps the system reports; opening one is a write.
  "listOpenInApps",
  // Local refs and the FETCH_HEAD time only; never fetches.
  "listWorktreeBases",
];

const READ_SET = new Set<string>(READ_CHANNELS);

// Paired conversation control is not desktop administration or a generic shell.
export const CONTROL_CHANNELS = [
  // A side chat is a conversation nobody has to keep. Ending one can delete nothing else.
  "startSideChat", "endSideChat", "clearSessionGoal",
  "createSession", "sendMessage", "stopRun", "resolveApproval", "answerAgentQuestion",
  // Stop for an agent that ignores Stop: it ends that turn's agent, and only a turn that is running.
  "forceStopRun",
  // Queueing a follow-up is sending one later; it belongs with sendMessage.
  "updateFollowUps",
  // Plan or Act decides how the next message is sent, so it travels with sendMessage.
  "setSessionTurnMode",
  // Tidying the thread list. Reversible, and never deleting: delete stays on the computer.
  "renameSession", "archiveSession", "restoreSession", "pinSession",
  // Read, unread, settle, snooze and wake: the same tidying, and each has its way back.
  "triageSession",
  // The models an installed agent offers, and which one the next turn uses. Permissions and other agent settings stay on the computer.
  "discoverHarness", "setSessionModel",
  // Text for the turn that is running: sendMessage for an agent already at work.
  "steerHarness",
  // What the agent changed, committed and pushed. Never a discard, a pull, a branch change or a force push.
  "gitCommit", "gitPush",
  // Talk in a channel. remoteControlArgs lets through what a person says and does there, and none of its settings or agents.
  "updateChannel",
  // A phone's own file, into a folder Capsule owns; it never names a path here.
  "uploadAttachment",
] satisfies ChannelName[];
const CONTROL_SET = new Set<string>(CONTROL_CHANNELS);

/** The scope a channel needs. Anything not named above is a write. */
export function scopeForChannel(channel: string): IpcScope {
  return READ_SET.has(channel) ? "read" : "write";
}

/** Whether a client holding these scopes may call this channel. */
export function isChannelAllowed(channel: string, scopes: readonly IpcScope[]): boolean {
  if (!Object.hasOwn(IPC_CHANNELS, channel)) return false;
  const required = scopeForChannel(channel);
  return required === "read"
    ? scopes.includes("read") || scopes.includes("control") || scopes.includes("write")
    : scopes.includes("write") || (scopes.includes("control") && CONTROL_SET.has(channel));
}

/*
 * Events that stay on this machine. No paired scope can start a shell, so a
 * shell's output has no business on the wire: a read-only viewer would see
 * whatever the user prints, credentials included.
 */
const LOCAL_ONLY_EVENTS = new Set<string>([
  IPC_EVENTS.terminalData, IPC_EVENTS.terminalExit,
  // What the person is saying, before they decide to keep it.
  IPC_EVENTS.dictation,
]);

/** Whether an event may be forwarded to a paired device. */
export function isRemoteEvent(event: string): boolean {
  return !LOCAL_ONLY_EVENTS.has(event);
}
