import { contextBridge, ipcRenderer, webUtils } from "electron";
import {
  IPC_CHANNELS,
  IPC_EVENTS,
  MENU_BAR_ARGUMENT,
  MENU_BAR_CHANNELS,
  QUICK_TASK_ARGUMENT,
  QUICK_TASK_CHANNELS,
  type FilePreview,
  type MenuBarApi,
  type MenuBarModel,
  type OpenInCatalog,
  type MessagePage,
  type PopupMenuRequest,
  type ProviderUsageSnapshot,
  type QuickTaskApi,
  type QuickTaskGiven,
  type QuickTaskModel,
  type QuickTaskShortcut,
  type StorageUse,
  type ToolStatus,
} from "@capsule/shared";

/*
 * One native listener per event channel, fanned out here. Each panel that
 * watches state subscribes on its own; registering each one with ipcRenderer
 * would pass Node's listener warning as soon as there are more than ten.
 */
const subscribers = new Map<string, Set<(payload: unknown) => void>>();
function subscribe(name: string, handler: (payload: unknown) => void): () => void {
  let handlers = subscribers.get(name);
  if (!handlers) {
    const set = new Set<(payload: unknown) => void>();
    handlers = set;
    subscribers.set(name, set);
    ipcRenderer.on(name, (_event, payload: unknown) => {
      // A handler that unsubscribes others mid-delivery must not skip or repeat any.
      for (const each of [...set]) each(payload);
    });
  }
  handlers.add(handler);
  return () => { handlers.delete(handler); };
}

const api = {
  isDesktop: true,
  /* Resolved once at preload time so path display can abbreviate the home
     directory without an IPC round trip on every render. */
  homeDir: process.argv.find((arg) => arg.startsWith("--capsule-home="))?.slice("--capsule-home=".length) ?? "",
  platform: process.platform,
  getPathForFile: (file: File): string => webUtils.getPathForFile(file),
  listProjects: () => ipcRenderer.invoke(IPC_CHANNELS.listProjects),
  createProject: (input: unknown) => ipcRenderer.invoke(IPC_CHANNELS.createProject, input),
  startProject: (name: string) => ipcRenderer.invoke(IPC_CHANNELS.startProject, name),
  cloneRepository: (input: unknown) => ipcRenderer.invoke(IPC_CHANNELS.cloneRepository, input),
  cancelClone: (id: string): Promise<boolean> => ipcRenderer.invoke(IPC_CHANNELS.cancelClone, id),
  listAgents: () => ipcRenderer.invoke(IPC_CHANNELS.listAgents),
  listSkills: (projectId?: string, sessionId?: string) => ipcRenderer.invoke(IPC_CHANNELS.listSkills, projectId, sessionId),
  listSkillFiles: (skillId: string, relative = ".", projectId?: string, sessionId?: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.listSkillFiles, skillId, relative, projectId, sessionId),
  previewSkillFile: (skillId: string, relative: string, projectId?: string, sessionId?: string): Promise<FilePreview> =>
    ipcRenderer.invoke(IPC_CHANNELS.previewSkillFile, skillId, relative, projectId, sessionId),
  installSkill: (skill: unknown) => ipcRenderer.invoke(IPC_CHANNELS.installSkill, skill),
  uninstallSkill: (skillId: string) => ipcRenderer.invoke(IPC_CHANNELS.uninstallSkill, skillId),
  searchSkillCatalog: (query: string, refresh?: boolean): Promise<import("@capsule/shared").SkillCatalogPage> =>
    ipcRenderer.invoke(IPC_CHANNELS.searchSkillCatalog, query, refresh),
  resetSettingsSection: (section: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.resetSettingsSection, section),
  checkForUpdates: () => ipcRenderer.invoke(IPC_CHANNELS.checkForUpdates),
  updateStatus: () => ipcRenderer.invoke(IPC_CHANNELS.updateStatus),
  downloadUpdate: () => ipcRenderer.invoke(IPC_CHANNELS.downloadUpdate),
  /** Now, or once agents finish. `false` stops waiting. */
  installUpdate: (when?: false | "now") => ipcRenderer.invoke(IPC_CHANNELS.installUpdate, when),
  testNotification: (): Promise<boolean> => ipcRenderer.invoke(IPC_CHANNELS.testNotification),
  quickTaskShortcut: (): Promise<QuickTaskShortcut> => ipcRenderer.invoke(IPC_CHANNELS.quickTaskShortcut),
  openQuickTask: (): Promise<void> => ipcRenderer.invoke(IPC_CHANNELS.openQuickTask),
  openNotificationSettings: (): Promise<void> => ipcRenderer.invoke(IPC_CHANNELS.openNotificationSettings),
  screenReader: (): Promise<boolean> => ipcRenderer.invoke(IPC_CHANNELS.screenReader),
  storageUse: (): Promise<StorageUse> => ipcRenderer.invoke(IPC_CHANNELS.storageUse),
  compactStorage: (): Promise<void> => ipcRenderer.invoke(IPC_CHANNELS.compactStorage),
  clearToolOutput: (idleDays: number): Promise<{ steps: number }> => ipcRenderer.invoke(IPC_CHANNELS.clearToolOutput, idleDays),
  processMetrics: () => ipcRenderer.invoke(IPC_CHANNELS.processMetrics),
  hostState: () => ipcRenderer.invoke(IPC_CHANNELS.hostState),
  sourceControlTools: (): Promise<ToolStatus[]> => ipcRenderer.invoke(IPC_CHANNELS.sourceControlTools),
  usageSummary: (days: number) => ipcRenderer.invoke(IPC_CHANNELS.usageSummary, days),
  providerUsage: (): Promise<ProviderUsageSnapshot> => ipcRenderer.invoke(IPC_CHANNELS.providerUsage),
  turnDiff: (runId: string, options?: import("@capsule/shared").TurnDiffOptions): Promise<import("@capsule/shared").TurnDiffResult> => ipcRenderer.invoke(IPC_CHANNELS.turnDiff, runId, options),
  rewindSession: (sessionId: string, messageId: string, options?: { restoreFiles?: boolean }): Promise<import("@capsule/shared").RestoreResult> => ipcRenderer.invoke(IPC_CHANNELS.rewindSession, sessionId, messageId, options),
  restoreToTurn: (request: import("@capsule/shared").RestoreRequest): Promise<import("@capsule/shared").RestoreResult> => ipcRenderer.invoke(IPC_CHANNELS.restoreToTurn, request),
  redoRestore: (sessionId: string): Promise<import("@capsule/shared").RestoreResult> => ipcRenderer.invoke(IPC_CHANNELS.redoRestore, sessionId),
  redoPoint: (sessionId: string): Promise<import("@capsule/shared").RedoPoint | null> => ipcRenderer.invoke(IPC_CHANNELS.redoPoint, sessionId),
  compareCheckpoint: (runId: string, options?: import("@capsule/shared").TurnDiffOptions): Promise<import("@capsule/shared").TurnDiffResult> => ipcRenderer.invoke(IPC_CHANNELS.compareCheckpoint, runId, options),
  forkSession: (input: import("@capsule/shared").ForkSessionInput): Promise<import("@capsule/shared").Session> => ipcRenderer.invoke(IPC_CHANNELS.forkSession, input),
  forkBranches: (sessionId: string): Promise<import("@capsule/shared").ForkBranchGroup[]> => ipcRenderer.invoke(IPC_CHANNELS.forkBranches, sessionId),
  listImportableSessions: (projectId: string): Promise<import("@capsule/shared").ImportListing> => ipcRenderer.invoke(IPC_CHANNELS.listImportableSessions, projectId),
  importSession: (input: import("@capsule/shared").ImportSessionInput): Promise<import("@capsule/shared").Session> => ipcRenderer.invoke(IPC_CHANNELS.importSession, input),
  /** Asks where to keep the file. Nothing when the person chose no place. */
  saveConversation: (sessionId: string): Promise<{ name: string; missing: number; work: boolean } | undefined> => ipcRenderer.invoke(IPC_CHANNELS.saveConversation, sessionId),
  /** Asks for the file. Nothing when the person chose none. */
  openConversation: (projectId: string): Promise<import("@capsule/shared").Session | undefined> => ipcRenderer.invoke(IPC_CHANNELS.openConversation, projectId),
  suggestProjects: (): Promise<import("@capsule/shared").SuggestedProject[]> => ipcRenderer.invoke(IPC_CHANNELS.suggestProjects),
  getSideChat: (sessionId: string): Promise<import("@capsule/shared").Session | undefined> => ipcRenderer.invoke(IPC_CHANNELS.getSideChat, sessionId),
  startSideChat: (sessionId: string): Promise<import("@capsule/shared").Session> => ipcRenderer.invoke(IPC_CHANNELS.startSideChat, sessionId),
  clearSessionGoal: (sessionId: string): Promise<void> => ipcRenderer.invoke(IPC_CHANNELS.clearSessionGoal, sessionId),
  endSideChat: (sideChatId: string): Promise<void> => ipcRenderer.invoke(IPC_CHANNELS.endSideChat, sideChatId),
  handoffDraft: (sessionId: string): Promise<{ summary: string }> => ipcRenderer.invoke(IPC_CHANNELS.handoffDraft, sessionId),
  handoffSession: (input: import("@capsule/shared").HandoffInput): Promise<import("@capsule/shared").Session> => ipcRenderer.invoke(IPC_CHANNELS.handoffSession, input),
  worktreeApplyStatus: (sessionId: string): Promise<import("@capsule/shared").WorktreeApplyStatus> => ipcRenderer.invoke(IPC_CHANNELS.worktreeApplyStatus, sessionId),
  applyWorktreeToLocal: (sessionId: string): Promise<import("@capsule/shared").ApplyResult> => ipcRenderer.invoke(IPC_CHANNELS.applyWorktreeToLocal, sessionId),
  undoApplyToLocal: (sessionId: string, undoRef: string): Promise<{ ok: boolean; detail: string; files: string[] }> => ipcRenderer.invoke(IPC_CHANNELS.undoApplyToLocal, sessionId, undoRef),
  getFollowUps: (sessionId: string): Promise<import("@capsule/shared").FollowUps> => ipcRenderer.invoke(IPC_CHANNELS.getFollowUps, sessionId),
  updateFollowUps: (sessionId: string, op: import("@capsule/shared").FollowUpOp): Promise<import("@capsule/shared").FollowUps> => ipcRenderer.invoke(IPC_CHANNELS.updateFollowUps, sessionId, op),
  createBoardCard: (input: import("@capsule/shared").CreateBoardCardInput): Promise<import("@capsule/shared").Session> => ipcRenderer.invoke(IPC_CHANNELS.createBoardCard, input),
  updateBoardCard: (sessionId: string, op: import("@capsule/shared").BoardCardOp): Promise<import("@capsule/shared").Session> => ipcRenderer.invoke(IPC_CHANNELS.updateBoardCard, sessionId, op),
  fetchSkillDetail: (id: string): Promise<string | undefined> => ipcRenderer.invoke(IPC_CHANNELS.fetchSkillDetail, id),
  startBestOfN: (input: import("@capsule/shared").StartBestOfNInput): Promise<import("@capsule/shared").StartBestOfNResult> => ipcRenderer.invoke(IPC_CHANNELS.startBestOfN, input),
  listProjectNotes: (projectId: string): Promise<import("@capsule/shared").ProjectNote[]> => ipcRenderer.invoke(IPC_CHANNELS.listProjectNotes, projectId),
  updateProjectNotes: (projectId: string, op: import("@capsule/shared").ProjectNoteOp): Promise<import("@capsule/shared").ProjectNote[]> => ipcRenderer.invoke(IPC_CHANNELS.updateProjectNotes, projectId, op),
  listTeams: (): Promise<import("@capsule/shared").TeamView[]> => ipcRenderer.invoke(IPC_CHANNELS.listTeams),
  startTeam: (input: import("@capsule/shared").StartTeamInput): Promise<import("@capsule/shared").TeamView> => ipcRenderer.invoke(IPC_CHANNELS.startTeam, input),
  listChannels: (): Promise<import("@capsule/shared").ChannelView[]> => ipcRenderer.invoke(IPC_CHANNELS.listChannels),
  readChannel: (id: string, limit?: number): Promise<import("@capsule/shared").ChannelPage> => ipcRenderer.invoke(IPC_CHANNELS.readChannel, id, limit),
  readChannelThread: (id: string, root: number): Promise<import("@capsule/shared").TeamMessage[]> => ipcRenderer.invoke(IPC_CHANNELS.readChannelThread, id, root),
  channelPicture: (id: string, seq: number, index: number, full?: boolean): Promise<string | undefined> => ipcRenderer.invoke(IPC_CHANNELS.channelPicture, id, seq, index, full),
  readTaskReport: (id: string, seq: number): Promise<import("@capsule/shared").TaskReport> => ipcRenderer.invoke(IPC_CHANNELS.readTaskReport, id, seq),
  createChannel: (input: import("@capsule/shared").CreateChannelInput): Promise<import("@capsule/shared").ChannelView> => ipcRenderer.invoke(IPC_CHANNELS.createChannel, input),
  updateChannel: (id: string, op: import("@capsule/shared").ChannelOp): Promise<import("@capsule/shared").ChannelView> => ipcRenderer.invoke(IPC_CHANNELS.updateChannel, id, op),
  deleteChannel: (id: string): Promise<void> => ipcRenderer.invoke(IPC_CHANNELS.deleteChannel, id),
  updateTeam: (teamId: string, op: import("@capsule/shared").TeamOp): Promise<import("@capsule/shared").TeamView> => ipcRenderer.invoke(IPC_CHANNELS.updateTeam, teamId, op),
  startSecondOpinion: (input: import("@capsule/shared").SecondOpinionInput): Promise<import("@capsule/shared").Session> => ipcRenderer.invoke(IPC_CHANNELS.startSecondOpinion, input),
  returnSecondOpinion: (sessionId: string): Promise<import("@capsule/shared").Session> => ipcRenderer.invoke(IPC_CHANNELS.returnSecondOpinion, sessionId),
  listThreadGroups: (): Promise<import("@capsule/shared").ThreadGroup[]> => ipcRenderer.invoke(IPC_CHANNELS.listThreadGroups),
  compareThreadGroup: (groupId: string): Promise<import("@capsule/shared").GroupComparison> => ipcRenderer.invoke(IPC_CHANNELS.compareThreadGroup, groupId),
  keepCandidate: (groupId: string, sessionId: string): Promise<import("@capsule/shared").ApplyResult> => ipcRenderer.invoke(IPC_CHANNELS.keepCandidate, groupId, sessionId),
  setAsideCandidates: (groupId: string): Promise<{ archived: string[]; failed: Array<{ sessionId: string; reason: string }> }> => ipcRenderer.invoke(IPC_CHANNELS.setAsideCandidates, groupId),
  listWorktreeBases: (projectId: string): Promise<import("@capsule/shared").WorktreeBases> =>
    ipcRenderer.invoke(IPC_CHANNELS.listWorktreeBases, projectId),
  setSessionWorktreeBase: (sessionId: string, ref: string): Promise<import("@capsule/shared").Session> =>
    ipcRenderer.invoke(IPC_CHANNELS.setSessionWorktreeBase, sessionId, ref),
  startPullRequestThread: (input: import("@capsule/shared").StartPullRequestInput): Promise<{ session: import("@capsule/shared").Session; draft: string; detail: string }> =>
    ipcRenderer.invoke(IPC_CHANNELS.startPullRequestThread, input),
  listSessions: (projectId?: string) => ipcRenderer.invoke(IPC_CHANNELS.listSessions, projectId),
  createSession: (input: unknown) => ipcRenderer.invoke(IPC_CHANNELS.createSession, input),
  setSessionWorkspaceMode: (id: string, mode: "local" | "worktree") =>
    ipcRenderer.invoke(IPC_CHANNELS.setSessionWorkspaceMode, id, mode),
  renameSession: (id: string, title: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.renameSession, id, title),
  setSessionTurnMode: (id: string, mode: import("@capsule/shared").TurnMode): Promise<{ session: import("@capsule/shared").Session; detail?: string }> =>
    ipcRenderer.invoke(IPC_CHANNELS.setSessionTurnMode, id, mode),
  setSessionModel: (id: string, model: string, agentId?: string): Promise<import("@capsule/shared").Session> =>
    ipcRenderer.invoke(IPC_CHANNELS.setSessionModel, id, model, agentId),
  archiveSession: (id: string) => ipcRenderer.invoke(IPC_CHANNELS.archiveSession, id),
  restoreSession: (id: string) => ipcRenderer.invoke(IPC_CHANNELS.restoreSession, id),
  inspectSessionRemoval: (id: string): Promise<import("@capsule/shared").WorktreeRemoval | undefined> => ipcRenderer.invoke(IPC_CHANNELS.inspectSessionRemoval, id),
  deleteSession: (id: string): Promise<import("@capsule/shared").SessionDeletion | undefined> => ipcRenderer.invoke(IPC_CHANNELS.deleteSession, id),
  listMessages: (sessionId: string) => ipcRenderer.invoke(IPC_CHANNELS.listMessages, sessionId),
  messageImage: (messageId: string, index: number, full?: boolean): Promise<string | undefined> => ipcRenderer.invoke(IPC_CHANNELS.messageImage, messageId, index, full),
  toolPicture: (runId: string, pictureId: string, full?: boolean): Promise<string | undefined> => ipcRenderer.invoke(IPC_CHANNELS.toolPicture, runId, pictureId, full),
  messageText: (messageId: string): Promise<string | undefined> => ipcRenderer.invoke(IPC_CHANNELS.messageText, messageId),
  listMessagePage: (
    sessionId: string,
    options?: { limit?: number; before?: { createdAt: string; id: string; }; around?: string; },
  ): Promise<MessagePage> => ipcRenderer.invoke(IPC_CHANNELS.listMessagePage, sessionId, options),
  sendMessage: (input: unknown) => ipcRenderer.invoke(IPC_CHANNELS.sendMessage, input),
  stopRun: (id: string) => ipcRenderer.invoke(IPC_CHANNELS.stopRun, id),
  forceStopRun: (id: string) => ipcRenderer.invoke(IPC_CHANNELS.forceStopRun, id),
  getRun: (id: string) => ipcRenderer.invoke(IPC_CHANNELS.getRun, id),
  listRuns: (sessionId?: string) => ipcRenderer.invoke(IPC_CHANNELS.listRuns, sessionId),
  listRunPage: (query?: import("@capsule/shared").RunHistoryQuery): Promise<import("@capsule/shared").RunHistoryPage> => ipcRenderer.invoke(IPC_CHANNELS.listRunPage, query),
  listLatestRuns: (): Promise<import("@capsule/shared").Run[]> => ipcRenderer.invoke(IPC_CHANNELS.listLatestRuns),
  listRunEvents: (runId: string) => ipcRenderer.invoke(IPC_CHANNELS.listRunEvents, runId),
  listRunEventPage: (runId: string, before?: import("@capsule/shared").RunEventCursor): Promise<import("@capsule/shared").RunEventPage> => ipcRenderer.invoke(IPC_CHANNELS.listRunEventPage, runId, before),
  verifyRun: (runId: string, actionId?: string) => ipcRenderer.invoke(IPC_CHANNELS.verifyRun, runId, actionId),
  cancelVerification: (runId: string) => ipcRenderer.invoke(IPC_CHANNELS.cancelVerification, runId),
  listArtifacts: (runId?: string) => ipcRenderer.invoke(IPC_CHANNELS.listArtifacts, runId),
  listApprovals: (status?: string) => ipcRenderer.invoke(IPC_CHANNELS.listApprovals, status),
  approvalReach: (approvalId: string): Promise<import("@capsule/shared").CommandReach | undefined> => ipcRenderer.invoke(IPC_CHANNELS.approvalReach, approvalId),
  resolveApproval: (id: string, decision: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.resolveApproval, id, decision),
  readFile: (projectId: string, relative: string, root?: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.readFile, projectId, relative, root),
  previewFile: (projectId: string, relative: string, root?: string): Promise<FilePreview> =>
    ipcRenderer.invoke(IPC_CHANNELS.previewFile, projectId, relative, root),
  /** An address only this window can read, for a project's PDF, sound or video. */
  mediaAddress: (projectId: string, relative: string, root?: string): Promise<string> =>
    ipcRenderer.invoke(IPC_CHANNELS.mediaAddress, projectId, relative, root),
  writeFile: (
    projectId: string,
    relative: string,
    content: string,
    options?: { origin?: "user" | "agent"; expectedRevision?: string; root?: string; },
  ) => ipcRenderer.invoke(IPC_CHANNELS.writeFile, projectId, relative, content, options),
  listFiles: (projectId: string, relative?: string, root?: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.listFiles, projectId, relative, root),
  openTerminal: (projectId: string, sessionId?: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.openTerminal, projectId, sessionId),
  processHistory: () => ipcRenderer.invoke(IPC_CHANNELS.processHistory),
  rendererReady: () => ipcRenderer.invoke(IPC_CHANNELS.rendererReady),
  /** Shows the workspace file in the file manager. Works when the workspace could not open. */
  revealDatabase: () => ipcRenderer.invoke(IPC_CHANNELS.revealDatabase),
  /** Opens the workspace again after it could not be opened. */
  retryStartup: (): Promise<void> => ipcRenderer.invoke(IPC_CHANNELS.retryStartup),
  remoteStatus: () => ipcRenderer.invoke(IPC_CHANNELS.remoteStatus),
  terminalCommandStatus: (): Promise<import("@capsule/shared").TerminalCommandStatus> => ipcRenderer.invoke(IPC_CHANNELS.terminalCommandStatus),
  remoteMode: "desktop" as "desktop" | "read" | "control" | "connecting" | "share",
  /** Whether the paired computer lets this device write in a channel. */
  channelPosts: undefined as boolean | undefined,
  remoteError: undefined as string | undefined,
  /* True in a browser opened from a share link: one thread, read only, nothing to disconnect. */
  remoteShare: false as boolean,
  remotePair: (access: "read" | "control" | "phone" = "read") => ipcRenderer.invoke(IPC_CHANNELS.remotePair, access),
  analyticsStatus: (): Promise<{ enabled: boolean; pending: number; lastSentAt?: string; error?: string }> => ipcRenderer.invoke(IPC_CHANNELS.analyticsStatus),
  remoteRevoke: (id: string) => ipcRenderer.invoke(IPC_CHANNELS.remoteRevoke, id),
  threadMarkdown: (sessionId: string, options?: import("@capsule/shared").ThreadMarkdownOptions): Promise<string> => ipcRenderer.invoke(IPC_CHANNELS.threadMarkdown, sessionId, options),
  exportThreadMarkdown: (sessionId: string, options?: import("@capsule/shared").ThreadMarkdownOptions): Promise<{ saved: boolean; path?: string }> => ipcRenderer.invoke(IPC_CHANNELS.exportThreadMarkdown, sessionId, options),
  createShareLink: (sessionId: string, expiry: import("@capsule/shared").ShareLinkExpiry): Promise<import("@capsule/shared").CreatedShareLink> => ipcRenderer.invoke(IPC_CHANNELS.createShareLink, sessionId, expiry),
  listShareLinks: (sessionId?: string): Promise<import("@capsule/shared").ShareGrant[]> => ipcRenderer.invoke(IPC_CHANNELS.listShareLinks, sessionId),
  revokeShareLink: (id: string): Promise<import("@capsule/shared").ShareGrant | undefined> => ipcRenderer.invoke(IPC_CHANNELS.revokeShareLink, id),
  threadPresence: (): Promise<import("@capsule/shared").ThreadPresence[]> => ipcRenderer.invoke(IPC_CHANNELS.threadPresence),
  windowBackground: (color: string) => ipcRenderer.invoke(IPC_CHANNELS.windowBackground, color),
  terminalStart: (input: { cwd: string; cols?: number; rows?: number; }) =>
    ipcRenderer.invoke(IPC_CHANNELS.terminalStart, input),
  /** Whether the shell came to its prompt, waiting for one that is still starting. */
  terminalReady: (id: string): Promise<boolean> => ipcRenderer.invoke(IPC_CHANNELS.terminalReady, id),
  terminalInput: (id: string, data: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.terminalInput, id, data),
  terminalAcknowledge: (id: string, sequence: number) =>
    ipcRenderer.invoke(IPC_CHANNELS.terminalAcknowledge, id, sequence),
  terminalResize: (id: string, cols: number, rows: number) =>
    ipcRenderer.invoke(IPC_CHANNELS.terminalResize, id, cols, rows),
  terminalStop: (id: string) => ipcRenderer.invoke(IPC_CHANNELS.terminalStop, id),
  terminalIdle: (id: string) => ipcRenderer.invoke(IPC_CHANNELS.terminalIdle, id) as Promise<boolean>,
  stopProjectAction: (projectId: string, actionId: string, sessionId?: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.stopProjectAction, projectId, actionId, sessionId),
  listProjectActionRuns: (projectId: string, sessionId?: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.listProjectActionRuns, projectId, sessionId),
  getStatus: () => ipcRenderer.invoke(IPC_CHANNELS.getStatus),
  getSubsystemStatus: () => ipcRenderer.invoke(IPC_CHANNELS.getSubsystemStatus),
  connectGateway: (url?: string) => ipcRenderer.invoke(IPC_CHANNELS.connectGateway, url),
  disconnectGateway: () => ipcRenderer.invoke(IPC_CHANNELS.disconnectGateway),
  getSettings: () => ipcRenderer.invoke(IPC_CHANNELS.getSettings),
  updateSettings: (patch: unknown) => ipcRenderer.invoke(IPC_CHANNELS.updateSettings, patch),
  getDiagnostics: () => ipcRenderer.invoke(IPC_CHANNELS.getDiagnostics),
  configGetEffective: (projectId?: string): Promise<import("@capsule/shared").ConfigSnapshot> =>
    ipcRenderer.invoke(IPC_CHANNELS.configGetEffective, projectId),
  configGetDiagnostics: (projectId?: string): Promise<import("@capsule/shared").ConfigDiagnostics> =>
    ipcRenderer.invoke(IPC_CHANNELS.configGetDiagnostics, projectId),
  configSetValue: (input: import("@capsule/shared").SetConfigValueInput): Promise<import("@capsule/shared").ConfigSnapshot> =>
    ipcRenderer.invoke(IPC_CHANNELS.configSetValue, input),
  /** Creates the file or folder from a template when missing, opens it, and returns its path. */
  configOpenFile: (target: import("@capsule/shared").ConfigFileTarget): Promise<string> =>
    ipcRenderer.invoke(IPC_CHANNELS.configOpenFile, target),
  configTrust: (projectId: string, trusted: boolean, shown?: string[]): Promise<import("@capsule/shared").ConfigSnapshot> =>
    ipcRenderer.invoke(IPC_CHANNELS.configTrust, projectId, trusted, shown),
  configReload: (projectId?: string): Promise<import("@capsule/shared").ConfigSnapshot> =>
    ipcRenderer.invoke(IPC_CHANNELS.configReload, projectId),
  /** Adds or removes one permission rule in the user or project-local file. */
  configEditPermissionRule: (edit: import("@capsule/shared").PermissionRuleEdit): Promise<import("@capsule/shared").ConfigSnapshot> =>
    ipcRenderer.invoke(IPC_CHANNELS.configEditPermissionRule, edit),
  commandsList: (projectId?: string): Promise<import("@capsule/shared").CommandList> =>
    ipcRenderer.invoke(IPC_CHANNELS.commandsList, projectId),
  /** Expands a command for editing in the composer. It may run the command's shell spans. */
  commandsExpand: (input: import("@capsule/shared").CommandExpandInput): Promise<import("@capsule/shared").CommandExpansion> =>
    ipcRenderer.invoke(IPC_CHANNELS.commandsExpand, input),
  /** Quits and starts again, with or without customizations. Running turns may hold the quit. */
  appRestart: (input: { safeMode: boolean }): Promise<void> => ipcRenderer.invoke(IPC_CHANNELS.appRestart, input),
  themesImport: (input: import("@capsule/shared").ThemeImportInput): Promise<import("@capsule/shared").ThemeImportResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.themesImport, input),
  keybindingsSet: (edit: import("@capsule/shared").KeybindingEdit): Promise<import("@capsule/shared").ConfigSnapshot> =>
    ipcRenderer.invoke(IPC_CHANNELS.keybindingsSet, edit),
  mcpTest: (input: import("@capsule/shared").McpTestInput): Promise<import("@capsule/shared").McpTestResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.mcpTest, input),
  mcpAdd: (input: import("@capsule/shared").McpAddInput): Promise<import("@capsule/shared").ConfigSnapshot> => ipcRenderer.invoke(IPC_CHANNELS.mcpAdd, input),
  mcpSignIn: (input: import("@capsule/shared").McpTestInput): Promise<import("@capsule/shared").ConfigSnapshot> => ipcRenderer.invoke(IPC_CHANNELS.mcpSignIn, input),
  mcpSignOut: (input: import("@capsule/shared").McpTestInput): Promise<import("@capsule/shared").ConfigSnapshot> => ipcRenderer.invoke(IPC_CHANNELS.mcpSignOut, input),
  mcpRemove: (name: string): Promise<import("@capsule/shared").ConfigSnapshot> => ipcRenderer.invoke(IPC_CHANNELS.mcpRemove, name),
  mcpSetEnabled: (input: import("@capsule/shared").McpEnabledInput): Promise<import("@capsule/shared").ConfigSnapshot> =>
    ipcRenderer.invoke(IPC_CHANNELS.mcpSetEnabled, input),
  profilesCreate: (input: import("@capsule/shared").ProfileCreateInput): Promise<string> =>
    ipcRenderer.invoke(IPC_CHANNELS.profilesCreate, input),
  statusLineRun: (input: import("@capsule/shared").StatusLineRequest): Promise<void> => ipcRenderer.invoke(IPC_CHANNELS.statusLineRun, input),
  automationsRunNow: (input: import("@capsule/shared").AutomationKeyInput): Promise<import("@capsule/shared").ConfigSnapshot> =>
    ipcRenderer.invoke(IPC_CHANNELS.automationsRunNow, input),
  automationsSetEnabled: (input: import("@capsule/shared").AutomationEnabledInput): Promise<import("@capsule/shared").ConfigSnapshot> =>
    ipcRenderer.invoke(IPC_CHANNELS.automationsSetEnabled, input),
  automationsDismissMissed: (input: import("@capsule/shared").AutomationKeyInput): Promise<import("@capsule/shared").ConfigSnapshot> =>
    ipcRenderer.invoke(IPC_CHANNELS.automationsDismissMissed, input),
  automationsCreate: (input: import("@capsule/shared").AutomationCreateInput): Promise<string> =>
    ipcRenderer.invoke(IPC_CHANNELS.automationsCreate, input),
  automationsUpdate: (input: import("@capsule/shared").AutomationUpdateInput): Promise<void> =>
    ipcRenderer.invoke(IPC_CHANNELS.automationsUpdate, input),
  automationsRemove: (input: import("@capsule/shared").AutomationKeyInput): Promise<void> =>
    ipcRenderer.invoke(IPC_CHANNELS.automationsRemove, input),
  /** Copies or fetches a plugin and lists exactly what it adds. Folders and zips are picked here in main; undefined when the pick is cancelled. */
  pluginsInspect: (input: import("@capsule/shared").PluginsInspectInput): Promise<import("@capsule/shared").PluginInspection | undefined> =>
    ipcRenderer.invoke(IPC_CHANNELS.pluginsInspect, input),
  pluginsInstall: (input: import("@capsule/shared").PluginsInstallInput): Promise<import("@capsule/shared").ConfigSnapshot> =>
    ipcRenderer.invoke(IPC_CHANNELS.pluginsInstall, input),
  pluginsDiscard: (token: string): Promise<void> => ipcRenderer.invoke(IPC_CHANNELS.pluginsDiscard, token),
  pluginsSetEnabled: (input: { name: string; enabled: boolean }): Promise<import("@capsule/shared").ConfigSnapshot> =>
    ipcRenderer.invoke(IPC_CHANNELS.pluginsSetEnabled, input),
  pluginsConfigure: (input: import("@capsule/shared").PluginsConfigureInput): Promise<import("@capsule/shared").ConfigSnapshot> =>
    ipcRenderer.invoke(IPC_CHANNELS.pluginsConfigure, input),
  pluginsUninstall: (name: string): Promise<import("@capsule/shared").ConfigSnapshot> => ipcRenderer.invoke(IPC_CHANNELS.pluginsUninstall, name),
  backdropChooseImage: (): Promise<import("@capsule/shared").ConfigSnapshot | undefined> => ipcRenderer.invoke(IPC_CHANNELS.backdropChooseImage),
  search: (query: string, projectIds?: readonly string[], archived?: boolean) => ipcRenderer.invoke(IPC_CHANNELS.search, query, projectIds, archived),
  updateProject: (id: string, patch: unknown) =>
    ipcRenderer.invoke(IPC_CHANNELS.updateProject, id, patch),
  deleteProject: (id: string) => ipcRenderer.invoke(IPC_CHANNELS.deleteProject, id),
  gitStatus: (projectId: string, sessionId?: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.gitStatus, projectId, sessionId),
  listPullRequests: (projectId: string, sessionId?: string, refresh = false) =>
    ipcRenderer.invoke(IPC_CHANNELS.listPullRequests, projectId, sessionId, refresh),
  getPullRequest: (projectId: string, number: number, sessionId?: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.getPullRequest, projectId, number, sessionId),
  getCommitDiff: (projectId: string, oid: string, sessionId?: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.getCommitDiff, projectId, oid, sessionId),
  gitInit: (projectId: string) => ipcRenderer.invoke(IPC_CHANNELS.gitInit, projectId),
  gitDiff: (projectId: string, relative?: string, sessionId?: string, options?: import("@capsule/shared").GitDiffOptions) =>
    ipcRenderer.invoke(IPC_CHANNELS.gitDiff, projectId, relative, sessionId, options),
  checkoutBranch: (projectId: string, branch: string, sessionId?: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.checkoutBranch, projectId, branch, sessionId),
  gitCommit: (projectId: string, message: string, sessionId?: string, scope?: import("@capsule/shared").GitCommitScope): Promise<import("@capsule/shared").GitStatus> =>
    ipcRenderer.invoke(IPC_CHANNELS.gitCommit, projectId, message, sessionId, scope),
  gitStage: (projectId: string, relative: string, sessionId?: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.gitStage, projectId, relative, sessionId),
  gitUnstage: (projectId: string, relative: string, sessionId?: string): Promise<import("@capsule/shared").GitStatus> =>
    ipcRenderer.invoke(IPC_CHANNELS.gitUnstage, projectId, relative, sessionId),
  gitDiscard: (projectId: string, relative: string, sessionId?: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.gitDiscard, projectId, relative, sessionId),
  gitScopedDiff: (projectId: string, scope: import("@capsule/shared").GitDiffScope, relative?: string, sessionId?: string, options?: import("@capsule/shared").GitDiffOptions): Promise<import("@capsule/shared").ScopedDiff> =>
    ipcRenderer.invoke(IPC_CHANNELS.gitScopedDiff, projectId, scope, relative, sessionId, options),
  gitReviewTargets: (projectId: string, sessionId?: string, base?: string): Promise<import("@capsule/shared").ReviewTargets> =>
    ipcRenderer.invoke(IPC_CHANNELS.gitReviewTargets, projectId, sessionId, base),
  gitCheckHunks: (projectId: string, applies: import("@capsule/shared").HunkApply[], sessionId?: string): Promise<boolean[]> =>
    ipcRenderer.invoke(IPC_CHANNELS.gitCheckHunks, projectId, applies, sessionId),
  gitApplyHunk: (projectId: string, apply: import("@capsule/shared").HunkApply, sessionId?: string): Promise<import("@capsule/shared").GitStatus> =>
    ipcRenderer.invoke(IPC_CHANNELS.gitApplyHunk, projectId, apply, sessionId),
  gitCreateBranch: (projectId: string, branch: string, sessionId?: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.gitCreateBranch, projectId, branch, sessionId),
  gitPush: (projectId: string, sessionId?: string, toDefaultBranch?: boolean): Promise<import("@capsule/shared").GitStatus> =>
    ipcRenderer.invoke(IPC_CHANNELS.gitPush, projectId, sessionId, toDefaultBranch),
  gitPull: (projectId: string, sessionId?: string, mode?: import("@capsule/shared").GitPullMode): Promise<import("@capsule/shared").GitStatus> =>
    ipcRenderer.invoke(IPC_CHANNELS.gitPull, projectId, sessionId, mode ?? "ff-only"),
  gitFetch: (projectId: string, sessionId?: string): Promise<boolean> =>
    ipcRenderer.invoke(IPC_CHANNELS.gitFetch, projectId, sessionId),
  gitCancel: (projectId: string, sessionId?: string): Promise<boolean> =>
    ipcRenderer.invoke(IPC_CHANNELS.gitCancel, projectId, sessionId),
  gitOperation: (projectId: string, action: "continue" | "abort", sessionId?: string): Promise<import("@capsule/shared").GitStatus> =>
    ipcRenderer.invoke(IPC_CHANNELS.gitOperation, projectId, action, sessionId),
  gitCreatePullRequest: (projectId: string, input?: import("@capsule/shared").NewPullRequestInput) =>
    ipcRenderer.invoke(IPC_CHANNELS.gitCreatePullRequest, projectId, input),
  pullRequestStart: (projectId: string, sessionId?: string, base?: string): Promise<import("@capsule/shared").PullRequestStart> =>
    ipcRenderer.invoke(IPC_CHANNELS.pullRequestStart, projectId, sessionId, base),
  writeGitText: (projectId: string, request: import("@capsule/shared").GitTextRequest, sessionId?: string): Promise<import("@capsule/shared").GitTextDraft> =>
    ipcRenderer.invoke(IPC_CHANNELS.writeGitText, projectId, request, sessionId),
  cancelGitText: (projectId: string, kind: import("@capsule/shared").GitTextKind, sessionId?: string): Promise<void> =>
    ipcRenderer.invoke(IPC_CHANNELS.cancelGitText, projectId, kind, sessionId),
  gitMergePullRequest: (projectId: string, sessionId?: string, target?: string, headCommit?: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.gitMergePullRequest, projectId, sessionId, target, headCommit),
  gitSubmitPullRequestReview: (projectId: string, review: unknown, sessionId?: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.gitSubmitPullRequestReview, projectId, review, sessionId),
  gitPullRequestAction: (projectId: string, action: unknown, sessionId?: string): Promise<string> =>
    ipcRenderer.invoke(IPC_CHANNELS.gitPullRequestAction, projectId, action, sessionId),
  gitMergePullRequestStack: (projectId: string, action: unknown, sessionId?: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.gitMergePullRequestStack, projectId, action, sessionId),
  gitRebasePullRequestStack: (projectId: string, action: unknown, sessionId?: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.gitRebasePullRequestStack, projectId, action, sessionId),
  searchContents: (projectId: string, query: string, sessionId?: string, options?: import("@capsule/shared").ContentSearchOptions) =>
    ipcRenderer.invoke(IPC_CHANNELS.searchContents, projectId, query, sessionId, options),
  /** `again` asks every listener afresh, for a person who pressed Refresh. */
  listLocalServers: (again?: boolean) => ipcRenderer.invoke(IPC_CHANNELS.listLocalServers, again),
  listSimulators: (): Promise<import("@capsule/shared").SimulatorInventory> => ipcRenderer.invoke(IPC_CHANNELS.listSimulators),
  listSimulatorApps: (udid: string): Promise<import("@capsule/shared").SimulatorApp[]> => ipcRenderer.invoke(IPC_CHANNELS.listSimulatorApps, udid),
  simulatorScreen: (udid: string): Promise<import("@capsule/shared").SimulatorFrame> => ipcRenderer.invoke(IPC_CHANNELS.simulatorScreen, udid),
  simulatorAction: (udid: string, action: import("@capsule/shared").SimulatorAction): Promise<import("@capsule/shared").SimulatorActionResult | undefined> => ipcRenderer.invoke(IPC_CHANNELS.simulatorAction, udid, action),
  simulatorElements: (udid: string): Promise<import("@capsule/shared").SimulatorElement[]> => ipcRenderer.invoke(IPC_CHANNELS.simulatorElements, udid),
  readSimulatorSettings: (udid: string): Promise<import("@capsule/shared").SimulatorDeviceSettings> => ipcRenderer.invoke(IPC_CHANNELS.readSimulatorSettings, udid),
  attachSimulator: (threadId: string, udid: string | undefined): Promise<void> => ipcRenderer.invoke(IPC_CHANNELS.attachSimulator, threadId, udid),
  openPath: (target: string) => ipcRenderer.invoke(IPC_CHANNELS.openPath, target),
  listOpenInApps: (projectId?: string, sessionId?: string, target?: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.listOpenInApps, projectId, sessionId, target) as Promise<OpenInCatalog>,
  addOpenInApp: () => ipcRenderer.invoke(IPC_CHANNELS.addOpenInApp) as Promise<string | undefined>,
  openInApp: (appId: string, projectId: string, sessionId?: string, target?: string, line?: number) =>
    ipcRenderer.invoke(IPC_CHANNELS.openInApp, appId, projectId, sessionId, target, line) as Promise<void>,
  quickLook: (projectId: string, sessionId: string | undefined, target: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.quickLook, projectId, sessionId, target) as Promise<void>,
  revealInFolder: (projectId: string, sessionId?: string, target?: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.revealInFolder, projectId, sessionId, target) as Promise<void>,
  copyFile: (projectId: string, sessionId: string | undefined, target: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.copyFile, projectId, sessionId, target) as Promise<void>,
  pickDirectory: () => ipcRenderer.invoke(IPC_CHANNELS.pickDirectory),
  pickFiles: (projectId?: string) => ipcRenderer.invoke(IPC_CHANNELS.pickFiles, projectId),
  pickProjectIcon: (projectId: string) => ipcRenderer.invoke(IPC_CHANNELS.pickProjectIcon, projectId),
  saveClipboardImage: () => ipcRenderer.invoke(IPC_CHANNELS.saveClipboardImage),
  saveImageAttachment: (png: Uint8Array): Promise<string> => ipcRenderer.invoke(IPC_CHANNELS.saveImageAttachment, png),
  saveTextAttachment: (text: string, name?: string): Promise<string> => ipcRenderer.invoke(IPC_CHANNELS.saveTextAttachment, text, name),
  fetchUrlContext: (url: string): Promise<import("@capsule/shared").UrlContext> => ipcRenderer.invoke(IPC_CHANNELS.fetchUrlContext, url),
  runComposerCommand: (projectId: string, command: string, sessionId?: string): Promise<import("@capsule/shared").CommandResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.runComposerCommand, projectId, command, sessionId),
  runDiagnostics: (projectId: string, sessionId?: string): Promise<import("@capsule/shared").DiagnosticsResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.runDiagnostics, projectId, sessionId),
  registerBrowserView: (webContentsId: number | undefined, threadId?: string, ready?: boolean) =>
    ipcRenderer.invoke(IPC_CHANNELS.registerBrowserView, webContentsId, threadId, ready),
  setBrowserControl: (threadId: string, allowed: boolean) =>
    ipcRenderer.invoke(IPC_CHANNELS.setBrowserControl, threadId, allowed),
  clearBrowserData: (webContentsId: number, kind: "cache" | "storage") =>
    ipcRenderer.invoke(IPC_CHANNELS.clearBrowserData, webContentsId, kind),
  captureBrowserElement: (webContentsId: number, rect: { x: number; y: number; width: number; height: number }): Promise<string | undefined> =>
    ipcRenderer.invoke(IPC_CHANNELS.captureBrowserElement, webContentsId, rect),
  emulateBrowserDevice: (webContentsId: number, device: string, appearance: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.emulateBrowserDevice, webContentsId, device, appearance),
  /** Opens a page on this computer whose certificate was just refused. Only a person chooses this. */
  allowBrowserCertificate: (id: number, address: string): Promise<boolean> => ipcRenderer.invoke(IPC_CHANNELS.allowBrowserCertificate, id, address),
  copyBrowserScreenshot: (webContentsId: number) =>
    ipcRenderer.invoke(IPC_CHANNELS.copyBrowserScreenshot, webContentsId),
  getDictationStatus: (): Promise<import("@capsule/shared").DictationAvailability> => ipcRenderer.invoke(IPC_CHANNELS.getDictationStatus),
  startDictation: (context: import("@capsule/shared").DictationContext): Promise<import("@capsule/shared").DictationOutcome> => ipcRenderer.invoke(IPC_CHANNELS.startDictation, context),
  finishDictation: (): Promise<void> => ipcRenderer.invoke(IPC_CHANNELS.finishDictation),
  cancelDictation: (): Promise<void> => ipcRenderer.invoke(IPC_CHANNELS.cancelDictation),
  flushStorage: (): Promise<void> => ipcRenderer.invoke(IPC_CHANNELS.flushStorage),
  openDictationSettings: (pane: import("@capsule/shared").DictationSettingsPane): Promise<void> => ipcRenderer.invoke(IPC_CHANNELS.openDictationSettings, pane),
  validateAttachments: (attachments: Array<{ name: string; path: string; }>) =>
    ipcRenderer.invoke(IPC_CHANNELS.validateAttachments, attachments),
  listHarnesses: () => ipcRenderer.invoke(IPC_CHANNELS.listHarnesses),
  discoverHarness: (projectId: string, harnessId: string, model?: string, sessionId?: string): Promise<import("@capsule/shared").HarnessDiscovery> => ipcRenderer.invoke(IPC_CHANNELS.discoverHarness, projectId, harnessId, model, sessionId),
  doctorHarness: (harnessId: string) => ipcRenderer.invoke(IPC_CHANNELS.doctorHarness, harnessId),
  agentStoreList: (refresh?: boolean): Promise<import("@capsule/shared").AgentStoreEntry[]> => ipcRenderer.invoke(IPC_CHANNELS.agentStoreList, refresh),
  agentStoreInstall: (harnessId: string): Promise<import("@capsule/shared").AgentStoreEntry> => ipcRenderer.invoke(IPC_CHANNELS.agentStoreInstall, harnessId),
  agentStoreUpdateUserCopy: (harnessId: string): Promise<import("@capsule/shared").AgentStoreEntry> => ipcRenderer.invoke(IPC_CHANNELS.agentStoreUpdateUserCopy, harnessId),
  agentStoreUninstall: (harnessId: string): Promise<import("@capsule/shared").AgentStoreEntry> => ipcRenderer.invoke(IPC_CHANNELS.agentStoreUninstall, harnessId),
  agentSignInOptions: (harnessId: string): Promise<import("@capsule/shared").AgentSignInOptions> => ipcRenderer.invoke(IPC_CHANNELS.agentSignInOptions, harnessId),
  agentAuthenticate: (harnessId: string, methodId: string): Promise<void> => ipcRenderer.invoke(IPC_CHANNELS.agentAuthenticate, harnessId, methodId),
  agentCancelSignIn: (harnessId: string): Promise<void> => ipcRenderer.invoke(IPC_CHANNELS.agentCancelSignIn, harnessId),
  agentSignOut: (harnessId: string): Promise<void> => ipcRenderer.invoke(IPC_CHANNELS.agentSignOut, harnessId),
  agentLoginTerminalStart: (harnessId: string, methodId: string, size?: { cols?: number; rows?: number }): Promise<import("@capsule/shared").AgentLoginTerminal> => ipcRenderer.invoke(IPC_CHANNELS.agentLoginTerminalStart, harnessId, methodId, size),
  dedicateHarness: (projectId: string, harnessId: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.dedicateHarness, projectId, harnessId),
  undedicateHarness: (projectId: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.undedicateHarness, projectId),
  spawnHarness: (input: unknown) => ipcRenderer.invoke(IPC_CHANNELS.spawnHarness, input),
  cancelHarness: (sessionId: string) => ipcRenderer.invoke(IPC_CHANNELS.cancelHarness, sessionId),
  steerHarness: (sessionId: string, instruction: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.steerHarness, sessionId, instruction),
  closeHarness: (sessionId: string) => ipcRenderer.invoke(IPC_CHANNELS.closeHarness, sessionId),
  harnessStatus: (sessionId: string) => ipcRenderer.invoke(IPC_CHANNELS.harnessStatus, sessionId),
  contextBreakdown: (sessionId: string) => ipcRenderer.invoke(IPC_CHANNELS.contextBreakdown, sessionId),
  stopBackgroundTask: (sessionId: string, taskId: string) => ipcRenderer.invoke(IPC_CHANNELS.stopBackgroundTask, sessionId, taskId),
  setHarnessOption: (patch: unknown) => ipcRenderer.invoke(IPC_CHANNELS.setHarnessOption, patch),
  controlBackgroundBrowser: (owner: string, command: import("@capsule/shared").BackgroundBrowserCommand) => ipcRenderer.invoke(IPC_CHANNELS.controlBackgroundBrowser, owner, command),
  inspectBackgroundBrowser: (owner: string) => ipcRenderer.invoke(IPC_CHANNELS.inspectBackgroundBrowser, owner),
  readSharedBrowser: (owner: string) => ipcRenderer.invoke(IPC_CHANNELS.readSharedBrowser, owner),
  setHarnessConfig: (sessionId: string, configId: string, value: string | boolean) => ipcRenderer.invoke(IPC_CHANNELS.setHarnessConfig, sessionId, configId, value),
  listHarnessSessions: (projectId?: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.listHarnessSessions, projectId),
  pinSession: (id: string, pinned: boolean) => ipcRenderer.invoke(IPC_CHANNELS.pinSession, id, pinned),
  pauseSession: (id: string): Promise<import("@capsule/shared").Session> => ipcRenderer.invoke(IPC_CHANNELS.pauseSession, id),
  resumeSession: (id: string): Promise<{ session: import("@capsule/shared").Session; detail: string }> => ipcRenderer.invoke(IPC_CHANNELS.resumeSession, id),
  setSessionTags: (id: string, tags: string[]): Promise<import("@capsule/shared").Session> => ipcRenderer.invoke(IPC_CHANNELS.setSessionTags, id, tags),
  renameTag: (from: string, to: string): Promise<number> => ipcRenderer.invoke(IPC_CHANNELS.renameTag, from, to),
  deleteTag: (tag: string): Promise<number> => ipcRenderer.invoke(IPC_CHANNELS.deleteTag, tag),
  keepSession: (id: string): Promise<import("@capsule/shared").Session> => ipcRenderer.invoke(IPC_CHANNELS.keepSession, id),
  listGithubIssues: (projectId: string): Promise<{ items?: import("@capsule/shared").GithubIssue[]; error?: string }> => ipcRenderer.invoke(IPC_CHANNELS.listGithubIssues, projectId),
  answerAgentQuestion: (approvalId: string, answers: import("@capsule/shared").AgentQuestionAnswers, extras?: import("@capsule/shared").AgentQuestionExtras): Promise<void> =>
    ipcRenderer.invoke(IPC_CHANNELS.answerAgentQuestion, approvalId, answers, extras),
  reorderProjects: (orderedIds: string[]) => ipcRenderer.invoke(IPC_CHANNELS.reorderProjects, orderedIds),
  triageSession: (id: string, action: import("@capsule/shared").ThreadTriageAction): Promise<import("@capsule/shared").Session> =>
    ipcRenderer.invoke(IPC_CHANNELS.triageSession, id, action),
  reorderPinnedSessions: (projectId: string, orderedIds: string[]) =>
    ipcRenderer.invoke(IPC_CHANNELS.reorderPinnedSessions, projectId, orderedIds),
  searchFiles: (projectId: string, query?: string, root?: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.searchFiles, projectId, query, root),
  setPermissionProfile: (id: string, profile: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.setPermissionProfile, id, profile),
  showContextMenu: (request: PopupMenuRequest): Promise<string | null> =>
    ipcRenderer.invoke(IPC_CHANNELS.showContextMenu, request),
  on: (channel: keyof typeof IPC_EVENTS, handler: (payload: unknown) => void) => subscribe(IPC_EVENTS[channel], handler),
};

const menuBar: MenuBarApi = {
  read: () => ipcRenderer.invoke(MENU_BAR_CHANNELS.read) as Promise<MenuBarModel>,
  onModel: (handler) => subscribe(MENU_BAR_CHANNELS.model, (model) => handler(model as MenuBarModel)),
  act: (action) => ipcRenderer.send(MENU_BAR_CHANNELS.act, action),
  height: (pixels) => ipcRenderer.send(MENU_BAR_CHANNELS.height, pixels),
};

const quickTask: QuickTaskApi = {
  read: () => ipcRenderer.invoke(QUICK_TASK_CHANNELS.read),
  onModel: (handler) => subscribe(QUICK_TASK_CHANNELS.model, (model) => handler(model as QuickTaskModel)),
  onGiven: (handler) => subscribe(QUICK_TASK_CHANNELS.given, (given) => handler(given as QuickTaskGiven)),
  start: (input) => ipcRenderer.invoke(QUICK_TASK_CHANNELS.start, input),
  open: (sessionId) => ipcRenderer.send(QUICK_TASK_CHANNELS.open, sessionId),
  close: () => ipcRenderer.send(QUICK_TASK_CHANNELS.close),
  height: (pixels) => ipcRenderer.send(QUICK_TASK_CHANNELS.height, pixels),
  startDictation: api.startDictation,
  finishDictation: api.finishDictation,
  cancelDictation: api.cancelDictation,
  openDictationSettings: api.openDictationSettings,
  on: (_event, handler) => subscribe(IPC_EVENTS.dictation, handler),
};

// A small window over other apps gets its own few calls and none of the app's.
const inMenuBar = process.argv.includes(MENU_BAR_ARGUMENT), inQuickTask = process.argv.includes(QUICK_TASK_ARGUMENT);
if (inMenuBar) contextBridge.exposeInMainWorld("menuBar", menuBar);
else if (inQuickTask) contextBridge.exposeInMainWorld("quickTask", quickTask);
else contextBridge.exposeInMainWorld("capsule", api);

// The document becomes interactive before deferred modules run. Keep a
// recovery path even if a rebuilt renderer bundle cannot be loaded.
if (process.isMainFrame && !inMenuBar && !inQuickTask) {
  document.addEventListener("readystatechange", () => {
    if (document.readyState !== "interactive") return;
    const root = document.getElementById("root");
    if (!root || root.hasChildNodes()) return;
    const status = document.createElement("div");
    status.className = "workspace-opening";
    status.setAttribute("role", "status");
    status.textContent = "Opening your workspace…";
    root.append(status);
    setTimeout(() => {
      if (!status.isConnected) return;
      const retry = document.createElement("button");
      retry.textContent = "Reload";
      retry.addEventListener("click", () => location.reload());
      status.append(retry);
    }, 8000);
  });
}

export type CapsuleApi = typeof api;
