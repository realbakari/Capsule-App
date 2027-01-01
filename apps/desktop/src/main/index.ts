import { ignoreLostOutput } from "./stdio-errors";
import { UnresponsiveWatch } from "./unresponsive";
import { coalesce } from "./coalesce";
import { folderBytes } from "./folder-bytes";
import { staysInTray } from "./window-close";
import { dockMenuTemplate, menuBarModel, trayMenuTemplate, type TrayAction, type TrayMenuInput, type TrayMenuItem } from "./tray-menu";
import { LastLimits } from "./last-limits";
import { MenuBarPanel } from "./menu-bar-panel";
import { DockProgress } from "./dock";
import { loadMacAddon } from "./mac-requests";
import { QuickTaskKeys, QuickTaskWindow } from "./quick-task";
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import os from "node:os";
import { pathToFileURL } from "node:url";

/** Where releases are published. */
const UPDATE_REPO = "realbakari/Capsule-App";
import {
  bool,
  id,
  num,
  optBool,
  optIds,
  oneOf,
  optLine,
  optStr,
  parseArgs,
  str,
  type ArgParser,
} from "@capsule/contracts";
import path from "node:path";
import { BackgroundBrowsers } from "./background-browsers";
import { DictationHelper } from "./dictation-helper";
import { ProductAnalytics } from "./analytics";
import { usedByDraft } from "./draft-references";
import { readPngBytes } from "./image-attachments";
import { conversationPicture, shrinkPicture, withThumbnails } from "./pictures";
import { describeError, describeFailure, ErrorLimit, LogFile, shareableLog } from "./log-file";
import { deviceView } from "./device-view";
import { plainText } from "../renderer/src/lib/spoken-text";
import { RemoteUploads, remoteControlArgs, phoneApprovals, phoneSkillList, UPLOAD_LIMIT_BYTES, UPLOAD_TYPES } from "./remote-control";
import { hunkApplies, hunkApply } from "./hunk-args";
import { commitScope, gitTextRequest, pullRequestAction } from "./git-args";
import {
  app,
  autoUpdater as nativeAutoUpdater,
  BrowserWindow,
  clipboard,
  dialog,
  ipcMain,
  Menu,
  Notification,
  Tray,
  nativeImage,
  nativeTheme,
  powerMonitor,
  safeStorage,
  screen,
  powerSaveBlocker,
  protocol,
  shell,
  webContents,
} from "electron";
import type { CapsuleEngine } from "@capsule/core";
import { isDirectSessionKey } from "@capsule/acp";
import { mergePath, presetFor, reachThisComputer, readLoginShellEnvironment, SHELL_FIRST } from "@capsule/harness";
import electronUpdater from "electron-updater";
import { watchPageMessages, type BrowserTarget } from "./browser-tools";
import { emulateAppearance, emulateDevice, pageView } from "./browser-view";
import { appMenuTemplate } from "./app-menu";
import { externalLinkTarget, isAppDocument } from "./app-navigation";
import { readContentSearch } from "./content-search-options";
import { BrowserAccess } from "./browser-access";
import { LEAVE_PAGE, askBeforeLeaving } from "./browser-leave";
import { RunNotifications } from "./run-notifications";
import { knownProject } from "../cli/worktree";
import { folderArgument, installCommand, removeCommand, TerminalAccess } from "./terminal-command";
import { DesktopNotices } from "./desktop-notices";
import { observeBrowser } from "./browser-diagnostics";
import { browserPopups, isWebAddress } from "./browser-popups";
import { BrowserCertificates } from "./browser-certificates";
import { secureBrowserSession } from "./browser-security";
import { startBrowserMcpServer, type BrowserMcpServer } from "./browser-mcp";
import { startSimulatorMcpServer, type SimulatorMcpServer } from "./simulator-mcp";
import { startTasksMcpServer, type TaskTarget } from "./tasks-mcp";
import { startChannelMcpServer, startNotesMcpServer, startTeamMcpServer } from "./team-mcp";
import type { LocalMcpConnection, LocalMcpServer } from "./local-mcp";
import { Updater, mergeUpdateStatus, notAppliedVersion, type InstallRecord } from "./updater";
import { ActivityLog } from "./activity-log";
import { UpdateAdmission } from "./update-admission";
import { UpdateRestart } from "./update-restart";
import { NativeUpdateStager } from "./native-update-stager";
import { WindowReference } from "./window-reference";
import { APP_SCHEME, readAppLink, revealOnActivate, WindowCommands } from "./window-commands";
import { EventFanout } from "./event-fanout";
import { FirstShow } from "./first-show";
import { GatewayWake } from "./gateway-wake";
import { agentsAtWork, AwakeHold } from "./keep-awake";
import { openLocation } from "./open-path";
import { busyTerminals, confirmQuit, terminalsPrompt } from "./quit-prompt";
import { RendererRecovery } from "./renderer-recovery";
import { flashUntilFocused } from "./window-attention";
import {
  MEDIA_PARTITION,
  IPC_CHANNELS,
  agentEnabled,
  harnessCanStart,
  harnessDisplayName,
  isRemoteEvent,
  isSideChat,
  queueGoesOn,
  readFollowUpOp,
  readBoardCardOp,
  readCreateBoardCard,
  readProjectNoteOp,
  readSecondOpinion,
  readStartBestOfN,
  readStartTeam,
  readTeamOp,
  readChannelOp,
  readCreateChannel,
  isNewerRelease,
  pickReleaseAsset,
  PRESET_HARNESSES,
  attentionLabel,
  summariseAttention,
  approvalNotice,
  longCommandNotice,
  noticeChannels,
  saidBy,
  type ChannelNews,
  runNotice,
  isThreadQuiet,
  type Notice,
  parseThreadTriageAction,
  type MessageAttachment,
  type UpdateCheck,
  type DiagnosticsSnapshot,
  IPC_EVENTS,
  isKeyOverPage,
  type ApprovalRequest,
  type CapsuleSettings,
  type HarnessId,
  type HarnessOptionPatch,
  type MonitoredProcess,
  type PopupMenuRequest,
  type ResourceHistoryPoint,
  type ResourceSample,
  type Run,
  type RunEvent,
  type Session,
  type SpawnHarnessInput,
  type GitPullRequestStackAction,
  parsePullRequestReview,
  parseGitTextKind,
  parseNewPullRequest,
  type GitTextKind,
  type GitTextRequest,
  type NewPullRequestInput,
  type PullRequestAction,
  type PullRequestReviewInput,
  type GitCommitScope,
  type GitDiffScope,
  type GitPullMode,
  type HunkApply,
  type UpdateProjectInput,
  isHarnessId,
  isImportAgentId,
  type GitRefName,
  parseGitRefName,
  parseStartPullRequestInput,
  type AgentLoginTerminal,
  MAX_THEME_FILE_BYTES,
  LOCAL_SOCKET_NAME,
  CLEAR_OUTPUT_AFTER_DAYS,
  type Project,
  dictationWords,
  maybeRecord,
  type LogNote,
  safeFileName,
} from "@capsule/shared";
import { PROJECT_ICON_EXTENSIONS, readBoundedFile, readAgentProcesses } from "@capsule/filesystem";
import { loadOrCreateTlsIdentity, phonePortFile, phoneSessionFile, relaySecretFile, startLocalAccess, startRemoteServer, type RemoteServerHandle } from "@capsule/remote";
import { startPty, TerminalOutputFlow, type PtySession } from "@capsule/terminal";
import { registerAgentStore } from "./agent-store";
import { registerAgentSignIn } from "./agent-sign-in";
import { popupContextMenu } from "./popup-menu";
import { attachTextMenu } from "./text-menu";
import { remoteReachFromArgs } from "./remote-args";
import { pluginName, pluginToken, pluginsConfigureInput, pluginsEnabledInput, pluginsInspectInput, pluginsInstallInput, appRestartInput, automationCreateInput, automationUpdateInput, automationEnabledInput, automationKeyInput, statusLineRequest, commandExpandInput, configFileTarget, keybindingEdit, mcpAddInput, mcpEnabledInput, mcpServerName, mcpTestInput, permissionRuleEdit, profileCreateInput, setConfigValueInput, themeImportInput } from "./config-args";
import { confineMediaView, isMediaAddress, isMediaSession, MediaFiles, mediaScheme } from "./media-protocol";
import { backdropScheme, serveBackdropImages } from "./backdrop-protocol";
import { configDirFor, relaunchArgs, safeModeFromArgs } from "./launch-config";
import { RemoteAccessLifecycle } from "./remote-access";
import { registerShareHandlers, remoteShareOptions, type ShareContext } from "./share-ipc";
import { startOnRememberedPort } from "./remote-port";
import {
  DEFAULT_WINDOW_SIZE,
  isHexColor,
  MIN_WINDOW_SIZE,
  parseWindowState,
  restoreWindowBounds,
  stepZoom,
  trafficLightPosition,
  type WindowState,
  type ZoomDirection,
} from "./window-state";
import { ensureSqliteAbi } from "./sqlite-abi";
import { Shutdown } from "./shutdown";
import { Startup } from "./startup";

ignoreLostOutput();
// Windows looks for a program in the folder it is started in first, and that is often someone else's repository.
if (process.platform === "win32") process.env.NoDefaultCurrentDirectoryInExePath = "1";

const desktopWindow = new WindowReference<BrowserWindow>();
const desktopEvents = new EventFanout(desktopWindow);
const firstShow = new FirstShow<BrowserWindow>();
const rendererRecovery = new RendererRecovery();
const gatewayWake = new GatewayWake();
/* Tray, menu, notification and link actions: this computer's window, once it can hear them. */
const windowCommands = new WindowCommands({
  canOpen: () => startup.canOpenWindow,
  reveal: () => revealWindow(),
  toWindow: (channel, payload) => desktopEvents.toWindow(channel, payload),
});
/** Started with built-in defaults only: no settings file, command, hook or theme loads. */
const safeMode = safeModeFromArgs(process.argv, process.env);
let tray: Tray | undefined;
let engine: CapsuleEngine | undefined;
let analytics: ProductAnalytics | undefined;
/*
 * The window is shown before the engine has opened its database, so the
 * renderer's first calls can arrive first. They wait for it: failing them would
 * show an error over an empty app on every cold start.
 */
let engineStarted: Promise<void> | undefined;

/*
 * A run from the build folder has no package.json beside its entry, so
 * Electron reports its own version. Every place that shows or sends the
 * version (About, updates, paired phones) says Capsule's instead.
 */
const APP_VERSION = ((): string => {
  if (app.isPackaged) return app.getVersion();
  try {
    const manifest = JSON.parse(readFileSync(path.join(__dirname, "../../package.json"), "utf8")) as { name?: string; version?: string };
    if (manifest.name === "@capsule/desktop" && manifest.version) return manifest.version;
  } catch {
    // Fall back to Electron's own answer.
  }
  return app.getVersion();
})();

function loadLocalEnv(): void {
  // For development only. A released app started from a project folder must not hand that project's secrets to every agent.
  if (app.isPackaged) return;
  const candidates = [
    path.join(process.cwd(), ".env.local"),
    path.join(process.cwd(), ".env"),
    path.join(path.resolve(__dirname, "../../../.."), ".env.local"),
    path.join(path.resolve(__dirname, "../../../.."), ".env"),
  ];
  for (const file of candidates) {
    if (existsSync(file)) {
      try {
        const lines = readFileSync(file, "utf8").split("\n");
        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed || trimmed.startsWith("#")) continue;
          const eq = trimmed.indexOf("=");
          if (eq > 0) {
            const key = trimmed.slice(0, eq).trim();
            const val = trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, "");
            if (key && !(key in process.env)) {
              process.env[key] = val;
            }
          }
        }
      } catch {
        // ignore read errors
      }
    }
  }
}

/*
 * Take the user's real environment, not a guess at it.
 *
 * Launched from the Dock, this process has the minimal PATH macOS hands a GUI
 * app. The hardcoded list this replaces was wrong on the first machine it met:
 * `grok` lives in ~/.grok/bin and `kimi` in ~/.kimi-code/bin, and neither was
 * on it — two harnesses Capsule ships, invisible when it was not started from
 * a terminal. The list stays as a floor for when the shell cannot be read.
 */
async function augmentPath(): Promise<void> {
  const extras = [
    "/opt/homebrew/bin",
    "/opt/homebrew/sbin",
    "/usr/local/bin",
    path.join(app.getPath("home"), ".local", "bin"),
    path.join(app.getPath("home"), ".claude", "bin"),
    path.join(app.getPath("home"), ".codex", "bin"),
  ].filter((dir) => existsSync(dir));

  const shellEnv = await readLoginShellEnvironment();
  terminalSearchPath = shellEnv.PATH ?? process.env.PATH ?? "";
  process.env.PATH = mergePath(shellEnv.PATH, process.env.PATH, extras.join(path.delimiter));
  // The rest only fills gaps, bar the few macOS sets for every app: an explicit
  // value in this process was set on purpose and outranks the shell's.
  for (const [name, value] of Object.entries(shellEnv)) {
    if (name !== "PATH" && (!process.env[name] || SHELL_FIRST.has(name))) process.env[name] = value;
  }
  reachThisComputer(process.env);
}

/*
 * The browser pane's guest, if one is open. Resolved on each use rather than
 * held, so a destroyed page is never driven: the id outlives the contents.
 */
let browserViewId: number | undefined;
const browserGuestIds = new Set<number>();
const browserReady = new Map<(contents: Electron.WebContents) => void, string | undefined>();

let browserMcp: BrowserMcpServer | undefined;
let simulatorMcp: SimulatorMcpServer | undefined;
let tasksMcp: LocalMcpServer<TaskTarget> | undefined;
let notesMcp: LocalMcpServer<TaskTarget> | undefined;
let teamMcp: LocalMcpServer<TaskTarget> | undefined;
let channelMcp: LocalMcpServer<TaskTarget> | undefined;
/** The page that has the microphone. */
let dictatingPage: Electron.WebContents | undefined;
const dictation = new DictationHelper(app.isPackaged ? path.join(process.resourcesPath, "capsule-voice") : path.join(__dirname, "../../native/capsule-voice"));

export const browserTarget: BrowserTarget = {
  contents: () => {
    if (browserViewId === undefined) return undefined;
    const contents = webContents.fromId(browserViewId);
    return contents && !contents.isDestroyed() ? contents : undefined;
  },
  open: async (url, owner) => {
    if (!desktopWindow.current) throw new Error("Open the Capsule desktop window first.");
    return new Promise<Electron.WebContents>((resolve, reject) => {
      const ready = (contents: Electron.WebContents) => { clearTimeout(timer); browserReady.delete(ready); resolve(contents); };
      const timer = setTimeout(() => { browserReady.delete(ready); reject(new Error("The Browser panel did not become ready. Open it and retry.")); }, 10_000);
      browserReady.set(ready, owner);
      desktopEvents.toWindow(IPC_EVENTS.state, { command: "open-browser", url, threadId: owner });
    });
  },
  // The panel makes the change, so that its own controls say what the page is shown at.
  view: async (change) => {
    const contents = browserTarget.contents();
    if (!contents) throw new Error("Open a page with browser_navigate first.");
    desktopWindow.send(IPC_EVENTS.state, { command: "browser-view", webContentsId: contents.id, ...change });
    const shown = () => { const now = pageView(contents); return (!change.device || now.device === change.device) && (!change.appearance || now.appearance === change.appearance); };
    for (const deadline = Date.now() + 3_000; !contents.isDestroyed() && !shown();) {
      if (Date.now() > deadline) throw new Error("The Browser panel did not change the page's size or theme. Check that it is open.");
      await new Promise((resolve) => setTimeout(resolve, 30));
    }
  },
};

const backgroundBrowsers = new BackgroundBrowsers(() => engine?.getSettings().agentBrowserPage === true);
/* One ask per thread per half minute: an agent retrying a refused tool should not stack notices. */
const browserAsks = new Map<string, number>();
const browserAccess = new BrowserAccess(browserTarget, (owner, harnessId) => backgroundBrowsers.target(owner, harnessId), (owner) => {
  const now = Date.now();
  if (now - (browserAsks.get(owner) ?? 0) < 30_000) return;
  browserAsks.set(owner, now);
  // Only this computer can grant it, so only this computer is asked.
  desktopEvents.toWindow(IPC_EVENTS.state, { command: "browser-access-requested", threadId: owner });
}, backgroundBrowsers);

/** The window's document is gone, and its Browser panel with it: nothing is left showing the grant. */
function endBrowserSession(): void {
  browserViewId = undefined;
  browserAccess.reset();
}

function userDataDir(): string {
  const dir = path.join(app.getPath("userData"), "state");
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  return dir;
}

function resolveAsset(file: string): string | undefined {
  const candidates = [
    path.join(__dirname, "../../build", file),
    path.join(process.resourcesPath, file),
    path.join(app.getAppPath(), "build", file),
  ];
  return candidates.find((candidate) => existsSync(candidate));
}

function loadIcon(file: string): Electron.NativeImage | undefined {
  const location = resolveAsset(file);
  if (!location) return undefined;
  const image = nativeImage.createFromPath(location);
  return image.isEmpty() ? undefined : image;
}

function preloadPath(): string {
  const file = path.join(__dirname, "../preload/index.cjs");
  if (!existsSync(file)) throw new Error(`Preload script missing. Looked in ${file}`);
  return file;
}

function applyDockIcon(): void {
  if (process.platform !== "darwin" || !app.dock) return;
  const icon = loadIcon("icon.png");
  if (icon) app.dock.setIcon(icon);
}


/*
 * The in-place updater, when this build can be replaced.
 *
 * A packaged, signed app can swap itself; a development run cannot, and asking
 * electron-updater to try only produces an error to explain away. The GitHub
 * check below still runs either way, because a release published without an
 * update feed — every one before 0.3.0 — has nothing for the updater to read.
 */
let updater: Updater | undefined;
const updateAdmission = new UpdateAdmission();
const INSTALL_RECORD_FILE = "update-install.json";

/*
 * A restart-to-install that brings Capsule back on the old version fails
 * silently otherwise. The record is read once per launch and removed, so a
 * failed install is reported once rather than on every launch after it.
 */
function takeNotAppliedUpdate(): string | undefined {
  const file = path.join(userDataDir(), INSTALL_RECORD_FILE);
  let record: unknown;
  try { record = JSON.parse(readFileSync(file, "utf8")); } catch { return undefined; }
  rmSync(file, { force: true });
  return notAppliedVersion(record, APP_VERSION);
}

function recordUpdateInstall(target: string): void {
  const record: InstallRecord = { from: APP_VERSION, target };
  try { writeFileSync(path.join(userDataDir(), INSTALL_RECORD_FILE), JSON.stringify(record)); }
  catch (error) { console.warn("[capsule] could not record the update install", error); }
}

function releasePageUrl(version: string): string {
  return `https://github.com/${UPDATE_REPO}/releases/tag/v${version.replace(/^v/i, "")}`;
}

function ensureUpdater(): Updater {
  if (updater) return updater;
  // Access the library first so its native downloaded listener is registered
  // before our staging promise resolves. Use only the public native API.
  const libraryUpdater = electronUpdater.autoUpdater;
  const nativeStager = process.platform === "darwin" ? new NativeUpdateStager(nativeAutoUpdater) : undefined;
  updater = new Updater({
    updater: libraryUpdater,
    currentVersion: APP_VERSION,
    canInstall: app.isPackaged,
    notApplied: app.isPackaged ? takeNotAppliedUpdate() : undefined,
    recordInstall: recordUpdateInstall,
    autoDownload: () => engine?.getSettings().autoDownloadUpdates === true,
    reserveInstall: () => {
      const releaseWrites = updateAdmission.reserve(updateRestart.anyway);
      try {
        // A workspace that could not open has nothing running, and the update may be what opens it.
        if (startFailed) return releaseWrites;
        if (!engine) throw new Error("Capsule is still starting. Try again shortly.");
        const releaseEngine = engine.reserveForUpdate();
        return () => { releaseEngine(); releaseWrites(); };
      } catch (error) { releaseWrites(); throw error; }
    },
    downloaded: () => nativeStager?.reset(),
    stageInstall: nativeStager ? (signal) => nativeStager.stage(signal) : undefined,
    prepareInstall: async () => {
      if (startFailed) return;
      if (!engine) throw new Error("Capsule is still starting. Try again shortly.");
      await engine.prepareForUpdate(updateRestart.anyway);
      stopAllTerminals();
      await Promise.all(endingTerminals);
    },
    leaving: () => {
      // On a Mac the native code quits only once every window is closed, and some hide instead of closing.
      quitConfirmed = true;
      for (const window of BrowserWindow.getAllWindows()) if (window !== desktopWindow.current) window.destroy();
      // Whatever else could hold it, the click is not lost: the update is staged, and quitting installs it.
      setTimeout(() => { if (ensureUpdater().current().state === "installing") app.quit(); }, 10_000).unref();
    },
    /*
     * Progress arrives as events, and the renderer asks for the status when
     * it hears one rather than being handed a payload it might race with.
     */
    onStatus: ({ state, retry }) => {
      // The restart failed after all, so quitting may ask again.
      if (state === "ready" && retry === "install") quitConfirmed = false;
      activity.update(currentUpdateStatus());
      send(IPC_EVENTS.state, { command: "update-status" });
    },
  });
  return updater;
}

/*
 * The last answer GitHub gave, kept so the cheap status call has the release
 * URL and notes to hand without asking for them again.
 */
let lastUpdateCheck: UpdateCheck | undefined;
let updateCheckPending: Promise<UpdateCheck> | undefined;
let updateTimer: ReturnType<typeof setTimeout> | undefined;

function currentUpdateStatus(): UpdateCheck {
  const status = mergeUpdateStatus(ensureUpdater().current(), lastUpdateCheck, releasePageUrl);
  return updateRestart.waiting && status.state === "ready-to-install" ? { ...status, waiting: updateRestart.waiting } : status;
}

let sessionEnding = false;
let toldAboutTray = false;

const updateRestart = new UpdateRestart({
  ready: () => ensureUpdater().current().state === "ready",
  blocker: () => startFailed ? undefined
    : desktopHasWork() ? "your agents finish" : engine?.updateBlocker() ?? (updateAdmission.busy ? "a change is saved" : undefined),
  programs: () => busyTerminals(terminals.values(), process.platform),
  mayEndPrograms: async () => { const window = desktopWindow.current; return !window || confirmEndingTerminals(window, "update"); },
  install: () => ensureUpdater().install(),
  changed: () => { activity.update(currentUpdateStatus()); send(IPC_EVENTS.state, { command: "update-status" }); },
});

function checkDesktopUpdates(): Promise<UpdateCheck> {
  if (["downloading", "installing"].includes(ensureUpdater().current().state)) return Promise.resolve(currentUpdateStatus());
  if (updateCheckPending) return updateCheckPending;
  const operation = (async () => {
    const status = await ensureUpdater().check();
    if (status.state === "unavailable") lastUpdateCheck = await fetchLatestRelease();
    send(IPC_EVENTS.state, { command: "update-status" });
    return currentUpdateStatus();
  })();
  updateCheckPending = operation;
  void operation.finally(() => { if (updateCheckPending === operation) updateCheckPending = undefined; });
  return operation;
}

/** Timers stand still while a computer sleeps, so this says when a check is overdue on waking. */
let updatesCheckedAt = Date.now();
const UPDATE_CHECK_MS = 6 * 60 * 60_000;

/** Lives with the app, not a sidebar which can unmount or stay open for days. */
function scheduleUpdateCheck(delay = 4000): void {
  if (!app.isPackaged) return;
  clearTimeout(updateTimer);
  updateTimer = setTimeout(() => {
    updatesCheckedAt = Date.now();
    void checkDesktopUpdates().then((status) => {
      scheduleUpdateCheck(status.state === "unreachable" ? 15 * 60_000 : UPDATE_CHECK_MS);
    }, () => scheduleUpdateCheck(15 * 60_000));
  }, delay);
  updateTimer.unref();
}

async function fetchLatestRelease(): Promise<UpdateCheck> {
  const current = APP_VERSION;
  try {
    const response = await fetch(`https://api.github.com/repos/${UPDATE_REPO}/releases/latest`, {
      headers: { Accept: "application/vnd.github+json", "User-Agent": "capsule-desktop" },
      signal: AbortSignal.timeout(8000),
    });
    // 404 is the honest answer for both "no releases yet" and "the repository
    // is not visible", and from here those are the same thing: there is
    // nothing this user can download.
    if (response.status === 404) {
      return { state: "no-releases", current };
    }
    if (!response.ok) {
      return { state: "unreachable", current, detail: `GitHub responded ${response.status}` };
    }
    const release = await response.json() as {
      tag_name?: string;
      html_url?: string;
      body?: string;
      assets?: Array<{ name?: unknown; browser_download_url?: unknown; size?: unknown; }>;
    };
    const tag = typeof release.tag_name === "string" ? release.tag_name : "";
    if (!tag) return { state: "no-releases", current };
    if (!isNewerRelease(tag, current)) return { state: "up-to-date", current, latest: tag };
    const download = pickReleaseAsset(release.assets ?? [], process.arch);
    const notes = typeof release.body === "string" ? release.body.trim() : "";
    return {
      state: "update-available",
      current,
      latest: tag,
      url: release.html_url ?? `https://github.com/${UPDATE_REPO}/releases/latest`,
      ...(download ? { download } : {}),
      ...(notes ? { notes } : {}),
    };
  } catch (error) {
    return {
      state: "unreachable",
      current,
      detail: error instanceof Error ? error.message : String(error),
    };
  }
}

const WINDOW_STATE_FILE = "window-state.json";

function windowStatePath(): string {
  return path.join(userDataDir(), WINDOW_STATE_FILE);
}

function readWindowState(): WindowState | undefined {
  try {
    return parseWindowState(JSON.parse(readFileSync(windowStatePath(), "utf8")));
  } catch {
    return undefined;
  }
}

/** The colour the renderer last painted, remembered for the next launch. */
let paintedBackground: string | undefined;

function saveWindowState(window: BrowserWindow): void {
  if (window.isDestroyed()) return;
  const fullScreen = window.isFullScreen() || firstShow.pending(window) === "full-screen";
  const maximized = window.isMaximized() || firstShow.pending(window) === "maximized";
  // Minimized or full screen, its frame is not one to come back to: keep the last that was.
  const last = window.isMinimized() || fullScreen ? readWindowState() : undefined;
  const state = window.isMinimized() || fullScreen
    ? last && { ...last, ...(fullScreen ? { fullScreen } : {}) }
    // Its normal frame, not the maximised one: unmaximising has to land
    // somewhere.
    : { ...(maximized ? window.getNormalBounds() : window.getBounds()), maximized };
  if (!state) return;
  try {
    writeFileSync(
      windowStatePath(),
      JSON.stringify({
        ...state,
        ...(paintedBackground ? { background: paintedBackground } : {}),
        zoom: windowZoom === 1 ? undefined : windowZoom,
      }),
      "utf8",
    );
  } catch {
    // A window position is not worth failing over.
  }
}

/** How large the window draws everything, for this launch and the next. */
let windowZoom = 1;

function reportZoom(): void {
  desktopEvents.toWindow(IPC_EVENTS.zoom, windowZoom);
}

function zoomWindow(direction: ZoomDirection): void {
  const window = desktopWindow.current;
  if (!window || window.isDestroyed()) { revealWindow(); return; }
  windowZoom = stepZoom(windowZoom, direction);
  window.webContents.setZoomFactor(windowZoom);
  if (process.platform === "darwin") window.setWindowButtonPosition(trafficLightPosition(windowZoom));
  reportZoom();
  saveWindowState(window);
}

/** ⌘W held down closes one thing, not every tab in turn and then the window. */
function ignoreHeldClose(contents: Electron.WebContents): void {
  contents.on("before-input-event", (event, input) => {
    if (input.type === "keyDown" && input.isAutoRepeat && (input.meta || input.control) && !input.alt && input.key.toLowerCase() === "w") event.preventDefault();
  });
}

/**
 * ⌘W. The page knows whether the keyboard is in a terminal or the side panel
 * and closes that. The window closes when it says neither is, or cannot say.
 */
async function closeTabOrWindow(): Promise<void> {
  const window = BrowserWindow.getFocusedWindow();
  if (!window) return;
  if (window === desktopWindow.current && windowCommands.ready && !window.webContents.isCrashed()) {
    const unhandled = window.webContents.executeJavaScript('window.dispatchEvent(new Event("capsule:close-tab", { cancelable: true }))') as Promise<boolean>;
    const silent = new Promise<boolean>((resolve) => { setTimeout(() => resolve(true), 1000); });
    if (!await Promise.race([unhandled, silent]).catch(() => true)) return;
  }
  if (!window.isDestroyed()) window.close();
}

function reloadWorkspace(window: BrowserWindow): void {
  if (window.isDestroyed()) return;
  windowCommands.ready = false;
  // A rebuild can replace the assets referenced by the cached document.
  // Only refresh the workspace, leaving the browser partition intact.
  window.webContents.reloadIgnoringCache();
}

async function checkWorkspacePaint(window: BrowserWindow): Promise<void> {
  // A ready IPC alone cannot distinguish a painted workspace from a blank frame.
  for (let attempt = 0; attempt < 10; attempt++) {
    const frame = await window.webContents.capturePage();
    const pixels = frame.toBitmap();
    const colors = new Set<number>();
    for (let i = 0; i + 4 <= pixels.length; i += 4) {
      colors.add(pixels.readUInt32LE(i));
      if (colors.size >= 32) return;
    }
    await new Promise(resolve => setTimeout(resolve, 150));
  }
  throw new Error("Workspace did not paint after reload");
}

const mediaFiles = new MediaFiles();
const browserCertificates = new BrowserCertificates();

function createWindow(): BrowserWindow {
  const saved = readWindowState();
  const restored = restoreWindowBounds(saved, screen.getAllDisplays());
  windowZoom = saved?.zoom ?? 1;
  const window = new BrowserWindow({
    ...DEFAULT_WINDOW_SIZE,
    ...(restored ?? {}),
    minWidth: MIN_WINDOW_SIZE.width,
    minHeight: MIN_WINDOW_SIZE.height,
    title: "Capsule",
    // Keep native Windows caption controls, resize borders and snap layouts.
    ...(process.platform === "darwin" ? { titleBarStyle: "hiddenInset" as const, trafficLightPosition: trafficLightPosition(windowZoom) } : {}),
    /*
     * The colour the app painted last time, when it is known. The palette is a
     * setting that only the renderer can resolve, and it does so several
     * frames after this window has already drawn itself — so guessing from the
     * system theme alone opened a default-coloured window in front of an app with its own background.
     * With no colour saved yet, `nativeTheme` is what the renderer will resolve
     * "system" to.
     */
    backgroundColor:
      saved?.background ?? (nativeTheme.shouldUseDarkColors ? "#1a1917" : "#f8f7f4"),
    // Shown once it has something to show: a window that appears before its
    // first paint is a flash of empty chrome no matter what colour it is.
    show: false,
    icon: loadIcon("icon.png"),
    webPreferences: {
      preload: preloadPath(),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      zoomFactor: windowZoom,
      // A sandboxed preload has no Node to ask for the home folder with.
      additionalArguments: [`--capsule-home=${os.homedir()}`],
      webviewTag: true,
      // A page that asks for the full screen fills the panel. Both the window and the page have to say so.
      disableHtmlFullscreenWindowResize: true,
    },
  });

  attachTextMenu(window.webContents);
  ignoreHeldClose(window.webContents);
  window.webContents.on("will-attach-webview", (event, webPreferences, params) => {
    if (!params.src) {
      event.preventDefault();
      return;
    }
    let protocol: string;
    try {
      protocol = new URL(params.src).protocol;
    } catch {
      event.preventDefault();
      return;
    }
    const media = isMediaAddress(params.src);
    if (protocol !== "http:" && protocol !== "https:" && !media) {
      event.preventDefault();
      return;
    }
    delete webPreferences.preload;
    webPreferences.nodeIntegration = false;
    webPreferences.nodeIntegrationInSubFrames = false;
    webPreferences.nodeIntegrationInWorker = false;
    webPreferences.webSecurity = true;
    webPreferences.allowRunningInsecureContent = false;
    // alert, confirm and prompt belong to the page someone is testing. After the first, Chromium offers to stop a page that keeps asking.
    webPreferences.disableDialogs = false;
    webPreferences.safeDialogs = true;
    webPreferences.contextIsolation = true;
    webPreferences.sandbox = true;
    webPreferences.partition = media ? MEDIA_PARTITION : "persist:capsule-browser";
    webPreferences.disableHtmlFullscreenWindowResize = true;
    // Chromium's own PDF view, in a page that holds nothing else.
    webPreferences.plugins = media;
  });

  window.webContents.on("did-attach-webview", (_event, contents) => {
    if (isMediaSession(contents.session)) {
      confineMediaView(contents, (url) => { const target = externalLinkTarget(url); if (target) void shell.openExternal(target).catch(() => undefined); });
      return;
    }
    observeBrowser(contents);
    watchPageMessages(contents);
    askBeforeLeaving(contents, {
      ask: () => dialog.showMessageBoxSync(window, LEAVE_PAGE) === 0,
      stayed: () => desktopWindow.send(IPC_EVENTS.state, { command: "browser-stayed", webContentsId: contents.id }),
    });
    // Sites never acquire camera, microphone, clipboard-read, geolocation or
    // filesystem privileges through a preview. These rules cover redirects too.
    secureBrowserSession(contents.session, {
      download: (guest, name) => desktopWindow.send(IPC_EVENTS.state, { command: "browser-download-blocked", webContentsId: guest.id, name }),
      permission: (guest, wanted) => desktopWindow.send(IPC_EVENTS.state, { command: "browser-permission-refused", webContentsId: guest.id, name: wanted }),
    });
    browserCertificates.watch(contents);
    browserGuestIds.add(contents.id);
    ignoreHeldClose(contents);
    // A focused page receives ⌘F and ⌘L itself; hand them to the browser's own bars. ⌘R there means that page, not all of Capsule.
    contents.on("before-input-event", (event, input) => {
      const key = input.key.toLowerCase();
      const pressed = { key: input.key, code: input.code, metaKey: input.meta, ctrlKey: input.control, shiftKey: input.shift, altKey: input.alt, repeat: input.isAutoRepeat };
      if (input.type === "keyDown" && isKeyOverPage(engine?.config.keybindings() ?? [], pressed, process.platform === "darwin")) {
        event.preventDefault();
        desktopWindow.send(IPC_EVENTS.state, { command: "page-key", pressed });
        return;
      }
      if (input.type !== "keyDown" || !["r", "f", "l"].includes(key) || !(input.meta || input.control) || input.shift || input.alt) return;
      event.preventDefault();
      if (key === "r") contents.reload();
      else desktopWindow.send(IPC_EVENTS.state, { command: key === "f" ? "browser-find" : "browser-address", webContentsId: contents.id });
    });
    contents.once("destroyed", () => {
      browserGuestIds.delete(contents.id);
      if (browserViewId === contents.id) browserViewId = undefined;
    });
    browserPopups(contents, {
      openTab: (url, background) => desktopWindow.send(IPC_EVENTS.state, { command: "browser-open-tab", webContentsId: contents.id, url, background }),
      opened: (popup) => attachTextMenu(popup.webContents),
    });
    const webOnly = (event: { preventDefault(): void }, url: string) => { if (!isWebAddress(url)) event.preventDefault(); };
    contents.on("will-navigate", webOnly);
    contents.on("will-redirect", webOnly);
  });

  window.webContents.on("did-fail-load", (_event, code, description, url) => {
    console.error(`Renderer failed to load (${code}) ${description} ${url}`);
  });
  const frozen = new UnresponsiveWatch(async (signal) => {
    writeLog({ text: "The window stopped responding", area: "window", level: "warn" });
    // On the window: a Mac runs one without a window in place, which would stop the agents it says are working.
    const { response } = await dialog.showMessageBox(window, {
      type: "warning", buttons: ["Reload window", "Wait"], defaultId: 0, cancelId: 1, signal,
      message: "Capsule’s window stopped responding.",
      detail: "Agents are still working. Reloading keeps your conversations but closes terminals in this window.",
    });
    return response === 0 && !signal.aborted;
  }, () => {
    if (window.isDestroyed() || shutdown.started) return;
    // A stuck page ignores an ordinary reload. Its end is handled below like any other crash, and that reloads it.
    window.webContents.forcefullyCrashRenderer();
  });
  window.on("unresponsive", () => { if (!shutdown.started) frozen.stopped(); });
  window.on("responsive", () => frozen.settled());
  window.on("closed", () => frozen.settled());
  window.webContents.on("render-process-gone", (_event, details) => {
    frozen.settled();
    console.error("Renderer process gone", details);
    writeLog({ text: "The window stopped", area: "window", level: "error", detail: `${details.reason} (${details.exitCode})` });
    // Commands wait for the replacement instead of going to a dead page.
    windowCommands.ready = false;
    stopAllTerminals();
    endBrowserSession();
    if (shutdown.started || window.isDestroyed()) return;
    const step = rendererRecovery.gone(details.reason);
    if (step === "reload") setImmediate(() => reloadWorkspace(window));
    if (step === "ask") void dialog.showMessageBox(window, {
      type: "error",
      buttons: ["Reload", "Not now"],
      defaultId: 0,
      cancelId: 1,
      message: "Capsule’s window stopped working again.",
      detail: "Your conversations are saved, and agents keep running. Reload to continue, or use View > Reload later.",
    }).then(({ response }) => { if (response === 0) reloadWorkspace(window); }, () => undefined);
  });
  /*
   * Shells belong to the renderer that started them; only it knows their ids.
   * After a reload or a closed window they kept running with nobody able to
   * reach them, holding folder leases that blocked restore and the 16-shell
   * cap, and blocking update install. A fresh document starts with none.
   */
  // Committed main-frame loads only: a navigation the guard refused must not cost the shells.
  // Reload keeps the BrowserWindow but replaces its IPC listeners. Queue
  // deep links again until the replacement workspace has actually painted.
  window.webContents.on("did-start-navigation", ({ isMainFrame, isSameDocument }) => {
    if (isMainFrame && !isSameDocument) windowCommands.ready = false;
  });
  window.webContents.on("did-navigate", () => { stopAllTerminals(); endBrowserSession(); });
  /* Closing ends the shells, so it asks first when one is running something. Quitting has already asked. */
  let closeConfirmed = false;
  window.on("close", (event) => {
    // The last step of quitting closes the window after the database, so nothing here may read it by then.
    const leaving = quitConfirmed || shutdown.started || sessionEnding || window.webContents.isCrashed();
    if (!leaving && staysInTray({ platform: process.platform, tray: Boolean(tray), leaving,
      working: desktopHasWork(), reachable: remoteAccess.reach !== "off", scheduled: engine?.hasScheduledWork() ?? false })) {
      event.preventDefault();
      window.hide();
      if (!toldAboutTray && Notification.isSupported()) new Notification({ title: "Capsule is still running", body: "Agents, automations and paired devices keep working. To stop them, choose Quit from the Capsule icon in the taskbar." }).show();
      toldAboutTray = true;
      return;
    }
    if (closeConfirmed || quitConfirmed || shutdown.started || terminals.size === 0 || window.webContents.isCrashed()) return;
    event.preventDefault();
    void confirmEndingTerminals(window, "close").then((confirmed) => {
      if (!confirmed || window.isDestroyed()) return;
      closeConfirmed = true;
      window.close();
    });
  });
  // Windows is signing out or shutting down, and does not wait for a hidden window.
  window.on("session-end", () => { sessionEnding = true; quitConfirmed = true; app.quit(); });
  window.on("closed", () => { stopAllTerminals(); endBrowserSession(); });
  // The Dock keeps the last bar a window drew, and only a window can draw it.
  window.on("close", () => window.setProgressBar(-1));
  window.once("show", showDockProgress);
  /* macOS "swipe between pages" with three fingers: left goes back, as in a browser. Two-finger swipes stay wheel events for the sidebar. */
  window.on("swipe", (_event, direction) => {
    if (direction === "left" || direction === "right") window.webContents.send(IPC_EVENTS.state, { command: direction === "left" ? "history-back" : "history-forward" });
  });
  window.webContents.on("console-message", (event, ...payload) => {
    console.error("[renderer]", ...payload);
    // What broke on screen belongs in the log too, or a report about it says nothing.
    // A layout that took one more pass is not a failure, and neither is a request that lost the race with quitting.
    if (event.level === "error" && !shutdown.started && !event.message.includes("ResizeObserver loop") && pageErrors.allows(event.message)) writeLog({ text: "Something in the window failed", area: "window", level: "error", detail: describeFailure(event.message) });
  });

  window.webContents.setWindowOpenHandler((details) => {
    // Only web and mail links reach the OS; a file: or custom scheme here
    // would launch whatever application claims it.
    const target = externalLinkTarget(details.url);
    if (target) void shell.openExternal(target).catch(() => undefined);
    return { action: "deny" };
  });

  const rendererURL = process.env.ELECTRON_RENDERER_URL;
  const appUrl = rendererURL ?? pathToFileURL(path.join(__dirname, "../renderer/index.html")).toString();
  // This document holds the full preload. A dropped file or stray link must
  // never replace it, or the replacement inherits every IPC channel.
  const keepAppDocument = (event: Electron.Event, url: string) => {
    if (!isAppDocument(url, appUrl)) event.preventDefault();
  };
  window.webContents.on("will-navigate", keepAppDocument);
  window.webContents.on("will-redirect", keepAppDocument);
  // A page drawn in a reply stays that page: a link in it must not open a site inside the conversation.
  window.webContents.on("will-frame-navigate", (event) => {
    if (!event.isMainFrame && !event.url.startsWith("about:")) event.preventDefault();
  });
  if (rendererURL) {
    void window.loadURL(rendererURL);
  } else {
    void window.loadFile(path.join(__dirname, "../renderer/index.html"));
  }
  // The renderer cannot see the window's fullscreen state, and it changes the
  // header layout, so push it on both transitions and once at startup.
  window.on("enter-full-screen", reportFullscreen);
  window.on("leave-full-screen", reportFullscreen);
  if (saved?.fullScreen) firstShow.whenShown(window, "full-screen");
  else if (saved?.maximized) firstShow.whenShown(window, "maximized");

  let saveTimer: NodeJS.Timeout | undefined;
  const rememberBounds = () => {
    if (saveTimer) clearTimeout(saveTimer);
    // A drag fires these continuously; the last one is the one that matters.
    saveTimer = setTimeout(() => saveWindowState(window), 400);
    saveTimer.unref?.();
  };
  window.on("resize", rememberBounds);
  window.on("move", rememberBounds);
  window.on("close", () => {
    if (saveTimer) clearTimeout(saveTimer);
    saveWindowState(window);
  });

  const showWhenPainted = () => {
    if (startup.canOpenWindow && !window.isDestroyed() && !window.isVisible()) firstShow.show(window);
  };
  // The renderer signals rendererReady once React has settled data and completed two
  // animation frames. If the renderer crashes or fails to signal, fallback after 1500ms.
  // Not at once on ready-to-show: in a dev build that fires on the empty document Vite
  // serves before React has mounted.
  window.once("ready-to-show", () => {
    const fallback = setTimeout(showWhenPainted, 1500);
    fallback.unref?.();
  });
  window.webContents.on("did-finish-load", () => {
    reportFullscreen();
    reportZoom();
    window.webContents.invalidate();
    /*
     * The smoke test needs to know the app got as far as a loaded window.
     * Watching stderr for known failure strings is whack-a-mole — a main
     * process that dies during module load prints "App threw an error during
     * load", which matches none of them — so the check is positive instead.
     */
    if (process.env.CAPSULE_SMOKE_TEST) {
      // The count too: a second window nobody asked for is a startup bug the
      // smoke test can catch as easily as a crash.
      console.log(`capsule: window ready (${BrowserWindow.getAllWindows().length})`);
      console.log(`capsule: app version ${APP_VERSION}`);
    }
  });

  return window;
}

/*
 * macOS hides the window controls in fullscreen, so the inset reserved for
 * them becomes dead space at the left of every header. Only the main process
 * knows the window's fullscreen state, so it tells the renderer and the
 * renderer collapses the inset.
 */
function reportFullscreen(): void {
  send(IPC_EVENTS.fullscreen, Boolean(desktopWindow.current?.isFullScreen()));
}

/*
 * The shells behind the terminal panel. The renderer cannot hold a pty, so the
 * main process owns them and forwards their output by id.
 */
const terminals = new Map<string, PtySession>();
const terminalOutputs = new Map<string, TerminalOutputFlow>();
/** Each open terminal's folder, so pausing a thread stops only the terminals opened in its worktree. */
const terminalFolders = new Map<string, string>();

/*
 * Resource sampling.
 *
 * The panel used to sample only while it was open, which meant the spike you
 * opened it to investigate had already gone. Sampling runs on its own slow
 * ticker and keeps a bounded window, so the panel reads history rather than
 * starting a stopwatch.
 */
const SAMPLE_INTERVAL_MS = 5_000;
const IDLE_SAMPLE_INTERVAL_MS = 60_000;
const HISTORY_WINDOW_MS = 15 * 60_000;
const MAX_HISTORY_POINTS = Math.ceil(HISTORY_WINDOW_MS / SAMPLE_INTERVAL_MS);

let latestSample: ResourceSample | undefined;
const resourceHistory: ResourceHistoryPoint[] = [];
let sampleTimer: NodeJS.Timeout | undefined;

/** The CLI names that mean an agent is running, from the harness catalog. */
const AGENT_BINARIES: ReadonlySet<string> = new Set([
  ...PRESET_HARNESSES.flatMap((preset) => preset.binaries),
  // The Gateway and the plugin that starts the harnesses. Their descendants
  // are the agent processes, so they are roots of the search either way.
  "openclaw",
  "acpx",
]);

let sampling: Promise<ResourceSample> | undefined;
function sampleResources(): Promise<ResourceSample> {
  if (sampling) return sampling;
  sampling = collectResourceSample().finally(() => { sampling = undefined; });
  return sampling;
}

async function collectResourceSample(): Promise<ResourceSample> {
  const now = Date.now();
  const appProcesses: MonitoredProcess[] = app.getAppMetrics().map((metric) => ({
    pid: metric.pid,
    type: metric.type,
    cpuPercent: metric.cpu?.percentCPUUsage ?? 0,
    memoryBytes: (metric.memory?.workingSetSize ?? 0) * 1024,
    // creationTime is epoch ms; a process that did not report one gets no
    // uptime rather than one measured from zero.
    uptimeMs: metric.creationTime ? now - metric.creationTime : undefined,
    name: metric.serviceName ?? metric.name ?? metric.type,
  }));
  const appPids = new Set(appProcesses.map((item) => item.pid));
  const agents = (await readAgentProcesses(AGENT_BINARIES, now))
    // Capsule's own helpers can match a harness name when a CLI is bundled
    // with the app; Electron already reported those.
    .filter((row) => !appPids.has(row.pid))
    .map((row) => ({
      pid: row.pid,
      name: row.name,
      cpuPercent: row.cpuPercent,
      memoryBytes: row.residentBytes,
      uptimeMs: row.elapsedSeconds * 1_000,
      startTimeMs: row.startTimeMs,
    }));

  const sample: ResourceSample = {
    sampledAt: now,
    app: appProcesses,
    agents,
  };
  latestSample = sample;
  analytics?.performance(appProcesses.reduce((total, item) => total + item.cpuPercent, 0),
    appProcesses.reduce((total, item) => total + item.memoryBytes, 0));
  resourceHistory.push({
    sampledAt: now,
    appCpuPercent: appProcesses.reduce((total, item) => total + item.cpuPercent, 0),
    appMemoryBytes: appProcesses.reduce((total, item) => total + item.memoryBytes, 0),
    agentCpuPercent: agents.reduce((total, item) => total + item.cpuPercent, 0),
    agentMemoryBytes: agents.reduce((total, item) => total + item.memoryBytes, 0),
    agentCount: agents.length,
  });
  // Bounded two ways: a clock that jumps backwards must not keep points
  // forever, and neither must a long-running window.
  const cutoff = now - HISTORY_WINDOW_MS;
  while (
    resourceHistory.length > MAX_HISTORY_POINTS ||
    (resourceHistory[0] && resourceHistory[0].sampledAt < cutoff)
  ) {
    resourceHistory.shift();
  }
  return sample;
}

function startResourceSampling(): void {
  let last = 0;
  const sample = () => {
    // Nothing running and nobody looking: once a minute keeps the history without spending battery on it.
    if (Date.now() - last < IDLE_SAMPLE_INTERVAL_MS && !windowFocused() && !desktopHasWork()) return;
    last = Date.now();
    void sampleResources().catch((error) => console.warn("Resource sampling failed:", error));
  };
  sample();
  sampleTimer = setInterval(sample, SAMPLE_INTERVAL_MS);
  // Sampling must never be the reason the app stays awake.
  sampleTimer.unref?.();
}

/*
 * A sign-in terminal: runs `argv` itself in a PTY, not a shell, so nothing the
 * agent advertised is ever parsed as shell syntax. Shares the terminal maps,
 * limits and events with the dock's shells.
 */
function startAgentLoginTerminal(argv: string[], env: Record<string, string>, size: { cols?: number; rows?: number } | undefined, onExit: (code: number) => void): AgentLoginTerminal {
  if (!engine) throw new Error("Capsule engine is not ready");
  engine.assertLocalCommandsAllowed();
  // Not tied to a project folder, so pausing a conversation never stops a sign-in.
  const { id } = openTerminal({ cwd: os.homedir(), cols: size?.cols, rows: size?.rows, argv, env, onExit });
  return { id, argv };
}

/** One PTY behind the terminal events: the dock's shells and sign-in terminals share the limit and the flow. */
function openTerminal(spec: {
  cwd: string; cols?: number; rows?: number; argv?: string[]; env?: Record<string, string>;
  /** Holds the folder busy until the terminal exits; such terminals stop when that folder's conversation pauses. */
  lease?: () => () => void;
  onExit?: (code: number) => void;
}): { id: string; pid: number } {
  if (terminalOutputs.size >= 16) throw new Error("Close a terminal before opening another (16 terminal limit).");
  const id = `term_${Math.random().toString(36).slice(2, 10)}`;
  const release = spec.lease?.() ?? (() => {});
  let exitCode = 0;
  const output = new TerminalOutputFlow({
    data: (data, sequence) => send(IPC_EVENTS.terminalData, { id, data, sequence }),
    pause: () => terminals.get(id)?.pause(),
    resume: () => terminals.get(id)?.resume(),
    drained: () => {
      terminalOutputs.delete(id);
      send(IPC_EVENTS.terminalExit, { id, code: exitCode });
    },
    overflow: () => {
      stopTerminal(id);
      send(IPC_EVENTS.terminalExit, { id, code: -1, error: "Terminal stopped because output exceeded the recovery buffer. Earlier output may be incomplete." });
    },
  });
  terminalOutputs.set(id, output);
  try {
    const session = startPty(
      { cwd: spec.cwd, cols: spec.cols, rows: spec.rows, argv: spec.argv, env: spec.env },
      {
        onData: (data) => output.push(data),
        onExit: (code) => {
          release();
          terminals.delete(id);
          terminalFolders.delete(id);
          exitCode = code;
          output.end();
          spec.onExit?.(code);
        },
      },
    );
    terminals.set(id, session);
    if (spec.lease) terminalFolders.set(id, spec.cwd);
    return { id, pid: session.pid };
  } catch (error) {
    output.dispose();
    terminalOutputs.delete(id);
    release();
    throw error;
  }
}

/** How long a shell may take to reach its first prompt before a command waiting for it is given up on. */
const TERMINAL_READY_MS = 20_000;

/** Programs still being ended after their terminal went. Quitting waits for them, a few seconds at most. */
const endingTerminals = new Set<Promise<void>>();

function stopTerminal(id: string): void {
  terminalOutputs.get(id)?.dispose();
  terminalOutputs.delete(id);
  const ending = terminals.get(id)?.kill();
  if (ending) { endingTerminals.add(ending); void ending.finally(() => endingTerminals.delete(ending)); }
  terminals.delete(id);
  terminalFolders.delete(id);
}

function terminalsIn(folder: string): string[] {
  const root = path.resolve(folder);
  return [...terminalFolders].filter(([, cwd]) => { const resolved = path.resolve(cwd); return resolved === root || resolved.startsWith(root + path.sep); }).map(([id]) => id);
}

function stopTerminalsIn(folder: string, reason = "Stopped because its conversation was paused."): void {
  for (const id of terminalsIn(folder)) {
    stopTerminal(id);
    // stopTerminal drops the output flow, so its exit is never announced; the dock still needs to hear it.
    send(IPC_EVENTS.terminalExit, { id, code: -1, error: reason });
  }
}

async function confirmEndingTerminals(window: BrowserWindow, action: "reload" | "close" | "update"): Promise<boolean> {
  const prompt = terminalsPrompt(await busyTerminals(terminals.values(), process.platform), action);
  if (!prompt) return true;
  if (window.isDestroyed()) return false;
  return (await dialog.showMessageBox(window, prompt)).response === 0;
}

function stopAllTerminals(): void {
  for (const id of new Set([...terminals.keys(), ...terminalOutputs.keys()])) stopTerminal(id);
}

function send(channel: string, payload: unknown): void {
  desktopEvents.broadcast(channel, payload);
}

function windowFocused(): boolean {
  return Boolean(desktopWindow.current?.isFocused());
}

/** The Dock bounces once on macOS; on Windows the taskbar button flashes until the window is focused. */
function requestAttention(): void {
  if (windowFocused()) return;
  if (process.platform === "darwin" && app.dock) app.dock.bounce("informational");
  const window = desktopWindow.current;
  if (process.platform === "win32" && window) flashUntilFocused(window);
}

const desktopNotices = new DesktopNotices({
  show: ({ title, body, silent, sessionId, side, channel, reply }) => {
    if (!Notification.isSupported()) return undefined;
    const notification = new Notification({ title, body, silent, ...(reply ? { hasReply: true, replyPlaceholder: "Message the agent" } : {}) });
    if (reply && sessionId) notification.on("reply", (event) => replyFromNotification(sessionId, event.reply));
    if (sessionId) notification.on("click", () => windowCommands.run(channel ? { command: "open-channel", ...channel } : { command: "open-session", sessionId, ...(side ? { side } : {}) }));
    notification.show();
    return notification;
  },
  schedule: (run, ms) => setTimeout(run, ms).unref?.(),
});

function replyFromNotification(sessionId: string, typed: string): void {
  const text = typed.trim();
  if (!text) return;
  try {
    if (requireEngine().replyFromNotification(sessionId, text, powerMonitor.getSystemIdleState(60) === "locked")) {
      new Notification({ title: "Your message is waiting", body: "Open the conversation in Capsule to send it." }).show();
    }
  }
  catch (error) {
    // The notification is gone by now, and the words with it.
    clipboard.writeText(text);
    new Notification({ title: "Reply not sent", body: `It is on the clipboard. ${error instanceof Error ? error.message : ""}`.trim() }).show();
  }
}

/*
 * Every notice goes through the shared policy: the open window shows its own
 * toast for another thread, and only a backgrounded app gets a desktop
 * notification, which names the thread and opens it.
 */
function notifyThread(sessionId: string | undefined, notice: Pick<Notice, "kind" | "detail">): void {
  const settings = engine?.getSettings();
  const session = sessionId ? engine?.repos.getSession(sessionId) : undefined;
  if (!settings || !session || session.state === "archived") return;
  const quiet = notice.kind !== "snooze-ended" && isThreadQuiet(session);
  const channels = noticeChannels(notice.kind, windowFocused() ? "app" : "background", settings, quiet);
  if (!channels.desktop) return;
  const project = engine?.repos.getProject(session.projectId)?.name;
  // A side chat opens in the conversation it sits beside.
  const parent = isSideChat(session) && session.origin?.kind === "side" ? session.origin.sessionId : undefined;
  desktopNotices.push({ ...notice, detail: settings.notificationDetails ? notice.detail : undefined, sessionId: parent ?? session.id, ...(parent ? { side: true } : {}), threadTitle: parent ? `Side chat: ${session.title}` : session.title, project }, channels.sound);
  if (channels.attention) requestAttention();
}

/** An agent wrote in a channel. The window shows it as a bubble, so this is only for the background. */
function notifyChannel(said: ChannelNews): void {
  const settings = engine?.getSettings();
  const channels = settings && noticeChannels("message", windowFocused() ? "app" : "background", settings);
  if (!channels?.desktop) return;
  desktopNotices.push({ kind: "message", sessionId: said.sessionId, threadTitle: saidBy(said), detail: settings?.notificationDetails ? said.text : undefined, channel: { id: said.channelId, thread: said.thread } }, channels.sound);
  if (channels.attention) requestAttention();
}

function notifyApproval(approval: ApprovalRequest): void {
  notifyThread(approval.sessionId ?? engine?.getRun(approval.runId)?.sessionId, approvalNotice(approval));
}

/** Answered here, on a phone or by the agent giving up: the notification has nothing left to ask. */
function approvalAnswered(approval: ApprovalRequest): void {
  const sessionId = approval.sessionId ?? engine?.getRun(approval.runId)?.sessionId;
  const session = sessionId ? engine?.repos.getSession(sessionId) : undefined;
  if (!session || engine?.listApprovals("pending").some((item) => (item.sessionId ?? engine?.getRun(item.runId)?.sessionId) === session.id)) return;
  desktopNotices.answered(isSideChat(session) && session.origin?.kind === "side" ? session.origin.sessionId : session.id);
}

function notifyLongCommand(command: { sessionId: string; title: string; seconds: number }): void {
  const notice = longCommandNotice(command);
  // The window has no other way to hear of it, so it gets the notice for its toast.
  send(IPC_EVENTS.state, { command: "long-command", sessionId: command.sessionId, detail: notice.detail });
  notifyThread(command.sessionId, notice);
}

app.on("accessibility-support-changed", () => send(IPC_EVENTS.state, { command: "screen-reader" }));

const runNotifications = new RunNotifications((sessionId) => engine?.subagentsAtWork(sessionId) ?? 0, notifyRunSettled);
function notifyRunSettled(run: Run): void {
  const last = run.status === "completed" ? engine!.listMessagePage(run.sessionId, { limit: 1 }).messages.at(-1) : undefined;
  const notice = runNotice({ ...run, reply: last?.role === "assistant" ? plainText(last.content) : undefined });
  // With another message queued the thread goes on by itself, so there is nothing to come back for yet.
  if (!notice || (notice.kind === "finished" && queueGoesOn(engine!.getFollowUps(run.sessionId)))) return;
  // The window can't tell a turn that paused for its subagents from the end, so it is told.
  if (notice.kind === "finished") send(IPC_EVENTS.state, { command: "finished", sessionId: run.sessionId });
  notifyThread(run.sessionId, notice);
}

/** A filled 16-point circle, in the red Windows uses for its own badges. */
const attentionDot = () => {
  const size = 16;
  const pixels = Buffer.alloc(size * size * 4);
  for (let at = 0; at < size * size; at++) if (Math.hypot(at % size - 7.5, Math.floor(at / size) - 7.5) <= 6) pixels.set([0x1c, 0x2b, 0xc4, 0xff], at * 4);
  return nativeImage.createFromBitmap(pixels, { width: size, height: size });
};

/**
 * The Dock counts threads waiting on a person: a decision, a failure, or a
 * finish not yet read. It falls as you read, rather than clearing on focus
 * and lying about what is left.
 */
function refreshDockBadge(): void {
  if (!engine) return;
  try {
    const enabled = engine.getSettings().dockBadge !== false;
    const summary = summariseAttention({ sessions: engine.listSessions(), runs: engine.listLatestRunStates() });
    const waiting = summary.counts["needs-input"] + summary.counts.blocked + summary.counts.ready;
    app.setBadgeCount(enabled ? waiting : 0);
    app.dock?.setMenu(Menu.buildFromTemplate(toElectronMenu(dockMenuTemplate(trayInput()))));
    showDockProgress();
    // Windows has no count on the taskbar, only a small picture over the button.
    if (process.platform === "win32") desktopWindow.current?.setOverlayIcon(enabled && waiting ? attentionDot() : null, enabled && waiting ? `${waiting} waiting on you` : "");
  } catch {
    // The badge is a hint; never let it take a notification path down.
  }
}

const dockProgress = new DockProgress();
function showDockProgress(): void {
  desktopWindow.current?.setProgressBar(engine?.getSettings().dockBadge !== false ? dockProgress.value : -1);
}

function desktopHasWork(): boolean {
  return engine && !shutdown.started ? agentsAtWork(engine.listActiveRuns(), engine.listSessions(), engine.hasBackgroundTasks()) : false;
}

const awake = new AwakeHold({
  start: () => powerSaveBlocker.start("prevent-app-suspension"),
  stop: (id) => { powerSaveBlocker.stop(id); },
});

function applyKeepAwake(settings?: CapsuleSettings): void {
  // A phone lets go soon after its app is left, so one that is connected is in use.
  const phone = !shutdown.started && remoteAccess.handle?.sessions().some((session) => session.transport === "phone" && session.connected);
  awake.update(Boolean(settings?.keepAwakeWhileRunning), Boolean(phone) || desktopHasWork());
}

function applyMenuBar(settings?: CapsuleSettings): void {
  const show = settings?.showMenuBarExtra !== false;
  if (show && !tray) createTray();
  if (!show && tray) {
    tray.destroy();
    tray = undefined;
    menuBarPanel.close();
  }
}

async function applyDesktopSettings(settings?: CapsuleSettings): Promise<void> {
  analytics?.setConsent(settings?.analyticsEnabled === true);
  backgroundBrowsers.followSetting();
  // A throwaway startup fixture must not change this Mac's login item,
  // power state, menu-bar preference, or remote-access listener.
  if (process.env.CAPSULE_SMOKE_TEST) return;
  applyLaunchAtLogin(Boolean(settings?.launchAtLogin));
  applyNativeTheme(settings?.appearanceTheme);
  applyMenuBar(settings);
  if (process.platform === "darwin" && engine) quickTaskKeys.follow(engine.config.keybindings());
  applyKeepAwake(settings);
  void terminalAccess.follow(settings?.terminalCommand === true);
  // A reach asked for at launch holds for that launch; a settings change,
  // including an edit to the settings file, must not close it.
  // Off ends the web app's sessions now, before anything that takes time.
  hostedAppAllowed = settings?.remoteHostedApp === true;
  remoteAccess.handle?.setHostedApp(hostedAppAllowed);
  await remoteAccess.follow(remoteReachFromArgs(process.argv, process.env) ?? settings?.remoteAccess ?? "off",
    process.env.CAPSULE_REMOTE_PUBLIC_URL || settings?.remotePublicUrl);
  // A listener that was starting meanwhile took the value from before.
  remoteAccess.handle?.setHostedApp(hostedAppAllowed);
  remoteAccess.handle?.setRelay(settings?.remoteRelay ? { url: settings.remoteRelay, secret: relaySecretFile(path.join(app.getPath("userData"), "remote")).load() } : undefined);
}

/** Whether the web app at cpcl.dev may reach this computer, as last saved. */
let hostedAppAllowed = false;

/** Where the person's own shell looks for commands, without the folders Capsule adds for itself. */
let terminalSearchPath = "";

/*
 * The `capsule` command. It reaches this app through a private socket in its
 * data folder, and its calls are narrowed the way a paired device's are.
 */
const terminalAccess = new TerminalAccess({
  // A Windows pipe is open to other accounts unless its access list says otherwise, which Node cannot set.
  supported: process.platform !== "win32",
  start: () => startLocalAccess({
    socketPath: path.join(app.getPath("userData"), LOCAL_SOCKET_NAME),
    version: APP_VERSION,
    invoke: async (channel, args) => {
      if (engineStarted) await engineStarted;
      if (channel === "addFolder") {
        const folder = folderArgument(args[0]);
        const projects = await forwardToHandler("listProjects", []) as Project[];
        const sessions = async () => await forwardToHandler("listSessions", []) as Session[];
        return await knownProject(projects, sessions, folder.workingDirectory) ?? forwardToHandler("createProject", [folder]);
      }
      if (channel === "showInApp") {
        const sessionId = typeof args[0] === "string" ? args[0] : undefined;
        if (sessionId) handleDeepLink(`${APP_SCHEME}://thread/${encodeURIComponent(sessionId)}`);
        else revealWindow();
        return true;
      }
      // The handler checks its input, and a project's own commands still wait for the folder to be trusted.
      if (channel === "commandsExpand") return forwardToHandler(channel, [args[0]]);
      return forwardToHandler(channel, remoteControlArgs(channel, args, { transport: "terminal" }));
    },
    subscribe: subscribeRemote,
  }),
  install: async () => installCommand(
    { executable: process.execPath, program: path.join(__dirname, "cli.js"), profile: app.getPath("userData") },
    { home: os.homedir(), searchPath: terminalSearchPath },
  ),
  remove: () => removeCommand({ home: os.homedir() }),
  changed: () => desktopEvents.toWindow(IPC_EVENTS.state, { command: "terminal-command" }),
});

/*
 * Reading Capsule from another device.
 *
 * The listener exists only while this setting says so, and every call it
 * forwards is checked against the paired device's scopes — a viewer holding
 * "read" cannot reach a channel that runs a command, writes a file, or opens
 * a shell.
 */
function remoteChanged(): void {
  activity.devices({ reach: remoteAccess.reach, devices: remoteAccess.handle?.sessions() });
  applyKeepAwake(engine?.getSettings());
  send(IPC_EVENTS.state, { command: "remote-updated" });
}

const remoteAccess = new RemoteAccessLifecycle<RemoteServerHandle>(
  (reach, publicUrl) => {
    const start = (port: number | undefined) => startRemoteServer({
      serveDir: path.join(__dirname, "../renderer"), reach,
      publicUrl,
      hostedApp: hostedAppAllowed,
      appVersion: APP_VERSION,
      port,
      // The phone listener needs a certificate; behind an HTTPS proxy the
      // proxy is the secure path and no second listener is opened.
      ...(publicUrl ? {} : {
        tls: loadOrCreateTlsIdentity(path.join(app.getPath("userData"), "remote")),
        hostName: computerName(),
        phoneSessions: phoneSessionFile(path.join(app.getPath("userData"), "remote")),
        phonePortStore: phonePortFile(path.join(app.getPath("userData"), "remote")),
        advertise: advertisePhoneListener,
        phonePort: remotePort(process.env.CAPSULE_REMOTE_PHONE_PORT),
        phoneUploads: [...UPLOAD_TYPES],
      }),
      invoke: async (channel, args, caller) => {
        const result = deviceView(channel, await forwardToHandler(channel, remoteControlArgs(channel, args, { transport: caller.transport, uploads: remoteUploads }))
          .catch((error: unknown) => { noteRefusal(channel, error); throw error; }));
        // The saved log is for a report made at this computer.
        if (channel === "getDiagnostics") return { ...result as DiagnosticsSnapshot, log: (result as DiagnosticsSnapshot).log?.filter((entry) => entry.at >= OPENED_AT) };
        if (caller.transport !== "phone") return result;
        if (channel === "listSkills") return phoneSkillList(result as import("@capsule/shared").Skill[]);
        if (channel === "listApprovals") return phoneApprovals(result as ApprovalRequest[], runsBeside);
        return result;
      },
      subscribe: (emit, caller) => subscribeRemote(caller?.transport === "phone"
        // The phone app shows finished messages only, so the ones still being written would cost it data for nothing.
        ? (event, payload) => { if (event !== IPC_EVENTS.reply && (event !== IPC_EVENTS.approval || phoneApprovals([payload as ApprovalRequest], runsBeside).length)) emit(event, payload); }
        : emit),
      onChange: remoteChanged,
      ...remoteShareOptions(shareContext),
    });
    const fixed = remotePort(process.env.CAPSULE_REMOTE_PORT);
    return fixed ? start(fixed) : startOnRememberedPort(path.join(app.getPath("userData"), "state", "remote-port"), start);
  },
  remoteChanged,
  () => {
    const phones = phoneSessionFile(path.join(app.getPath("userData"), "remote"));
    phones.clear();
    relaySecretFile(path.join(app.getPath("userData"), "remote")).clear();
    // Off promises every pairing has ended, so a file that would bring one back is an error to show.
    if (phones.load().length > 0) throw new Error("Remote access is off, but the paired phones could not be forgotten. Turn it on and off again to retry.");
  },
);

/* Export, share links and presence: share-ipc connects them; share-scope says what a link may read. */
const shareContext: ShareContext = {
  engine: () => {
    if (!engine) throw new Error("Capsule engine is not ready");
    return engine;
  },
  remote: () => remoteAccess.handle,
  call: (channel, args) => forwardToHandler(channel, args),
  changed: () => send(IPC_EVENTS.state, { command: "remote-updated" }),
  saveDialog: (defaultName) => pickSavePath(defaultName, { title: "Export conversation", buttonLabel: "Export", filters: [{ name: "Markdown", extensions: ["md"] }] }),
};

/*
 * Bonjour for the phone listener, through the system's own dns-sd: no
 * dependency, and the advert lives exactly as long as the child we spawned.
 * Only that child is ever stopped. The TXT record carries the first 16 hex
 * characters of the certificate fingerprint, which identifies this computer
 * to a paired phone without being enough to impersonate it.
 */
function advertisePhoneListener(advert: { port: number; fingerprint: string; name: string }): () => void {
  if (process.platform !== "darwin") return () => {};
  let child: ReturnType<typeof spawn> | undefined;
  try {
    child = spawn("/usr/bin/dns-sd", ["-R", advert.name, "_capsule._tcp", "local", String(advert.port),
      `fp=${advert.fingerprint.slice(0, 16)}`, "v=1"], { stdio: "ignore" });
    child.on("error", () => { child = undefined; });
  } catch {
    child = undefined;
  }
  return () => {
    child?.kill();
    child = undefined;
  };
}

/** The name people gave this Mac ("Sam's MacBook Air"), not its network hostname. */
function computerName(): string | undefined {
  if (process.platform !== "darwin") return undefined;
  try {
    return execFileSync("/usr/sbin/scutil", ["--get", "ComputerName"], { encoding: "utf8", timeout: 2_000 }).trim() || undefined;
  } catch {
    return undefined;
  }
}

function remotePort(value?: string): number | undefined {
  if (!value) return undefined;
  const port = Number(value);
  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error("Remote port must be between 1024 and 65535.");
  return port;
}

/*
 * The same handlers the window calls, recorded as they are registered. A
 * separate table for the remote path would be a second definition of what
 * Capsule can do, and the two would drift.
 */
const handlers = new Map<string, (...args: unknown[]) => unknown>();

async function forwardToHandler(channel: string, args: unknown[]): Promise<unknown> {
  if (channel === "rendererReady" || channel === "windowBackground") return true;
  /*
   * A paired device names a channel the way the bridge does — "listSessions",
   * the same word the scope table uses. The handlers are keyed by the wire
   * name ("capsule:listSessions"), so this is where the two meet. Anything
   * that is not a known name is refused rather than guessed at.
   */
  const wireName = IPC_CHANNELS[channel as keyof typeof IPC_CHANNELS];
  const handler = wireName ? handlers.get(wireName) : undefined;
  if (!handler) throw new Error(`Unknown channel ${channel}`);
  return await handler(...args);
}

/*
 * Started from a terminal, the pairing link belongs in that terminal. It is
 * the one place the token can be shown once and read by the person who asked
 * for it.
 */
async function announceRemoteAccess(): Promise<void> {
  const reach = remoteReachFromArgs(process.argv, process.env);
  if (!reach || reach === "off") return;
  await remoteAccess.set(reach);
  const remote = remoteAccess.handle;
  if (!remote) {
    console.error(`Capsule could not start reading from another device: ${remoteAccess.error ?? "unknown"}`);
    return;
  }
  const remotePairingUrl = remoteAccess.pairingUrl = remote.pair(["read"]);
  console.log(`\nCapsule is readable at ${remote.url}`);
  console.log(`Pair a device: ${remotePairingUrl}`);
  console.log("The link works once and expires in five minutes. Read only.\n");
  if (remote.phoneAvailable) {
    console.log(`Pair a phone: ${remote.pair(["read", "control"], "phone")}`);
    console.log("Open it on the phone or paste it into the Capsule app. Works once, for five minutes, and can send messages and answer approvals.\n");
  }
  send(IPC_EVENTS.state, { command: "remote-updated" });
  /*
   * And open it, because a link printed in a terminal is a link somebody has
   * to copy. `--no-open` is for a machine with no browser to open it on, where
   * the printed link is the whole point.
   */
  if (!process.argv.includes("--no-open")) {
    void shell.openExternal(remotePairingUrl).catch(() => {
      console.log("Could not open a browser here — use the link above.");
    });
  }
}

/*
 * A phone's photo or text file. Arguments are already rebuilt and capped by
 * remoteControlArgs; here the bytes are checked against the declared type,
 * written under Capsule's own folder for that thread, and recorded so the
 * phone can attach it — by this path, and only to this thread or channel.
 */
const remoteUploads = new RemoteUploads();
async function saveRemoteUpload(sessionId: string, name: string, mimeType: string, data: string): Promise<MessageAttachment> {
  if (!requireEngine().listChannels().some(({ channel }) => channel.id === sessionId && !channel.endedAt)) requireRemoteThread(sessionId);
  const bytes = Buffer.from(data, "base64");
  if (!bytes.length || bytes.length > UPLOAD_LIMIT_BYTES) throw new Error("That file is empty or over 3 MB.");
  const isJpeg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  if (mimeType === "image/jpeg" && !isJpeg) throw new Error("That photo isn't a JPEG.");
  if (mimeType === "image/png" && !readPngBytes(new Uint8Array(bytes))) throw new Error("That image isn't a PNG.");
  // Other programs accept the mark anywhere in the first kilobyte, so some files start with something else.
  if (mimeType === "application/pdf" && !bytes.subarray(0, 1024).includes("%PDF-")) throw new Error("That file isn't a PDF.");
  if (mimeType.startsWith("text/") || mimeType === "application/json") {
    if (bytes.includes(0)) throw new Error("That file isn't plain text.");
  }
  const directory = path.join(app.getPath("userData"), "attachments", "remote", sessionId.replace(/[^\w-]/gu, "_"));
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const file = path.join(directory, `${randomUUID()}-${name}`);
  await writeFile(file, bytes, { flag: "wx", mode: 0o600 });
  const image = mimeType.startsWith("image/") ? nativeImage.createFromBuffer(bytes) : undefined;
  const thumbnail = image && !image.isEmpty() ? image.resize({ width: 240, quality: "good" }).toDataURL() : undefined;
  const attachment: MessageAttachment = { name, path: file, size: bytes.length, mimeType,
    ...(thumbnail && thumbnail.length <= 96 * 1024 ? { thumbnail } : {}) };
  remoteUploads.add(sessionId, attachment);
  return attachment;
}

function requireRemoteThread(sessionId: string): void {
  if (!engine?.repos.getSession(sessionId)) throw new Error("That conversation isn't on this computer.");
}

/** Whether a run belongs to a side chat rather than a conversation of its own. */
function runsBeside(runId: string): boolean {
  const run = engine?.repos.getRun(runId);
  return isSideChat(run && engine?.repos.getSession(run.sessionId));
}

function subscribeRemote(emit: (event: string, payload: unknown) => void): () => void {
  return desktopEvents.subscribe((event, payload) => {
    if (isRemoteEvent(event)) emit(event, payload);
  });
}

function requireEngine(): CapsuleEngine {
  if (!engine) throw new Error("Capsule engine is not ready");
  return engine;
}

/** Asks for files or folders over the workspace window when there is one. Empty when nothing was chosen. */
async function pickPaths(options: Electron.OpenDialogOptions): Promise<string[]> {
  const window = desktopWindow.current ?? BrowserWindow.getFocusedWindow();
  const picked = window ? await dialog.showOpenDialog(window, options) : await dialog.showOpenDialog(options);
  return picked.canceled ? [] : picked.filePaths;
}

/** Asks where a new file goes, starting in Documents. */
async function pickSavePath(name: string, options: Electron.SaveDialogOptions): Promise<string | undefined> {
  const window = desktopWindow.current ?? BrowserWindow.getFocusedWindow();
  const asked = { defaultPath: path.join(app.getPath("documents"), name), ...options };
  const result = window ? await dialog.showSaveDialog(window, asked) : await dialog.showSaveDialog(asked);
  return result.canceled ? undefined : result.filePath;
}

const CONVERSATION_FILES = [{ name: "Capsule conversation", extensions: ["capsule"] }];

/** The project's folder to start in, or nothing: macOS then opens the last one used. */
function startingIn(projectId: unknown): { defaultPath?: string } {
  const folder = typeof projectId === "string" ? requireEngine().repos.getProject(projectId)?.workingDirectory : undefined;
  return folder ? { defaultPath: folder } : {};
}

function registerIpc(): void {
  const handle = (channel: string, fn: (...args: unknown[]) => unknown, options: { withoutWorkspace?: boolean } = {}) => {
    const guarded = (...args: unknown[]) => {
      if (shutdown.started) throw new Error("Capsule is shutting down.");
      return updateAdmission.run(channel, () => fn(...args));
    };
    handlers.set(channel, guarded);
    ipcMain.handle(channel, async (_event, ...args) => {
      try {
        // Startup, not an error: a call that beat the engine waits for it.
        if (engineStarted && !(options.withoutWorkspace && startFailed)) await engineStarted;
        return await guarded(...args);
      } catch (error) {
        console.error(`IPC ${channel} failed`, error);
        noteRefusal(channel, error);
        throw error;
      }
    });
  };

  /**
   * `handle` with the arguments checked first.
   *
   * The untyped form coerced whatever arrived — `String(id)` turns undefined
   * into the string "undefined", which then reads as a real id and fails much
   * later as an empty result. These reject at the boundary instead, naming the
   * channel and the position, so a renderer bug is reported where it happened.
   */
  const handleArgs = (
    channel: string,
    parsers: ReadonlyArray<ArgParser<unknown>>,
    fn: (...args: never[]) => unknown,
  ) => {
    handle(channel, (...args) => fn(...(parseArgs(channel, parsers, args) as never[])));
  };

  handle(IPC_CHANNELS.listProjects, () => requireEngine().listProjects());
  handle(IPC_CHANNELS.createProject, (input) =>
    requireEngine().createProject(input as Parameters<CapsuleEngine["createProject"]>[0]),
  );
  handle(IPC_CHANNELS.startProject, (name) => requireEngine().startProject(String(name)));
  handle(IPC_CHANNELS.cloneRepository, (input) =>
    requireEngine().cloneRepository(input as Parameters<CapsuleEngine["cloneRepository"]>[0]),
  );
  handleArgs(IPC_CHANNELS.cancelClone, [id], (clone: string) => requireEngine().cancelClone(clone));
  handle(IPC_CHANNELS.listAgents, () => requireEngine().listAgents());
  // The open project too: a skill checked into it is only reachable when the
  // list knows which project is open.
  handleArgs(IPC_CHANNELS.listSkills, [optStr, optStr], (projectId?: string, sessionId?: string) =>
    requireEngine().listSkills(projectId, sessionId),
  );
  handleArgs(IPC_CHANNELS.listSkillFiles, [id, optStr, optStr, optStr], (skillId: string, relative?: string, projectId?: string, sessionId?: string) =>
    requireEngine().listSkillFiles(skillId, relative, projectId, sessionId),
  );
  handleArgs(IPC_CHANNELS.previewSkillFile, [id, str, optStr, optStr], (skillId: string, relative: string, projectId?: string, sessionId?: string) =>
    requireEngine().previewSkillFile(skillId, relative, projectId, sessionId),
  );
  handleArgs(IPC_CHANNELS.listSessions, [optStr], (projectId: string | undefined) =>
    requireEngine().listSessions(projectId),
  );
  handle(IPC_CHANNELS.createSession, (input) =>
    requireEngine().createSession(input as Parameters<CapsuleEngine["createSession"]>[0]),
  );
  handle(IPC_CHANNELS.setSessionWorkspaceMode, (sessionId, mode) =>
    requireEngine().setSessionWorkspaceMode(String(sessionId), mode === "worktree" ? "worktree" : "local"),
  );
  handleArgs(IPC_CHANNELS.renameSession, [id, str], (sessionId: string, title: string) =>
    requireEngine().renameSession(sessionId, title),
  );
  handleArgs(IPC_CHANNELS.setSessionTurnMode, [id, str], (sessionId: string, mode: string) =>
    requireEngine().setSessionTurnMode(sessionId, mode as import("@capsule/shared").TurnMode),
  );
  handleArgs(IPC_CHANNELS.setSessionModel, [id, str, optStr], (sessionId: string, model: string, agentId: string | undefined) =>
    requireEngine().setSessionModel(sessionId, model, agentId),
  );
  handleArgs(IPC_CHANNELS.pauseSession, [id], async (sessionId: string) => {
    const session = await requireEngine().pauseSession(sessionId);
    if (session.workingDirectory) stopTerminalsIn(session.workingDirectory);
    return session;
  });
  handleArgs(IPC_CHANNELS.resumeSession, [id], (sessionId: string) => requireEngine().resumeSession(sessionId));
  handle(IPC_CHANNELS.setSessionTags, (sessionId, tags) => {
    if (!Array.isArray(tags) || tags.length > 64) throw new Error("Invalid tags");
    return requireEngine().setSessionTags(String(sessionId), tags.map(String));
  });
  handleArgs(IPC_CHANNELS.renameTag, [str, str], (from: string, to: string) => requireEngine().renameTag(from, to));
  handleArgs(IPC_CHANNELS.deleteTag, [str], (tag: string) => requireEngine().deleteTag(tag));
  handleArgs(IPC_CHANNELS.keepSession, [id], (sessionId: string) => requireEngine().keepSession(sessionId));
  handleArgs(IPC_CHANNELS.listGithubIssues, [id], (projectId: string) => requireEngine().listGithubIssues(projectId));
  handleArgs(IPC_CHANNELS.archiveSession, [id], (sessionId: string) => {
    const session = requireEngine().archiveSession(sessionId);
    backgroundBrowsers.close(sessionId);
    return session;
  });
  handleArgs(IPC_CHANNELS.restoreSession, [id], (sessionId: string) => requireEngine().restoreSession(sessionId));
  handleArgs(IPC_CHANNELS.inspectSessionRemoval, [id], async (sessionId: string) => {
    const removal = await requireEngine().inspectSessionRemoval(sessionId);
    return removal && { ...removal, busyTerminals: await busyTerminals(terminalsIn(removal.path).flatMap((item) => terminals.get(item) ?? []), process.platform) };
  });
  handleArgs(IPC_CHANNELS.deleteSession, [id], async (sessionId: string) => {
    const outcome = await requireEngine().deleteSession(sessionId);
    backgroundBrowsers.close(sessionId);
    return outcome;
  });
  handleArgs(IPC_CHANNELS.listMessages, [id], (sessionId: string) =>
    requireEngine().listMessages(sessionId),
  );
  handleArgs(IPC_CHANNELS.messageText, [id], (messageId: string) => requireEngine().messageText(messageId));
  handleArgs(IPC_CHANNELS.messageImage, [id, num, optBool], async (messageId: string, index: number, full: boolean) => {
    const bytes = await requireEngine().readMessageImage(messageId, index);
    if (!bytes) return undefined;
    return conversationPicture(bytes, requireEngine().messageImagePath(messageId, index), Boolean(full));
  });
  handleArgs(IPC_CHANNELS.toolPicture, [id, str, optBool], async (runId: string, pictureId: string, full: boolean) => {
    const file = requireEngine().toolPictureFile(runId, pictureId);
    return file && conversationPicture(await readBoundedFile(file, 10 * 1024 * 1024), file, Boolean(full));
  });
  handle(IPC_CHANNELS.listMessagePage, (sessionId, options) =>
    requireEngine().listMessagePage(
      String(sessionId),
      options as { limit?: number; before?: { createdAt: string; id: string; }; around?: string; } | undefined,
    ),
  );
  handle(IPC_CHANNELS.sendMessage, (input) =>
    requireEngine().sendMessage(input as Parameters<CapsuleEngine["sendMessage"]>[0], "person"),
  );
  handleArgs(IPC_CHANNELS.stopRun, [id], (runId: string) => requireEngine().stopRun(runId));
  handleArgs(IPC_CHANNELS.forceStopRun, [id], (runId: string) => requireEngine().forceStopRun(runId));
  handleArgs(IPC_CHANNELS.getRun, [id], (runId: string) => requireEngine().getRun(runId));
  handleArgs(IPC_CHANNELS.listRuns, [optStr], (sessionId: string | undefined) =>
    requireEngine().listRuns(sessionId),
  );
  handle(IPC_CHANNELS.listRunPage, (query) => requireEngine().listRunPage(query as import("@capsule/shared").RunHistoryQuery | undefined));
  handle(IPC_CHANNELS.listLatestRuns, () => requireEngine().listLatestRuns());
  handleArgs(IPC_CHANNELS.listRunEvents, [id], (runId: string) =>
    requireEngine().listRunEvents(runId),
  );
  handle(IPC_CHANNELS.listRunEventPage, (runId, before) => requireEngine().listRunEventPage(String(runId), before as import("@capsule/shared").RunEventCursor | undefined));
  handleArgs(IPC_CHANNELS.verifyRun, [id, optStr], (runId: string, actionId?: string) => requireEngine().verifyRun(runId, actionId));
  handleArgs(IPC_CHANNELS.cancelVerification, [id], (runId: string) => requireEngine().cancelVerification(runId));
  handleArgs(IPC_CHANNELS.listArtifacts, [optStr], (runId: string | undefined) =>
    requireEngine().listArtifacts(runId),
  );
  handle(IPC_CHANNELS.listApprovals, (status) =>
    requireEngine().listApprovals(status as never),
  );
  handleArgs(IPC_CHANNELS.approvalReach, [id], (approvalId: string) => requireEngine().approvalReach(approvalId));
  handle(IPC_CHANNELS.resolveApproval, (id, decision) =>
    requireEngine().resolveApproval(String(id), decision as never),
  );
  handle(IPC_CHANNELS.readFile, (projectId, relative, root) =>
    requireEngine().readFile(
      String(projectId),
      String(relative),
      root ? String(root) : undefined,
    ),
  );
  handle(IPC_CHANNELS.previewFile, (projectId, relative, root) =>
    requireEngine().previewFile(
      String(projectId),
      String(relative),
      root ? String(root) : undefined,
    ),
  );
  handle(IPC_CHANNELS.mediaAddress, (projectId, relative, root) =>
    mediaFiles.addressFor(requireEngine().mediaFolder(String(projectId), root ? String(root) : undefined), String(relative)));
  handle(IPC_CHANNELS.writeFile, (projectId, relative, content, options) => {
    const given = options as { origin?: "user" | "agent"; expectedRevision?: string; root?: string } | undefined;
    return requireEngine().writeFile(String(projectId), String(relative), String(content), {
      // Only the renderer's own editor calls this channel, and reaching it
      // required a person typing into the file.
      origin: given?.origin ?? "user",
      expectedRevision: given?.expectedRevision,
      root: given?.root || undefined,
    });
  });
  handle(IPC_CHANNELS.listFiles, (projectId, relative, root) =>
    requireEngine().listFiles(
      String(projectId),
      relative ? String(relative) : ".",
      root ? String(root) : undefined,
    ),
  );
  handle(IPC_CHANNELS.openTerminal, (projectId, sessionId) =>
    requireEngine().openTerminal(String(projectId), sessionId ? String(sessionId) : undefined),
  );
  handle(IPC_CHANNELS.terminalStart, (input) => {
    requireEngine().assertLocalCommandsAllowed();
    const request = input as { cwd?: string; cols?: number; rows?: number; };
    const cwd = String(request.cwd ?? "");
    const { id, pid } = openTerminal({ cwd, cols: request.cols, rows: request.rows, lease: () => requireEngine().beginLocalCommand(cwd) });
    return { id, pid, cwd };
  });
  handle(IPC_CHANNELS.terminalInput, (id, data) => {
    // The folder's own project can be stricter than the workspace. A sign-in terminal has no project.
    requireEngine().assertLocalCommandsAllowed(terminalFolders.get(String(id)));
    terminals.get(String(id))?.write(String(data));
    return true;
  });
  // A write channel: a paired read-only viewer cannot release PTY flow.
  handle(IPC_CHANNELS.terminalAcknowledge, (id, sequence) => {
    if (!Number.isSafeInteger(sequence) || Number(sequence) < 0) throw new Error("Invalid terminal acknowledgement");
    terminalOutputs.get(String(id))?.acknowledge(Number(sequence));
    return true;
  });
  handle(IPC_CHANNELS.terminalResize, (id, cols, rows) => {
    terminals.get(String(id))?.resize(Number(cols), Number(rows));
    return true;
  });
  handle(IPC_CHANNELS.terminalStop, (id) => {
    stopTerminal(String(id));
    return true;
  });
  // A project action takes over its old tab only while that shell sits at its prompt.
  handle(IPC_CHANNELS.terminalReady, async (id) => await terminals.get(String(id))?.ready(TERMINAL_READY_MS) ?? false);
  handle(IPC_CHANNELS.terminalIdle, async (id) => await terminals.get(String(id))?.idle() ?? false);
  handle(IPC_CHANNELS.stopProjectAction, (projectId, actionId, sessionId) =>
    requireEngine().stopProjectAction(
      String(projectId),
      String(actionId),
      sessionId ? String(sessionId) : undefined,
    ),
  );
  handle(IPC_CHANNELS.listProjectActionRuns, (projectId, sessionId) =>
    requireEngine().listProjectActionRuns(
      String(projectId),
      sessionId ? String(sessionId) : undefined,
    ),
  );
  handle(IPC_CHANNELS.getStatus, () => requireEngine().getStatus());
  handle(IPC_CHANNELS.getSubsystemStatus, () => requireEngine().getSubsystemStatus());
  handle(IPC_CHANNELS.connectGateway, (url) =>
    requireEngine().connectGateway(url ? String(url) : undefined),
  );
  handle(IPC_CHANNELS.disconnectGateway, () => {
    gatewayWake.disconnected();
    return requireEngine().disconnectGateway();
  });
  handle(IPC_CHANNELS.getSettings, () => requireEngine().getSettings());
  handle(IPC_CHANNELS.updateSettings, async (patch) => {
    const next = await requireEngine().updateSettings(patch as never);
    await applyDesktopSettings(next);
    return next;
  });
  handle(IPC_CHANNELS.getDiagnostics, (): DiagnosticsSnapshot => startFailed
    ? { capsuleVersion: APP_VERSION, electronVersion: process.versions.electron, macosVersion: process.getSystemVersion(),
      gatewayStatus: "disconnected", databaseStatus: "disconnected", log: shareableLog(logFile?.tail(LOG_SHOWN) ?? []) }
    : { ...requireEngine().getDiagnostics(), log: shareableLog(logFile?.tail(LOG_SHOWN) ?? []) }, { withoutWorkspace: true });
  handle(IPC_CHANNELS.search, (query, projectIds, archived) => requireEngine().search(
    String(query), Array.isArray(projectIds) ? projectIds.slice(0, 500).filter((id): id is string => typeof id === "string") : undefined, archived === true));
  handle(IPC_CHANNELS.searchFiles, (projectId, query, root) =>
    requireEngine().searchFiles(
      String(projectId),
      query ? String(query) : "",
      root ? String(root) : undefined,
    ),
  );
  handle(IPC_CHANNELS.pinSession, (id, pinned) =>
    requireEngine().pinSession(String(id), Boolean(pinned)),
  );
  handle(IPC_CHANNELS.answerAgentQuestion, (approvalId, answers, extras) =>
    requireEngine().answerAgentQuestion(String(approvalId), answers, extras && typeof extras === "object" ? extras : undefined),
  );
  handle(IPC_CHANNELS.reorderProjects, (orderedIds) =>
    requireEngine().reorderProjects(Array.isArray(orderedIds) ? orderedIds.map(String) : []),
  );
  handle(IPC_CHANNELS.triageSession, (id, action) =>
    requireEngine().triageSession(String(id), parseThreadTriageAction(action)),
  );
  handle(IPC_CHANNELS.reorderPinnedSessions, (projectId, orderedIds) =>
    requireEngine().reorderPinnedSessions(
      String(projectId),
      Array.isArray(orderedIds) ? orderedIds.map(String) : [],
    ),
  );
  handle(IPC_CHANNELS.validateAttachments, (attachments) =>
    withThumbnails(requireEngine().validateAttachments(
      Array.isArray(attachments)
        ? attachments.map((item) => ({
          name: String((item as { name?: unknown; }).name ?? "attachment"),
          path: String((item as { path?: unknown; }).path ?? ""),
          }))
        : [],
    )),
  );
  handle(IPC_CHANNELS.setPermissionProfile, (id, profile) =>
    requireEngine().setPermissionProfile(String(id), profile as never),
  );
  handle(IPC_CHANNELS.updateProject, (id, patch) =>
    requireEngine().updateProject(String(id), patch as UpdateProjectInput),
  );
  handle(IPC_CHANNELS.deleteProject, async (id) => {
    const projectId = String(id);
    const sessions = requireEngine().listSessions(projectId);
    await requireEngine().deleteProject(projectId);
    for (const session of sessions) backgroundBrowsers.close(session.id);
  });
  handle(IPC_CHANNELS.gitStatus, (projectId, sessionId) =>
    requireEngine().gitStatus(String(projectId), sessionId ? String(sessionId) : undefined),
  );
  handleArgs(IPC_CHANNELS.listPullRequests, [id, optStr, optBool], (projectId: string, sessionId: string | undefined, refresh: boolean) =>
    requireEngine().listPullRequests(projectId, sessionId, refresh),
  );
  handleArgs(IPC_CHANNELS.getCommitDiff, [id, id, optStr], (projectId: string, oid: string, sessionId: string | undefined) =>
    requireEngine().commitDiff(projectId, oid, sessionId),
  );
  handle(IPC_CHANNELS.getPullRequest, (projectId, number, sessionId) =>
    requireEngine().pullRequestDetail(
      String(projectId),
      Number(number),
      sessionId ? String(sessionId) : undefined,
    ),
  );
  handle(IPC_CHANNELS.gitInit, (projectId) => requireEngine().gitInit(String(projectId)));
  handle(IPC_CHANNELS.gitDiff, (projectId, relative, sessionId, options) =>
    requireEngine().gitDiff(
      String(projectId),
      relative ? String(relative) : undefined,
      sessionId ? String(sessionId) : undefined,
      { ignoreWhitespace: optBool((options as { ignoreWhitespace?: unknown } | undefined)?.ignoreWhitespace, IPC_CHANNELS.gitDiff, 3) },
    ),
  );
  handle(IPC_CHANNELS.checkoutBranch, (projectId, branch, sessionId) =>
    requireEngine().checkoutBranch(
      String(projectId),
      String(branch),
      sessionId ? String(sessionId) : undefined,
    ),
  );
  handleArgs(IPC_CHANNELS.gitCommit, [id, str, optStr, commitScope], (projectId: string, message: string, sessionId: string | undefined, scope: GitCommitScope) =>
    requireEngine().gitCommit(projectId, message, sessionId, scope));
  handle(IPC_CHANNELS.gitStage, (projectId, relative, sessionId) =>
    requireEngine().gitStage(
      String(projectId),
      String(relative),
      sessionId ? String(sessionId) : undefined,
    ),
  );
  handleArgs(IPC_CHANNELS.gitUnstage, [id, str, optStr], (projectId: string, relative: string, sessionId?: string) =>
    requireEngine().gitUnstage(projectId, relative, sessionId));
  handle(IPC_CHANNELS.gitDiscard, (projectId, relative, sessionId) =>
    requireEngine().gitDiscard(
      String(projectId),
      String(relative),
      sessionId ? String(sessionId) : undefined,
    ),
  );
  handle(IPC_CHANNELS.gitScopedDiff, (projectId, scope, relative, sessionId, options) => {
    const channel = IPC_CHANNELS.gitScopedDiff;
    return requireEngine().gitScopedDiff(
      id(projectId, channel, 0),
      oneOf("uncommitted", "staged", "unstaged", "branch", "commit")(scope, channel, 1) as GitDiffScope,
      optStr(relative, channel, 2),
      optStr(sessionId, channel, 3),
      {
        ignoreWhitespace: optBool((options as { ignoreWhitespace?: unknown } | undefined)?.ignoreWhitespace, channel, 4),
        whole: optBool((options as { whole?: unknown } | undefined)?.whole, channel, 4),
        base: optStr((options as { base?: unknown } | undefined)?.base, channel, 4),
        commit: optStr((options as { commit?: unknown } | undefined)?.commit, channel, 4),
      },
    );
  });
  handleArgs(IPC_CHANNELS.gitReviewTargets, [id, optStr, optStr], (projectId: string, sessionId: string | undefined, base: string | undefined) =>
    requireEngine().gitReviewTargets(projectId, sessionId, base));
  handleArgs(IPC_CHANNELS.gitCheckHunks, [id, hunkApplies, optStr], (projectId: string, applies: HunkApply[], sessionId?: string) =>
    requireEngine().gitCheckHunks(projectId, applies, sessionId));
  handleArgs(IPC_CHANNELS.gitApplyHunk, [id, hunkApply, optStr], (projectId: string, apply: HunkApply, sessionId?: string) =>
    requireEngine().gitApplyHunk(projectId, apply, sessionId));
  handle(IPC_CHANNELS.gitCreateBranch, (projectId, branch, sessionId) =>
    requireEngine().gitCreateBranch(
      String(projectId),
      String(branch),
      sessionId ? String(sessionId) : undefined,
    ),
  );
  handleArgs(IPC_CHANNELS.gitPush, [id, optStr, optBool], (projectId: string, sessionId?: string, toDefaultBranch?: boolean) =>
    requireEngine().gitPush(projectId, sessionId, { toDefaultBranch }));
  handleArgs(IPC_CHANNELS.gitPull, [id, optStr, oneOf("ff-only", "rebase")], (projectId: string, sessionId: string | undefined, mode: string) =>
    requireEngine().gitPull(projectId, sessionId, mode as GitPullMode));
  handleArgs(IPC_CHANNELS.gitFetch, [id, optStr], (projectId: string, sessionId?: string) =>
    requireEngine().gitFetch(projectId, sessionId));
  handleArgs(IPC_CHANNELS.gitCancel, [id, optStr], (projectId: string, sessionId?: string) =>
    requireEngine().gitCancel(projectId, sessionId));
  handleArgs(IPC_CHANNELS.gitOperation, [id, oneOf("continue", "abort"), optStr], (projectId: string, action: string, sessionId?: string) =>
    requireEngine().gitOperation(projectId, action as "continue" | "abort", sessionId));
  handleArgs(IPC_CHANNELS.gitCreatePullRequest, [id, parseNewPullRequest], (projectId: string, input: NewPullRequestInput) =>
    requireEngine().gitCreatePullRequest(projectId, input));
  handleArgs(IPC_CHANNELS.pullRequestStart, [id, optStr, optStr], (projectId: string, sessionId?: string, base?: string) =>
    requireEngine().pullRequestStart(projectId, sessionId, base));
  handleArgs(IPC_CHANNELS.writeGitText, [id, gitTextRequest, optStr], (projectId: string, request: GitTextRequest, sessionId?: string) =>
    requireEngine().writeGitText(projectId, request, sessionId));
  handleArgs(IPC_CHANNELS.cancelGitText, [id, parseGitTextKind, optStr], (projectId: string, kind: GitTextKind, sessionId?: string) =>
    requireEngine().cancelGitText(projectId, kind, sessionId));
  handle(IPC_CHANNELS.gitMergePullRequest, (projectId, sessionId, target, headCommit) =>
    requireEngine().gitMergePullRequest(
      String(projectId),
      sessionId ? String(sessionId) : undefined,
      target ? String(target) : undefined,
      headCommit ? String(headCommit) : undefined,
    ),
  );
  handleArgs(IPC_CHANNELS.gitSubmitPullRequestReview, [id, parsePullRequestReview, optStr], (projectId: string, review: PullRequestReviewInput, sessionId?: string) =>
    requireEngine().gitSubmitPullRequestReview(projectId, review, sessionId));
  handleArgs(IPC_CHANNELS.gitPullRequestAction, [id, pullRequestAction, optStr], (projectId: string, action: PullRequestAction, sessionId?: string) =>
    requireEngine().gitPullRequestAction(projectId, action, sessionId));
  handle(IPC_CHANNELS.gitMergePullRequestStack, (projectId, action, sessionId) =>
    requireEngine().gitMergePullRequestStack(
      String(projectId),
      action as GitPullRequestStackAction,
      sessionId ? String(sessionId) : undefined,
    ),
  );
  handle(IPC_CHANNELS.gitRebasePullRequestStack, (projectId, action, sessionId) =>
    requireEngine().gitRebasePullRequestStack(
      String(projectId),
      action as GitPullRequestStackAction,
      sessionId ? String(sessionId) : undefined,
    ),
  );
  handle(IPC_CHANNELS.searchContents, (projectId, query, sessionId, options) =>
    requireEngine().searchContents(String(projectId), String(query), typeof sessionId === "string" ? sessionId : undefined, readContentSearch(options)),
  );
  handle(IPC_CHANNELS.listLocalServers, (again) => requireEngine().localServers(again === true));
  /*
   * The Simulator surface. Everything here is a write for a paired viewer:
   * a boot, a tap and a screenshot all reach the machine, and the viewer has
   * no device to show one on.
   */
  handle(IPC_CHANNELS.listSimulators, async () => (await import("./simulator.js")).simulatorInventory());
  handle(IPC_CHANNELS.listSimulatorApps, async (udid) => (await import("./simulator.js")).simulatorApps(udid));
  handle(IPC_CHANNELS.simulatorScreen, async (udid) => (await import("./simulator.js")).simulatorFrame(udid));
  handle(IPC_CHANNELS.simulatorAction, async (udid, action) => (await import("./simulator.js")).simulatorAct(udid, action));
  handle(IPC_CHANNELS.simulatorElements, async (udid) => (await import("./simulator.js")).simulatorElements(udid));
  handle(IPC_CHANNELS.readSimulatorSettings, async (udid) => (await import("./simulator.js")).simulatorSettings(udid));
  handle(IPC_CHANNELS.attachSimulator, async (threadId, udid) => (await import("./simulator.js")).attachSimulator(threadId, udid));
  handle(IPC_CHANNELS.openPath, async (target) => {
    const location = String(target);
    await openLocation(location, shell);
  });
  /*
   * Open in: the list reads what the system reports; opening resolves the
   * target through the engine, which refuses anything outside the project's
   * folders or the conversation's worktree, and only launches a listed app.
   */
  handleArgs(IPC_CHANNELS.listOpenInApps, [optStr, optStr, optStr], async (projectId?: string, sessionId?: string, target?: string) => {
    const engine = requireEngine();
    const location = projectId ? engine.resolveOpenTarget(projectId, sessionId, target) : undefined;
    return (await import("./open-in.js")).openInCatalog(engine.getSettings(), location);
  });
  handle(IPC_CHANNELS.addOpenInApp, async () => {
    const engine = requireEngine();
    const patch = await (await import("./open-in.js")).pickOpenInApp(engine.getSettings(), desktopWindow.current ?? BrowserWindow.getFocusedWindow());
    if (patch) await engine.updateSettings(patch);
    return patch?.openInApps?.at(-1);
  });
  handleArgs(IPC_CHANNELS.openInApp, [str, id, optStr, optStr, optLine], async (appId: string, projectId: string, sessionId?: string, target?: string, line?: number) => {
    const engine = requireEngine();
    const location = engine.resolveOpenTarget(projectId, sessionId, target);
    const { openInCatalog, openWithApp } = await import("./open-in.js");
    await openWithApp(await openInCatalog(engine.getSettings(), location), appId, location, line);
  });
  // The same containment as Open in: only the conversation's folder or something inside the project's folders.
  handleArgs(IPC_CHANNELS.revealInFolder, [id, optStr, optStr], (projectId: string, sessionId?: string, target?: string) => {
    shell.showItemInFolder(requireEngine().resolveOpenTarget(projectId, sessionId, target));
  });
  handleArgs(IPC_CHANNELS.quickLook, [id, optStr, str], (projectId: string, sessionId: string | undefined, target: string) => {
    const location = requireEngine().resolveOpenTarget(projectId, sessionId, target);
    if (process.platform !== "darwin") throw new Error("Quick Look is only on a Mac.");
    desktopWindow.current?.previewFile(location);
  });
  handleArgs(IPC_CHANNELS.copyFile, [id, optStr, str], async (projectId: string, sessionId: string | undefined, target: string) => {
    const location = requireEngine().resolveOpenTarget(projectId, sessionId, target);
    const { copyFileToClipboard, runQuietly } = await import("./file-clipboard.js");
    await copyFileToClipboard(location, { platform: process.platform, writeBuffer: (format, value) => clipboard.writeBuffer(format, value), run: runQuietly });
  });
  handle(IPC_CHANNELS.pickDirectory, async () => {
    const [folder] = await pickPaths({
      title: "Open folder",
      message: "Choose the code folder Capsule should work in",
      buttonLabel: "Open",
      properties: ["openDirectory", "createDirectory"],
    });
    return folder;
  });
  handle(IPC_CHANNELS.pickFiles, (projectId) => pickPaths({ title: "Open files", buttonLabel: "Open", properties: ["openFile", "multiSelections"], ...startingIn(projectId) }));
  handle(IPC_CHANNELS.pickProjectIcon, async (projectId) => {
    const [picture] = await pickPaths({ title: "Choose an icon", buttonLabel: "Choose", properties: ["openFile"], filters: [{ name: "Images", extensions: PROJECT_ICON_EXTENSIONS }], ...startingIn(projectId) });
    return picture;
  });
  /*
   * Composer dictation. These stay out of the remote
   * handler map: only a page of Capsule's own may start the microphone,
   * and partial text goes back to that frame alone.
   */
  const dictationHandler = (channel: string, action: (sender: Electron.WebContents, ...args: unknown[]) => unknown) => ipcMain.handle(channel, (event, ...args) => {
    const window = desktopWindow.current;
    const ours = window && !window.isDestroyed() && event.sender === window.webContents || quickTask.owns(event.sender);
    if (shutdown.started || !ours || event.senderFrame !== event.sender.mainFrame) throw new Error("Dictation is available only in Capsule's own windows.");
    return action(event.sender, ...args);
  });
  /* A read of what the Mac supports; it never opens the microphone. */
  dictationHandler(IPC_CHANNELS.getDictationStatus, () => dictation.status());
  /* The project's file names, unless reading them would keep what is being said waiting. */
  const dictationNames = async (input: unknown): Promise<string[]> => {
    const { projectId, root, words } = maybeRecord(input) ?? {};
    const files = typeof projectId !== "string" ? [] : await Promise.race([
      requireEngine().searchFiles(projectId, "", typeof root === "string" ? root : undefined, 1000).then((found) => found.map((file) => file.name), () => []),
      new Promise<string[]>((resolve) => setTimeout(resolve, 500, [])),
    ]);
    return dictationWords([...(Array.isArray(words) ? words : []), ...files]);
  };
  dictationHandler(IPC_CHANNELS.startDictation, (sender, context) => {
    dictatingPage ??= sender;
    const release = () => dictation.cancel();
    // A preview inside a reply is a frame of its own, and its loading is not a reload of the window.
    const reloaded = ({ isMainFrame, isSameDocument }: { isMainFrame: boolean; isSameDocument: boolean }) => { if (isMainFrame && !isSameDocument) release(); };
    sender.on("did-start-navigation", reloaded);
    sender.once("render-process-gone", release);
    sender.once("destroyed", release);
    return dictation.dictate(dictationNames(context), (payload) => { if (!sender.isDestroyed()) sender.send(IPC_EVENTS.dictation, payload); }).finally(() => {
      if (dictatingPage === sender) dictatingPage = undefined;
      sender.off("did-start-navigation", reloaded);
      sender.off("render-process-gone", release);
      sender.off("destroyed", release);
    });
  });
  dictationHandler(IPC_CHANNELS.finishDictation, () => dictation.finish());
  dictationHandler(IPC_CHANNELS.cancelDictation, () => dictation.cancel());
  dictationHandler(IPC_CHANNELS.openDictationSettings, (_sender, pane) => {
    if (process.platform !== "darwin") return;
    const target = pane === "microphone" ? "com.apple.preference.security?Privacy_Microphone"
      : pane === "speech" ? "com.apple.preference.security?Privacy_SpeechRecognition"
      : pane === "dictation" ? "com.apple.preference.keyboard?Dictation"
      : undefined;
    if (!target) throw new Error("Unknown settings pane.");
    return shell.openExternal(`x-apple.systempreferences:${target}`);
  });
  handle(IPC_CHANNELS.quickTaskShortcut, () => quickTaskKeys.status);
  handle(IPC_CHANNELS.openQuickTask, () => quickTask.show());
  // macOS does not say when it hides a notification, so the way to know is to send one and look.
  handle(IPC_CHANNELS.testNotification, () => {
    if (!Notification.isSupported()) return false;
    new Notification({ title: "Capsule", body: "Notifications are working.", silent: engine?.getSettings().notificationSound === false }).show();
    return true;
  });
  handle(IPC_CHANNELS.openNotificationSettings, async () => {
    const target = process.platform === "darwin" ? "x-apple.systempreferences:com.apple.Notifications-Settings.extension"
      : process.platform === "win32" ? "ms-settings:notifications" : undefined;
    if (target) await shell.openExternal(target);
  });
  handle(IPC_CHANNELS.screenReader, () => app.accessibilitySupportEnabled);
  handle(IPC_CHANNELS.storageUse, async () => ({ ...requireEngine().storageUse(), attachments: (await Promise.all([path.join(app.getPath("userData"), "attachments"), requireEngine().toolPicturesFolder].map(folderBytes))).reduce((sum, bytes) => sum + bytes, 0) }));
  handle(IPC_CHANNELS.compactStorage, () => requireEngine().compactStorage());
  handle(IPC_CHANNELS.clearToolOutput, (idleDays) => {
    if (!CLEAR_OUTPUT_AFTER_DAYS.some((days) => days === idleDays)) throw new Error("Choose how old the conversations must be.");
    return requireEngine().clearToolOutput(idleDays as number);
  });
  // The page the browser pane shows, and undefined when it closes: a stale id
  // would let a tool drive a page nobody is looking at.
  handle(IPC_CHANNELS.registerBrowserView, (webContentsId, threadId, domReady) => {
    if (webContentsId !== undefined && (typeof webContentsId !== "number" || !browserGuestIds.has(webContentsId))) {
      throw new Error("That browser page does not belong to Capsule.");
    }
    browserViewId = typeof webContentsId === "number" ? webContentsId : undefined;
    browserAccess.select(typeof threadId === "string" ? threadId : undefined);
    const contents = browserTarget.contents();
    if (contents && domReady === true) for (const [ready, owner] of browserReady) {
      if (owner === threadId) ready(contents);
    }
    return true;
  });
  handle(IPC_CHANNELS.setBrowserControl, (threadId, allowed) => {
    if (typeof threadId !== "string" || typeof allowed !== "boolean") throw new Error("Invalid browser control request.");
    // The agent's own page makes way for the one the person gives it.
    if (allowed && backgroundBrowsers.isOwn(threadId)) backgroundBrowsers.close(threadId);
    if (allowed && backgroundBrowsers.has(threadId)) throw new Error("This conversation has a background page. Expand Background page to manage its agent access, or close it before controlling the visible page.");
    browserAccess.allow(threadId, allowed);
  });
  handle(IPC_CHANNELS.controlBackgroundBrowser, (owner, command) => {
    if (typeof owner !== "string" || !command || typeof command !== "object") throw new Error("Invalid background browser request.");
    if ((command as { kind?: unknown }).kind === "close") { backgroundBrowsers.close(owner); return { exists: false }; }
    const thread = requireEngine().listSessions().find((item) => item.id === owner && item.state === "active");
    if (!thread) throw new Error("Select an active conversation first.");
    if ((command as { kind?: unknown; allowed?: unknown }).kind === "agent" && (command as { allowed?: unknown }).allowed === true
      && (!thread.harnessId || !isDirectSessionKey(thread.openclawSessionKey))) {
      throw new Error("Start a direct agent in this conversation before allowing background control.");
    }
    browserAccess.revoke(owner);
    return backgroundBrowsers.control(owner, command as import("@capsule/shared").BackgroundBrowserCommand, thread.harnessId);
  });
  handle(IPC_CHANNELS.inspectBackgroundBrowser, (owner) => {
    if (typeof owner !== "string") throw new Error("Select a conversation first.");
    return backgroundBrowsers.inspect(owner, false);
  });
  handle(IPC_CHANNELS.readSharedBrowser, (owner) => {
    if (typeof owner !== "string") throw new Error("Select a conversation first.");
    return backgroundBrowsers.inspect(owner, true);
  });
  const openGuest = (id: unknown) => {
    const guest = typeof id === "number" && browserGuestIds.has(id) ? webContents.fromId(id) : undefined;
    if (!guest || guest.isDestroyed()) throw new Error("That browser page is no longer open.");
    return guest;
  };
  handle(IPC_CHANNELS.clearBrowserData, async (id, kind) => {
    const guest = openGuest(id);
    if (kind !== "cache" && kind !== "storage") throw new Error("Unknown browser data operation.");
    const { clearBrowserData } = await import("./browser-data.js");
    await clearBrowserData(guest.session, kind);
    if (kind === "storage") browserCertificates.clear();
    return true;
  });
  handle(IPC_CHANNELS.allowBrowserCertificate, (id, address) => {
    browserCertificates.allow(openGuest(id), String(address));
    return true;
  });
  handle(IPC_CHANNELS.copyBrowserScreenshot, async (id) => {
    const guest = openGuest(id);
    const { copyBrowserScreenshot } = await import("./browser-clipboard.js");
    await copyBrowserScreenshot(guest, (image) => clipboard.writeImage(image));
    return true;
  });
  handle(IPC_CHANNELS.captureBrowserElement, async (id, rect) => {
    const guest = openGuest(id);
    const { captureElement } = await import("./browser-inspect.js");
    const png = await captureElement(guest, rect);
    if (!png) return undefined;
    const { saveImageAttachment } = await import("./image-attachments.js");
    return saveImageAttachment(path.join(app.getPath("userData"), "attachments"), png);
  });
  handle(IPC_CHANNELS.emulateBrowserDevice, async (id, device, appearance) => {
    const guest = openGuest(id);
    emulateDevice(guest, device);
    await emulateAppearance(guest, appearance ?? "system");
    return true;
  });
  // Kept under userData rather than a temp folder: a prompt can be stashed and
  // picked up days later, and its attachment has to still be there.
  handle(IPC_CHANNELS.saveClipboardImage, async () => {
    const image = clipboard.readImage();
    if (image.isEmpty()) return undefined;
    const dir = path.join(app.getPath("userData"), "attachments");
    const { saveImageAttachment } = await import("./image-attachments.js");
    return saveImageAttachment(dir, image.toPNG());
  });
  handle(IPC_CHANNELS.saveImageAttachment, async (png) => {
    const bytes = readPngBytes(png);
    if (!bytes) throw new Error("That image couldn't be attached. Paste a PNG under 25 MB.");
    const { saveImageAttachment } = await import("./image-attachments.js");
    return saveImageAttachment(path.join(app.getPath("userData"), "attachments"), bytes);
  });
  handle(IPC_CHANNELS.saveTextAttachment, async (text, name) => {
    const { saveTextAttachment } = await import("./text-attachments.js");
    return saveTextAttachment(path.join(app.getPath("userData"), "attachments"), text, name);
  });
  handle(IPC_CHANNELS.fetchUrlContext, async (url) => {
    if (typeof url !== "string" || url.length > 4_096) throw new Error("Type a web address.");
    const { fetchUrlContext } = await import("@capsule/core");
    return fetchUrlContext(url);
  });
  handle(IPC_CHANNELS.runComposerCommand, (projectId, command, sessionId) =>
    requireEngine().runComposerCommand(String(projectId), String(command ?? ""), typeof sessionId === "string" ? sessionId : undefined));
  handle(IPC_CHANNELS.runDiagnostics, (projectId, sessionId) =>
    requireEngine().runDiagnostics(String(projectId), typeof sessionId === "string" ? sessionId : undefined));
  handle(IPC_CHANNELS.listHarnesses, () => requireEngine().listHarnesses());
  handle(IPC_CHANNELS.discoverHarness, (projectId, harnessId, model, sessionId) =>
    requireEngine().discoverHarness(String(projectId), String(harnessId), typeof model === "string" ? model : undefined, typeof sessionId === "string" ? sessionId : undefined));
  handle(IPC_CHANNELS.doctorHarness, (harnessId) =>
    requireEngine().doctorHarness(harnessId as HarnessId),
  );
  registerAgentStore({
    handle,
    emitProgress: (progress) => send(IPC_EVENTS.agentInstallProgress, progress),
    agentsDir: path.join(app.getPath("userData"), "agents"),
    onWindowFocus: (listener) => app.on("browser-window-focus", listener),
    windowFocused: () => BrowserWindow.getFocusedWindow() !== null,
  });
  registerAgentSignIn({ handle, engine: requireEngine, startLoginTerminal: startAgentLoginTerminal });
  handle(IPC_CHANNELS.dedicateHarness, (projectId, harnessId) =>
    requireEngine().dedicateHarness(String(projectId), harnessId as HarnessId),
  );
  handle(IPC_CHANNELS.undedicateHarness, (projectId) =>
    requireEngine().undedicateHarness(String(projectId)),
  );
  handle(IPC_CHANNELS.spawnHarness, (input) =>
    requireEngine().spawnHarness(input as SpawnHarnessInput),
  );
  handle(IPC_CHANNELS.cancelHarness, (sessionId) =>
    requireEngine().cancelHarness(String(sessionId)),
  );
  handle(IPC_CHANNELS.steerHarness, (sessionId, instruction) =>
    requireEngine().steerHarness(String(sessionId), String(instruction)),
  );
  handle(IPC_CHANNELS.closeHarness, (sessionId) =>
    requireEngine().closeHarness(String(sessionId)),
  );
  handle(IPC_CHANNELS.harnessStatus, (sessionId) =>
    requireEngine().harnessStatus(String(sessionId)),
  );
  handle(IPC_CHANNELS.contextBreakdown, (sessionId) => requireEngine().contextBreakdown(String(sessionId)));
  handle(IPC_CHANNELS.stopBackgroundTask, (sessionId, taskId) => requireEngine().stopBackgroundTask(String(sessionId), String(taskId)));
  handle(IPC_CHANNELS.setHarnessOption, (patch) =>
    requireEngine().setHarnessOption(patch as HarnessOptionPatch),
  );
  handle(IPC_CHANNELS.setHarnessConfig, (sessionId, configId, value) => {
    if (typeof sessionId !== "string" || typeof configId !== "string" || (typeof value !== "string" && typeof value !== "boolean")) throw new Error("Invalid agent setting.");
    return requireEngine().setHarnessConfig(sessionId, configId, value);
  });
  handle(IPC_CHANNELS.listHarnessSessions, (projectId) =>
    requireEngine().listHarnessSessions(projectId ? String(projectId) : undefined),
  );
  handle(IPC_CHANNELS.installSkill, (skill) =>
    requireEngine().installSkill(skill as Parameters<CapsuleEngine["installSkill"]>[0]),
  );
  handle(IPC_CHANNELS.uninstallSkill, (skillId) =>
    requireEngine().uninstallSkill(String(skillId)),
  );
  handleArgs(IPC_CHANNELS.resetSettingsSection, [id], async (section: string) => {
    const next = await requireEngine().resetSettingsSection(section);
    await applyDesktopSettings(next);
    return next;
  });
  // A change any of these makes reaches the desktop through the engine's
  // "config-updated" event, the same way a hand edit to a file does.
  handleArgs(IPC_CHANNELS.configGetEffective, [optStr], (projectId?: string) => requireEngine().getConfigSnapshot(projectId));
  handleArgs(IPC_CHANNELS.configGetDiagnostics, [optStr], (projectId?: string) => requireEngine().getConfigDiagnostics(projectId));
  handleArgs(IPC_CHANNELS.configSetValue, [setConfigValueInput], (input: import("@capsule/shared").SetConfigValueInput) =>
    requireEngine().setConfigValue(input));
  handleArgs(IPC_CHANNELS.configOpenFile, [configFileTarget], async (target: import("@capsule/shared").ConfigFileTarget) => {
    const location = requireEngine().configFilePath(target);
    const failure = await shell.openPath(location);
    if (failure) throw new Error(failure);
    return location;
  });
  handleArgs(IPC_CHANNELS.configTrust, [id, bool, optIds], (projectId: string, trusted: boolean, shown?: string[]) => requireEngine().trustProject(projectId, trusted, shown));
  handleArgs(IPC_CHANNELS.configReload, [optStr], (projectId?: string) => requireEngine().reloadConfig(projectId));
  handleArgs(IPC_CHANNELS.configEditPermissionRule, [permissionRuleEdit], (edit: import("@capsule/shared").PermissionRuleEdit) =>
    requireEngine().editPermissionRule(edit));
  handleArgs(IPC_CHANNELS.commandsList, [optStr], (projectId?: string) => requireEngine().listCommands(projectId));
  handleArgs(IPC_CHANNELS.commandsExpand, [commandExpandInput], (input: import("@capsule/shared").CommandExpandInput) =>
    requireEngine().expandCommand(input));
  handleArgs(IPC_CHANNELS.appRestart, [appRestartInput], (input: { safeMode: boolean }) => restartWithSafeMode(input.safeMode));
  handleArgs(IPC_CHANNELS.keybindingsSet, [keybindingEdit], (edit: import("@capsule/shared").KeybindingEdit) => requireEngine().editKeybindings(edit));
  handleArgs(IPC_CHANNELS.mcpTest, [mcpTestInput], (input: import("@capsule/shared").McpTestInput) => requireEngine().testMcpServer(input));
  handleArgs(IPC_CHANNELS.mcpSignIn, [mcpTestInput], (input: import("@capsule/shared").McpTestInput) => requireEngine().signInToMcpServer(input));
  handleArgs(IPC_CHANNELS.mcpSignOut, [mcpTestInput], (input: import("@capsule/shared").McpTestInput) => requireEngine().signOutOfMcpServer(input));
  handleArgs(IPC_CHANNELS.mcpAdd, [mcpAddInput], (input: import("@capsule/shared").McpAddInput) => requireEngine().addMcpServer(input));
  handleArgs(IPC_CHANNELS.mcpRemove, [mcpServerName], (name: string) => requireEngine().removeMcpServer(name));
  handleArgs(IPC_CHANNELS.mcpSetEnabled, [mcpEnabledInput], (input: import("@capsule/shared").McpEnabledInput) => requireEngine().setMcpServerEnabled(input));
  handleArgs(IPC_CHANNELS.statusLineRun, [statusLineRequest], (input: import("@capsule/shared").StatusLineRequest) => requireEngine().runStatusLine(input));
  handleArgs(IPC_CHANNELS.automationsRunNow, [automationKeyInput], (input: import("@capsule/shared").AutomationKeyInput) => requireEngine().runAutomationNow(input));
  handleArgs(IPC_CHANNELS.automationsSetEnabled, [automationEnabledInput], (input: import("@capsule/shared").AutomationEnabledInput) => requireEngine().setAutomationEnabled(input));
  handleArgs(IPC_CHANNELS.automationsDismissMissed, [automationKeyInput], (input: import("@capsule/shared").AutomationKeyInput) => requireEngine().dismissMissedAutomation(input));
  handleArgs(IPC_CHANNELS.automationsCreate, [automationCreateInput], (input: import("@capsule/shared").AutomationCreateInput) => requireEngine().createAutomation(input));
  handleArgs(IPC_CHANNELS.automationsUpdate, [automationUpdateInput], (input: import("@capsule/shared").AutomationUpdateInput) => requireEngine().updateAutomation(input));
  handleArgs(IPC_CHANNELS.automationsRemove, [automationKeyInput], (input: import("@capsule/shared").AutomationKeyInput) => requireEngine().removeAutomation(input));
  // A folder or zip is picked here, so the renderer never names a path to read.
  handleArgs(IPC_CHANNELS.pluginsInspect, [pluginsInspectInput], async (input: import("@capsule/shared").PluginsInspectInput) => {
    if (input.from === "git") return requireEngine().inspectPlugin({ kind: "git", url: input.url! });
    const [chosen] = await pickPaths(input.from === "zip"
      ? { title: "Install plugin from zip", buttonLabel: "Inspect", properties: ["openFile"], filters: [{ name: "Zip", extensions: ["zip"] }] }
      : { title: input.from === "dev" ? "Load plugin folder for development" : "Choose plugin folder", buttonLabel: input.from === "dev" ? "Load" : "Inspect", properties: ["openDirectory"] });
    return chosen ? requireEngine().inspectPlugin({ kind: input.from, path: chosen }) : undefined;
  });
  handleArgs(IPC_CHANNELS.pluginsInstall, [pluginsInstallInput], (input: import("@capsule/shared").PluginsInstallInput) => requireEngine().installPlugin(input));
  handleArgs(IPC_CHANNELS.pluginsDiscard, [pluginToken], (token: string) => requireEngine().discardPluginInspection(token));
  handleArgs(IPC_CHANNELS.pluginsSetEnabled, [pluginsEnabledInput], (input: { name: string; enabled: boolean }) => requireEngine().setPluginEnabled(input));
  handleArgs(IPC_CHANNELS.pluginsConfigure, [pluginsConfigureInput], (input: import("@capsule/shared").PluginsConfigureInput) => requireEngine().configurePlugin(input));
  handleArgs(IPC_CHANNELS.pluginsUninstall, [pluginName], (name: string) => requireEngine().uninstallPlugin(name));
  handleArgs(IPC_CHANNELS.profilesCreate, [profileCreateInput], async (input: import("@capsule/shared").ProfileCreateInput) => {
    const file = requireEngine().createProfile(input);
    const failure = await shell.openPath(file);
    if (failure) throw new Error(failure);
    return file;
  });
  // A file pick happens here, so the renderer never names a path to read.
  handleArgs(IPC_CHANNELS.themesImport, [themeImportInput], async (input: import("@capsule/shared").ThemeImportInput): Promise<import("@capsule/shared").ThemeImportResult> => {
    if (input.from === "share") return requireEngine().importTheme({ kind: "share", text: input.text });
    if (input.from === "dropped") return requireEngine().importTheme({ kind: "file", text: input.text, name: input.name });
    const [file] = await pickPaths({ title: "Import theme", buttonLabel: "Import", properties: ["openFile"], filters: [{ name: "Theme", extensions: ["json"] }] });
    if (!file) return { imported: false };
    if (statSync(file).size > MAX_THEME_FILE_BYTES) throw new Error("A theme file is at most 256 KB.");
    return requireEngine().importTheme({ kind: "file", text: readFileSync(file, "utf8"), name: path.basename(file) });
  });
  handle(IPC_CHANNELS.backdropChooseImage, async () => {
    const [file] = await pickPaths({ title: "Choose backdrop image", buttonLabel: "Choose", properties: ["openFile"], filters: [{ name: "Images", extensions: ["png", "jpg", "jpeg", "webp", "gif"] }] });
    return file ? requireEngine().importBackdropImage(file) : undefined;
  });
  /*
   * Both routes, one answer. The updater knows whether this build can replace
   * itself; the GitHub check knows what the latest release is even when that
   * release shipped no update feed, which every one before 0.3.0 did.
   */
  // Reachable when the workspace could not open: a newer version may be what it needs.
  const withoutWorkspace = { withoutWorkspace: true };
  handle(IPC_CHANNELS.checkForUpdates, checkDesktopUpdates, withoutWorkspace);
  /*
   * What is already known, for the renderer that just heard the status change.
   * Never a new check: progress events arrive many times a second, GitHub
   * allows sixty requests an hour, and a check resets the running download.
   */
  handle(IPC_CHANNELS.updateStatus, currentUpdateStatus, withoutWorkspace);
  handle(IPC_CHANNELS.downloadUpdate, async () => {
    await ensureUpdater().download();
    return currentUpdateStatus();
  }, withoutWorkspace);
  handle(IPC_CHANNELS.installUpdate, (when?: unknown) => updateRestart.request(when), withoutWorkspace);
  handle(IPC_CHANNELS.sourceControlTools, () => requireEngine().sourceControlTools());
  /*
   * Host conditions, all from Electron's powerMonitor. Worth reporting next to
   * the process table because they explain it: a machine on battery in a
   * serious thermal state is throttling, and a slow agent turn is the symptom
   * rather than the cause.
   */
  handle(IPC_CHANNELS.hostState, () => {
    const idleSeconds = powerMonitor.getSystemIdleTime();
    return {
      onBattery: powerMonitor.isOnBatteryPower(),
      // 60s is the threshold for "idle"; below it the user is still here.
      idleState: powerMonitor.getSystemIdleState(60),
      idleSeconds,
      thermalState: powerMonitor.getCurrentThermalState(),
    };
  });

  handle(IPC_CHANNELS.processMetrics, () => latestSample ?? sampleResources());
  handle(IPC_CHANNELS.processHistory, () => [...resourceHistory]);
  handle(IPC_CHANNELS.windowBackground, (color) => {
    if (!isHexColor(color)) return false;
    if (paintedBackground === color) return true;
    paintedBackground = color;
    const mainWindow = desktopWindow.current;
    if (mainWindow) {
      // The frame behind the app while it is resized or restored.
      mainWindow.setBackgroundColor(color);
      saveWindowState(mainWindow);
    }
    return true;
  });
  handle(IPC_CHANNELS.terminalCommandStatus, () => terminalAccess.status);
  handle(IPC_CHANNELS.remoteStatus, () => {
    const pairingUrl = remoteAccess.pairingUrl;
    // A link used or run out is no longer something to offer.
    const pairingExpiresAt = pairingUrl ? remoteAccess.handle?.pairingOpenUntil(pairingUrl) : undefined;
    return {
    reach: remoteAccess.reach,
    ...(remoteReachFromArgs(process.argv, process.env) !== undefined ? { heldByLaunch: true } : {}),
    controlAvailable: remoteAccess.handle?.controlAvailable ?? false,
    phoneAvailable: remoteAccess.handle?.phoneAvailable ?? false,
    relay: remoteAccess.handle?.relayStatus(),
    ...(remoteAccess.handle ? { url: remoteAccess.handle.url } : {}),
    ...(pairingUrl && pairingExpiresAt ? { pairingUrl, pairingExpiresAt, hostedPairingUrl: remoteAccess.handle?.hostedLink(pairingUrl) } : {}),
    ...(process.env.CAPSULE_REMOTE_PUBLIC_URL ? { fixedPublicUrl: process.env.CAPSULE_REMOTE_PUBLIC_URL } : {}),
    ...(remoteAccess.error ? { error: remoteAccess.error } : {}),
    devices: (remoteAccess.handle?.sessions() ?? []).map((session) => ({
      id: session.id,
      label: session.label,
      ...(session.transport ? { transport: session.transport } : {}),
      ...(session.hosted ? { hosted: true } : {}),
      scopes: session.scopes,
      createdAt: session.createdAt,
      connected: session.connected,
      lastSeenAt: session.lastSeenAt,
      expiresAt: session.expiresAt,
    })),
    };
  });
  handle(IPC_CHANNELS.analyticsStatus, () => analytics?.status());
  handle(IPC_CHANNELS.remotePair, (access = "read") => {
    const remote = remoteAccess.handle;
    if (!remote) throw new Error("Turn on browser access first.");
    if (access === "phone") {
      // A phone code is shown as a QR code, not kept as the browser link.
      const code = remote.pair(["read", "control"], "phone");
      send(IPC_EVENTS.state, { command: "remote-updated" });
      return code;
    }
    if (access !== "read" && access !== "control") throw new Error("Choose read or conversation control.");
    remoteAccess.pairingUrl = remote.pair(access === "control" ? ["read", "control"] : ["read"]);
    send(IPC_EVENTS.state, { command: "remote-updated" });
    return remoteAccess.pairingUrl;
  });
  handle(IPC_CHANNELS.remoteRevoke, (id) => {
    remoteAccess.handle?.revoke(String(id));
    return true;
  });
  registerShareHandlers(handle, {
    threadMarkdown: IPC_CHANNELS.threadMarkdown,
    exportThreadMarkdown: IPC_CHANNELS.exportThreadMarkdown,
    createShareLink: IPC_CHANNELS.createShareLink,
    listShareLinks: IPC_CHANNELS.listShareLinks,
    revokeShareLink: IPC_CHANNELS.revokeShareLink,
    threadPresence: IPC_CHANNELS.threadPresence,
  }, shareContext);
  // Not through `handle`: it waits for an engine that, here, never started. Desktop only.
  ipcMain.handle(IPC_CHANNELS.flushStorage, (event) => {
    const window = desktopWindow.current;
    if (!window || window.isDestroyed() || event.sender !== window.webContents || event.senderFrame !== window.webContents.mainFrame) throw new Error("Only the desktop window can save its drafts.");
    event.sender.session.flushStorageData();
  });
  ipcMain.handle(IPC_CHANNELS.revealDatabase, () => {
    const file = path.join(userDataDir(), "capsule.sqlite");
    shell.showItemInFolder([file, `${file}-wal`].find((candidate) => existsSync(candidate)) ?? userDataDir());
  });
  // Every other call waits for the start that failed, so trying again has to come from outside it.
  ipcMain.handle(IPC_CHANNELS.retryStartup, async () => {
    if (!startFailed || shutdown.started) return;
    await startEngine();
    if (!shutdown.started) await announceRemoteAccess();
  });
  handle(IPC_CHANNELS.rendererReady, async () => {
    const mainWindow = desktopWindow.current;
    reportZoom();
    if (mainWindow && !mainWindow.isVisible()) firstShow.show(mainWindow);
    mainWindow?.webContents.invalidate();
    windowCommands.rendererReady();
    if (process.env.CAPSULE_SMOKE_TEST) {
      console.log("capsule: workspace ready");
      if (mainWindow && !smokeWindowReloaded) {
        smokeWindowReloaded = true;
        setImmediate(() => reloadWorkspace(mainWindow));
        return true;
      }
      if (!smokeWindowReopened && mainWindow) {
        await checkWorkspacePaint(mainWindow);
        console.log("capsule: reloaded workspace ready");
      }
      // Exercise normal shutdown after acknowledging the renderer, not a
      // signal that bypasses before-quit and leaves cleanup untested.
      setImmediate(() => {
        const afterClose = () => {
          if (desktopWindow.current) throw new Error("Smoke window did not close");
          if (!smokeWindowReopened) {
            smokeWindowReopened = true;
            const payload = { command: "smoke-window-closed" };
            let delivered = false;
            const listener = (channel: string, value: unknown) => {
              if (channel === IPC_EVENTS.state && value === payload) delivered = true;
            };
            const unsubscribe = desktopEvents.subscribe(listener);
            try {
              requireEngine().events.emit("state", payload);
              reportFullscreen();
              if (windowFocused()) throw new Error("Closed window still has focus");
              if (!delivered) throw new Error("Closed window blocked remote events");
            } finally {
              unsubscribe();
            }
            console.log("capsule: closed-window events delivered");
            revealWindow();
            return;
          }
          console.log("capsule: reopened workspace closed before quit");
          app.quit();
        };
        if (process.platform === "darwin" && mainWindow) {
          mainWindow.once("closed", () => setImmediate(afterClose));
          mainWindow.close();
        } else {
          app.quit();
        }
      });
    }
    return true;
  });
  handleArgs(IPC_CHANNELS.usageSummary, [num], (days: number) =>
    requireEngine().usageSummary(days),
  );
  handle(IPC_CHANNELS.providerUsage, () => {
    const reports = requireEngine().providerUsage();
    return { reports, latest: reportedLimits(reports) };
  });
  handle(IPC_CHANNELS.turnDiff, (runId, options) => {
    const value = options as { relative?: unknown; summaryOnly?: unknown; ignoreWhitespace?: unknown; whole?: unknown } | undefined;
    const channel = IPC_CHANNELS.turnDiff;
    return requireEngine().turnDiff(id(runId, channel, 0), { relative: optStr(value?.relative, channel, 1), summaryOnly: optBool(value?.summaryOnly, channel, 1), ignoreWhitespace: optBool(value?.ignoreWhitespace, channel, 1), whole: optBool(value?.whole, channel, 1) });
  });
  handle(IPC_CHANNELS.restoreToTurn, (request) => {
    const channel = IPC_CHANNELS.restoreToTurn;
    const value = request && typeof request === "object" ? request as { runId?: unknown; scope?: unknown } : {};
    if (value.scope !== "files" && value.scope !== "conversation" && value.scope !== "both") throw new Error("Choose files, conversation or both.");
    return requireEngine().restoreToTurn({ runId: id(value.runId, channel, 0), scope: value.scope });
  });
  handleArgs(IPC_CHANNELS.redoRestore, [id], (sessionId: string) => requireEngine().redoRestore(sessionId));
  handleArgs(IPC_CHANNELS.redoPoint, [id], (sessionId: string) => requireEngine().redoPoint(sessionId) ?? null);
  handle(IPC_CHANNELS.compareCheckpoint, (runId, options) => {
    const value = options as { relative?: unknown; summaryOnly?: unknown } | undefined;
    const channel = IPC_CHANNELS.compareCheckpoint;
    return requireEngine().compareCheckpoint(id(runId, channel, 0), { relative: optStr(value?.relative, channel, 1), summaryOnly: optBool(value?.summaryOnly, channel, 1) });
  });
  handle(IPC_CHANNELS.forkSession, (input) => {
    const channel = IPC_CHANNELS.forkSession;
    const value = input && typeof input === "object" ? input as { sessionId?: unknown; runId?: unknown; workspace?: unknown } : {};
    if (value.workspace !== "same" && value.workspace !== "worktree") throw new Error("Choose the same folder or a new worktree.");
    return requireEngine().forkSession({ sessionId: id(value.sessionId, channel, 0), runId: id(value.runId, channel, 0), workspace: value.workspace });
  });
  handleArgs(IPC_CHANNELS.forkBranches, [id], (sessionId: string) => requireEngine().forkBranches(sessionId));
  handleArgs(IPC_CHANNELS.listImportableSessions, [id], (projectId: string) => requireEngine().listImportableSessions(projectId));
  handle(IPC_CHANNELS.suggestProjects, () => requireEngine().suggestProjects());
  handle(IPC_CHANNELS.importSession, (input) => {
    const channel = IPC_CHANNELS.importSession;
    const value = input && typeof input === "object" ? input as { projectId?: unknown; agent?: unknown; nativeSessionId?: unknown } : {};
    if (!isImportAgentId(value.agent)) throw new Error("Choose an agent Capsule can import from.");
    return requireEngine().importSession({ projectId: id(value.projectId, channel, 0), agent: value.agent, nativeSessionId: str(value.nativeSessionId, channel, 0) });
  });
  handleArgs(IPC_CHANNELS.saveConversation, [id], async (sessionId: string) => {
    const session = requireEngine().repos.getSession(sessionId);
    if (!session) throw new Error("That conversation no longer exists.");
    const name = `${safeFileName(session.title).slice(0, 80) || "Conversation"}.capsule`;
    const file = await pickSavePath(name, { title: "Continue on another computer", buttonLabel: "Save", filters: CONVERSATION_FILES });
    return file && { name: path.basename(file), ...await requireEngine().saveConversation(sessionId, file) };
  });
  handleArgs(IPC_CHANNELS.openConversation, [id], async (projectId: string) => {
    const [file] = await pickPaths({ title: "Open a conversation from another computer", buttonLabel: "Open", properties: ["openFile"], filters: CONVERSATION_FILES });
    return file && requireEngine().openConversation(projectId, file);
  });
  handleArgs(IPC_CHANNELS.getSideChat, [id], (sessionId: string) => requireEngine().getSideChat(sessionId));
  handleArgs(IPC_CHANNELS.startSideChat, [id], (sessionId: string) => requireEngine().startSideChat(sessionId));
  handleArgs(IPC_CHANNELS.clearSessionGoal, [id], (sessionId: string) => requireEngine().clearSessionGoal(sessionId));
  handleArgs(IPC_CHANNELS.endSideChat, [id], (sessionId: string) => requireEngine().endSideChat(sessionId));
  handleArgs(IPC_CHANNELS.handoffDraft, [id], (sessionId: string) => requireEngine().handoffDraft(sessionId));
  handle(IPC_CHANNELS.handoffSession, (input) => {
    const channel = IPC_CHANNELS.handoffSession;
    const value = input && typeof input === "object" ? input as { sessionId?: unknown; harnessId?: unknown; summary?: unknown } : {};
    const harnessId = str(value.harnessId, channel, 0);
    if (!isHarnessId(harnessId)) throw new Error("Choose an agent to continue with.");
    return requireEngine().handoffSession({ sessionId: id(value.sessionId, channel, 0), harnessId, summary: str(value.summary, channel, 0) });
  });
  handleArgs(IPC_CHANNELS.worktreeApplyStatus, [id], (sessionId: string) => requireEngine().worktreeApplyStatus(sessionId));
  handleArgs(IPC_CHANNELS.applyWorktreeToLocal, [id], (sessionId: string) => requireEngine().applyWorktreeToLocal(sessionId));
  handleArgs(IPC_CHANNELS.undoApplyToLocal, [id, str], (sessionId: string, undoRef: string) => requireEngine().undoApplyToLocal(sessionId, undoRef));
  handle(IPC_CHANNELS.rewindSession, (sessionId, messageId, options) => {
    const channel = IPC_CHANNELS.rewindSession;
    const value = options && typeof options === "object" ? options as { restoreFiles?: unknown } : {};
    return requireEngine().rewindSession(id(sessionId, channel, 0), id(messageId, channel, 1), { restoreFiles: optBool(value.restoreFiles, channel, 2) });
  });
  handleArgs(IPC_CHANNELS.getFollowUps, [id], (sessionId: string) => requireEngine().getFollowUps(sessionId));
  handle(IPC_CHANNELS.uploadAttachment, (sessionId, name, mimeType, data) =>
    saveRemoteUpload(String(sessionId), String(name), String(mimeType), String(data)));
  handle(IPC_CHANNELS.updateFollowUps, (sessionId, op) => {
    const channel = IPC_CHANNELS.updateFollowUps;
    const parsed = readFollowUpOp(op);
    if (!parsed) throw new Error("That change to the queued messages couldn't be made. Try again.");
    return requireEngine().updateFollowUps(id(sessionId, channel, 0), parsed);
  });
  handle(IPC_CHANNELS.createBoardCard, (input) => {
    const parsed = readCreateBoardCard(input);
    if (!parsed) throw new Error("That card couldn't be added. Try again.");
    return requireEngine().createBoardCard(parsed);
  });
  handle(IPC_CHANNELS.updateBoardCard, (sessionId, op) => {
    const channel = IPC_CHANNELS.updateBoardCard;
    const parsed = readBoardCardOp(op);
    if (!parsed) throw new Error("That change to the card couldn't be made. Try again.");
    return requireEngine().updateBoardCard(id(sessionId, channel, 0), parsed);
  });
  handle(IPC_CHANNELS.startBestOfN, (input) => {
    const parsed = readStartBestOfN(input);
    if (!parsed) throw new Error("Pick two to four agents and write a prompt.");
    return requireEngine().startBestOfN(parsed);
  });
  handle(IPC_CHANNELS.listThreadGroups, () => requireEngine().listThreadGroups());
  handleArgs(IPC_CHANNELS.compareThreadGroup, [id], (groupId: string) => requireEngine().compareThreadGroup(groupId));
  handleArgs(IPC_CHANNELS.keepCandidate, [id, id], (groupId: string, sessionId: string) => requireEngine().keepCandidate(groupId, sessionId));
  handleArgs(IPC_CHANNELS.setAsideCandidates, [id], (groupId: string) => requireEngine().setAsideCandidates(groupId));
  handleArgs(IPC_CHANNELS.listProjectNotes, [id], (projectId: string) => requireEngine().listProjectNotes(projectId));
  handle(IPC_CHANNELS.updateProjectNotes, (projectId, op) => {
    const parsed = readProjectNoteOp(op);
    if (!parsed) throw new Error("That change to the notes couldn't be made. Try again.");
    return requireEngine().updateProjectNotes(id(projectId, IPC_CHANNELS.updateProjectNotes, 0), parsed);
  });
  handle(IPC_CHANNELS.listTeams, () => requireEngine().listTeams());
  handle(IPC_CHANNELS.startTeam, (input) => {
    const parsed = readStartTeam(input);
    if (!parsed) throw new Error("Pick two to four agents and write what the team should do.");
    return requireEngine().startTeam(parsed);
  });
  handle(IPC_CHANNELS.updateTeam, (teamId, op) => {
    const parsed = readTeamOp(op);
    if (!parsed) throw new Error("That didn't reach the team. Try again.");
    return requireEngine().updateTeam(id(teamId, IPC_CHANNELS.updateTeam, 0), parsed);
  });
  handle(IPC_CHANNELS.listChannels, () => requireEngine().listChannels());
  handle(IPC_CHANNELS.readChannel, (channelId, limit) =>
    requireEngine().readChannel(id(channelId, IPC_CHANNELS.readChannel, 0), Number.isSafeInteger(limit) ? limit as number : undefined));
  handle(IPC_CHANNELS.readChannelThread, (channelId, root) =>
    requireEngine().readChannelThread(id(channelId, IPC_CHANNELS.readChannelThread, 0), Number.isSafeInteger(root) ? root as number : 0));
  handleArgs(IPC_CHANNELS.readTaskReport, [id, num], (channelId: string, seq: number) => requireEngine().readTaskReport(channelId, seq));
  handleArgs(IPC_CHANNELS.channelPicture, [id, num, num, optBool], async (channelId: string, seq: number, index: number, full: boolean) => {
    const file = requireEngine().channelPicturePath(channelId, seq, index);
    return file && conversationPicture(await readBoundedFile(file, 20 * 1024 * 1024), file, Boolean(full));
  });
  handle(IPC_CHANNELS.createChannel, (input) => {
    const parsed = readCreateChannel(input);
    if (!parsed) throw new Error("Give the channel a name and pick at least one agent.");
    return requireEngine().createChannel(parsed);
  });
  handle(IPC_CHANNELS.updateChannel, (channelId, op) => {
    const parsed = readChannelOp(op);
    if (!parsed) throw new Error("That didn't reach the channel. Try again.");
    const changed = requireEngine().updateChannel(id(channelId, IPC_CHANNELS.updateChannel, 0), parsed);
    // Reading the channel is reading what its agents said there.
    if (parsed.type === "seen") void changed.then(({ channel }) => desktopNotices.viewed((sessionId) => channel.members.some((member) => member.sessionId === sessionId) ? new Date().toISOString() : undefined), () => undefined);
    return changed;
  });
  handleArgs(IPC_CHANNELS.deleteChannel, [id], (channelId: string) => requireEngine().deleteChannel(channelId));
  handle(IPC_CHANNELS.startSecondOpinion, (input) => {
    const parsed = readSecondOpinion(input);
    if (!parsed) throw new Error("Pick an agent to review these changes.");
    return requireEngine().startSecondOpinion(parsed);
  });
  handleArgs(IPC_CHANNELS.returnSecondOpinion, [id], (sessionId: string) => requireEngine().returnSecondOpinion(sessionId));
  handleArgs(IPC_CHANNELS.searchSkillCatalog, [str, optBool], (query: string, refresh: boolean) =>
    requireEngine().searchSkillCatalog(query, refresh),
  );
  handleArgs(IPC_CHANNELS.fetchSkillDetail, [id], (skillId: string) =>
    requireEngine().fetchSkillDetail(skillId),
  );
  handleArgs(IPC_CHANNELS.listWorktreeBases, [id], (projectId: string) =>
    requireEngine().listWorktreeBases(projectId),
  );
  const gitRef: ArgParser<GitRefName> = (value) => {
    const ref = parseGitRefName(value);
    if (!ref) throw new Error("That isn't a valid branch name. Pick another branch.");
    return ref;
  };
  handleArgs(IPC_CHANNELS.setSessionWorktreeBase, [id, gitRef], (sessionId: string, ref: GitRefName) =>
    requireEngine().setSessionWorktreeBase(sessionId, ref),
  );
  handle(IPC_CHANNELS.startPullRequestThread, (input) => {
    const parsed = parseStartPullRequestInput(input);
    if (!parsed) throw new Error("That pull request could not be read. Refresh the list and try again.");
    return requireEngine().startPullRequestThread(parsed);
  });

  ipcMain.handle(IPC_CHANNELS.showContextMenu, async (event, payload: PopupMenuRequest) => {
    try {
      return await popupContextMenu(event, payload);
    } catch (error) {
      console.error(`IPC ${IPC_CHANNELS.showContextMenu} failed`, error);
      throw error;
    }
  });
}

/** Both read every conversation, and a busy turn reports many times a second. */
const waitingChanged = coalesce(() => { refreshTrayAttention(); refreshDockBadge(); }, 250);

function bindEngineEvents(): void {
  if (!engine) return;
  engine.events.on("connection", (status) => {
    gatewayWake.observe(status);
    send(IPC_EVENTS.connection, status);
  });
  engine.events.on("run", (run: Run) => {
    activity.turn(run);
    analytics?.observeRun(run, () => engine?.repos.getSession(run.sessionId));
    send(IPC_EVENTS.run, run);
    runNotifications.see(run);
    if (run.completedAt) dockProgress.ended(run.id);
    applyKeepAwake(engine?.getSettings());
    waitingChanged();
  });
  engine.events.on("session-woke", (session: Session) => notifyThread(session.id, { kind: "snooze-ended" }));
  engine.events.on("run-event", (event: RunEvent) => {
    send(IPC_EVENTS.run, event);
    if (dockProgress.see(event)) showDockProgress();
  });
  engine.events.on("long-command", notifyLongCommand);
  engine.events.on("message", (message) => send(IPC_EVENTS.message, message));
  engine.events.on("reply", (progress) => send(IPC_EVENTS.reply, progress));
  engine.events.on("state", (payload: { command?: string; sessionId?: string; said?: ChannelNews } | undefined) => {
    send(IPC_EVENTS.state, payload);
    if (payload?.said) notifyChannel(payload.said);
    // Read, settle and snooze change what is waiting; settings may turn the badge off.
    const command = payload?.command;
    if (command === "sessions-updated" || command === "settings-updated" || command === "config-updated") waitingChanged();
    if (command === "provider-usage") reportedLimits();
    if (command === "harness-updated" || command === "harness-configuration") applyKeepAwake(engine?.getSettings());
    if (command === "harness-configuration" && payload?.sessionId) runNotifications.workChanged(payload.sessionId);
    if (command === "sessions-updated") desktopNotices.viewed((sessionId) => engine?.repos.getSession(sessionId)?.lastViewedAt);
    if (command === "config-updated") void applyDesktopSettings(engine?.getSettings());
    if (command === "projects-updated") macAddon?.projectsChanged();
  });
  engine.events.on("approval", (approval: ApprovalRequest) => {
    send(IPC_EVENTS.approval, approval);
    activity.approval(approval, approval.sessionId ?? engine?.getRun(approval.runId)?.sessionId);
    if (approval.status === "pending") notifyApproval(approval);
    else approvalAnswered(approval);
    waitingChanged();
  });
}

function applyNativeTheme(theme: "system" | "dark" | "light" | undefined): void {
  nativeTheme.themeSource = theme === "light" || theme === "dark" ? theme : "system";
}

function applyLaunchAtLogin(enabled: boolean): void {
  if (!app.isPackaged) return;
  try {
    app.setLoginItemSettings({ openAtLogin: enabled });
  } catch (error) {
    console.warn("Launch at login failed", error);
  }
}

function createMenu(): void {
  Menu.setApplicationMenu(Menu.buildFromTemplate(appMenuTemplate({
    mac: process.platform === "darwin",
    appName: app.name,
    safeMode,
    command: (command) => windowCommands.run(command),
    quickTask: () => quickTask.show(),
    restart: restartWithSafeMode,
    reload: () => {
      const window = desktopWindow.current;
      if (!window) return;
      if (window.webContents.isCrashed()) { reloadWorkspace(window); return; }
      void confirmEndingTerminals(window, "reload").then((confirmed) => { if (confirmed) reloadWorkspace(window); });
    },
    closeTab: () => void closeTabOrWindow(),
    zoom: zoomWindow,
    openUrl: (url) => void shell.openExternal(url),
  })));
}

function createTray(): void {
  if (tray) return;
  try {
    const image =
      // Only a Mac recolors a template to suit its menu bar. It finds the sharper file beside this one by itself.
      (process.platform === "darwin" ? loadIcon("trayTemplate.png") : loadIcon("icon.png")?.resize({ width: 32, height: 32, quality: "best" })) ??
      nativeImage.createEmpty();
    if (process.platform === "darwin" && !image.isEmpty()) image.setTemplateImage(true);
    tray = new Tray(image);
    tray.setToolTip("Capsule");
    if (process.platform === "darwin") {
      tray.on("click", (_event, bounds) => { if (!shutdown.started) menuBarPanel.toggle(bounds); });
      tray.on("right-click", () => tray?.popUpContextMenu(Menu.buildFromTemplate(toElectronMenu(trayMenuTemplate(trayInput())))));
    }
    trayMenuShown = undefined;
    buildTrayMenu();
  } catch (error) {
    console.warn("Menu bar extra failed", error);
  }
}

function trayAction(action: TrayAction): void {
  switch (action.kind) {
    case "open-session": windowCommands.run({ command: "open-session", sessionId: action.sessionId }); break;
    case "new-conversation": windowCommands.run({ command: "new-task" }); break;
    case "quick-task": quickTask.show(); break;
    case "show": revealWindow(); break;
    case "settings": windowCommands.run({ command: "settings" }); break;
    case "usage": windowCommands.run({ command: "usage" }); break;
    case "quit": app.quit(); break;
  }
}

function toElectronMenu(items: TrayMenuItem[]): Electron.MenuItemConstructorOptions[] {
  return items.map((item) => ({
    label: item.label,
    sublabel: item.sublabel,
    type: item.type === "submenu" ? undefined : item.type,
    enabled: item.enabled,
    accelerator: item.accelerator,
    // The shortcuts belong to the window; the menu only shows them.
    registerAccelerator: false,
    submenu: item.submenu ? toElectronMenu(item.submenu) : undefined,
    click: item.action ? () => trayAction(item.action!) : undefined,
  }));
}

function trayInput(): TrayMenuInput {
  const input: TrayMenuInput = {
    summary: { items: [], counts: { "needs-input": 0, blocked: 0, ready: 0, running: 0 } },
    sessions: [], latestRuns: [], projectNames: new Map(), canOpenWindow: startup.canOpenWindow,
  };
  // The menu must open whatever the engine is doing.
  try {
    if (engine) {
      const latestRuns = engine.listLatestRunStates();
      const sessions = engine.listSessions();
      return {
        ...input,
        // Latest per thread, as the Dock counts: an old failed turn is history, not something waiting.
        summary: summariseAttention({ sessions, runs: latestRuns }),
        sessions,
        latestRuns,
        projectNames: new Map(engine.listProjects().map((project) => [project.id, project.name])),
      };
    }
  } catch { /* an empty menu still quits and reopens */ }
  return input;
}

let lastLimits: LastLimits | undefined;
/** The last report from each agent. Read as reports arrive too, since one goes with its conversation. */
function reportedLimits(reports = engine?.providerUsage() ?? []) {
  lastLimits ??= new LastLimits(path.join(userDataDir(), "usage-limits.json"));
  return lastLimits.see(reports);
}

/** One of the small pages beside the workspace's own. */
function loadPage(window: BrowserWindow, page: string): void {
  const dev = process.env.ELECTRON_RENDERER_URL;
  void (dev ? window.loadURL(`${dev}/${page}`) : window.loadFile(path.join(__dirname, "../renderer", page)));
}

const menuBarPanel = new MenuBarPanel({
  get preload() { return preloadPath(); },
  load: (window) => loadPage(window, "menu-bar.html"),
  model: () => menuBarModel({
    ...trayInput(),
    approvals: engine?.listApprovals("pending") ?? [],
    eventsOf: (runId) => engine?.listRunEventPage(runId).events ?? [],
    limits: reportedLimits(),
    timeFormat: engine?.getSettings().timeFormat,
  }),
  act: trayAction,
});

/** For what macOS hands over: it can arrive before the workspace is open, or be what started Capsule. */
async function workspaceReady(): Promise<CapsuleEngine> {
  await app.whenReady();
  // The start begins in the turn after readiness.
  await new Promise(setImmediate);
  await engineStarted;
  return requireEngine();
}

const quickTask = new QuickTaskWindow({
  get preload() { return preloadPath(); },
  load: (window) => loadPage(window, "quick-task.html"),
  model: async () => {
    const work = await workspaceReady();
    const used = new Map<string, string>();
    for (const { projectId, createdAt } of work.listSessions()) if (createdAt > (used.get(projectId) ?? "")) used.set(projectId, createdAt);
    const projects = work.listProjects().sort((a, b) => (used.get(b.id) ?? "").localeCompare(used.get(a.id) ?? "")).map((project) => ({ id: project.id, name: project.name, agentId: work.usualAgent(project) }));
    const usual = new Set(projects.map((project) => project.agentId));
    const { agentOverrides } = work.getSettings();
    const agents = (await work.listHarnesses()).filter((harness) => (harnessCanStart(harness) || harness.readiness === "missing_acpx" && harness.runtimeRoute === "direct") && agentEnabled(agentOverrides, harness.id)).map(({ id, name }): { id: string; name: string } => ({ id, name }));
    // A project's own agent is offered even when it cannot start now: starting says what it needs.
    const known = await work.listAgents();
    for (const id of usual) if (!agents.some((agent) => agent.id === id)) agents.push({ id, name: known.find((agent) => agent.id === id)?.name ?? harnessDisplayName(id) });
    return { projects, agents };
  },
  start: async (input) => ({ sessionId: (await (await workspaceReady()).startTask(input)).id }),
  open: (sessionId) => windowCommands.run({ command: "open-session", sessionId }),
  dictating: (page) => dictatingPage === page,
  finishDictation: () => dictation.finish(),
});
const quickTaskKeys = new QuickTaskKeys(() => { if (!shutdown.started) quickTask.toggle(); });

/** Words or files from another app. One folder is a project to open; anything else goes into a new task. */
async function receive({ text, files }: { text: string; files: string[] }): Promise<void> {
  if (shutdown.started) return;
  if (files.length === 1 && statSync(files[0]!, { throwIfNoEntry: false })?.isDirectory()) {
    windowCommands.run({ command: "open-folder", directory: files[0] });
    return;
  }
  const attachments: MessageAttachment[] = [], problems: string[] = [];
  for (const file of files) {
    try { attachments.push(...(await workspaceReady()).validateAttachments([{ name: path.basename(file), path: file }])); } catch (error) { problems.push(describeError(error)); }
  }
  quickTask.show({ text, files: await withThumbnails(attachments), ...(problems.length ? { problem: problems.join(" ") } : {}) });
}

let macAddon: ReturnType<typeof loadMacAddon>;
function startMacAddon(): void {
  if (process.platform !== "darwin") return;
  macAddon = loadMacAddon(app.isPackaged ? path.join(process.resourcesPath, "capsule-mac.node") : path.join(__dirname, "../../native/capsule-mac.node"), {
    ready: async () => { await workspaceReady(); },
    projects: () => requireEngine().listProjects(),
    waiting: () => trayInput().summary,
    start: async (projectId, content) => {
      const session = await requireEngine().startTask({ projectId, content });
      return { agent: harnessDisplayName(session.agentId), project: requireEngine().listProjects().find((project) => project.id === projectId)?.name ?? "Capsule" };
    },
    send: receive,
  });
  // Siri learns the names of the projects there are.
  void workspaceReady().then(() => macAddon?.projectsChanged(), () => undefined);
}

let trayMenuShown: string | undefined;
/** Windows and Linux. On a Mac the icon opens the panel, and a right-click builds this menu as it is opened. */
function buildTrayMenu(): void {
  if (!tray || process.platform === "darwin") return;
  try {
    const items = trayMenuTemplate(trayInput());
    // Most events change nothing here, and a new menu closes one that is open.
    const shown = JSON.stringify(items);
    if (shown === trayMenuShown) return;
    trayMenuShown = shown;
    tray.setContextMenu(Menu.buildFromTemplate(toElectronMenu(items)));
  } catch (error) {
    console.warn("Menu bar menu failed", error);
  }
}

/*
 * Rebuild on every run and approval. A menu bar extra that is right only when
 * it was last opened is worse than one that says nothing.
 */
function refreshTrayAttention(): void {
  if (!tray || !engine) return;
  buildTrayMenu();
  menuBarPanel.refresh();
  try {
    const summary = summariseAttention({ sessions: engine.listSessions(), runs: engine.listLatestRunStates() });
    const label = attentionLabel(summary);
    tray.setToolTip(label ? `Capsule — ${label}` : "Capsule");
    /*
     * A count in the menu bar only when someone is actually needed. "Running"
     * is the app doing its job, and a number that is always there stops being
     * read.
     */
    const waiting = summary.counts["needs-input"] + summary.counts.blocked;
    if (process.platform === "darwin") tray.setTitle(waiting > 0 ? ` ${waiting}` : "");
  } catch {
    // Never let the menu bar take the app down.
  }
}

/** The last start failed, and nothing it opened is still running. */
let startFailed = false;

async function startEngine(): Promise<void> {
  startFailed = false;
  engineStarted = startEngineOnce().catch(async (error: unknown) => {
    console.error("Capsule engine failed to start", error);
    writeLog({ text: "Capsule could not open the workspace", level: "error", detail: describeError(error) });
    await discardEngine();
    startFailed = true;
    // The check normally begins with the workspace, and this is when an update may matter most.
    if (!shutdown.started) scheduleUpdateCheck();
    throw error;
  });
  await engineStarted;
}

/** Closes what a failed start opened, so the next one is not sharing the file with it. */
async function discardEngine(): Promise<void> {
  const half = engine;
  const servers = [browserMcp, simulatorMcp, tasksMcp, notesMcp, teamMcp, channelMcp];
  engine = undefined;
  browserMcp = simulatorMcp = tasksMcp = notesMcp = teamMcp = channelMcp = undefined;
  for (const result of await Promise.allSettled([half?.stop(), ...servers.map((server) => server?.close())])) {
    if (result.status === "rejected") console.error("Could not close a failed start", result.reason);
  }
}

async function startEngineOnce(): Promise<void> {
  // Before anything looks for an agent, but after the window: a slow shell profile must not hold it back.
  await augmentPath();
  await ensureSqliteAbi();
  const { CapsuleEngine } = await import("@capsule/core");
  engine = new CapsuleEngine({
    databasePath: path.join(userDataDir(), "capsule.sqlite"),
    userDataDir: userDataDir(),
    capsuleVersion: APP_VERSION,
    clientVersion: APP_VERSION,
    // CAPSULE_MOCK_RUNTIME=1 runs a development profile on the mock runtime, so
    // turns can be driven without a Gateway or an installed agent.
    ...(process.env.CAPSULE_SMOKE_TEST || process.env.CAPSULE_MOCK_RUNTIME === "1" ? { autoConnect: false } : {}),
    configDir: configDirFor({
      env: process.env,
      home: os.homedir(),
      userData: userDataDir(),
      ownProfile: app.commandLine.hasSwitch("user-data-dir") || Boolean(process.env.CAPSULE_SMOKE_TEST),
    }),
    safeMode,
    skillsDir: app.isPackaged ? path.join(process.resourcesPath, "skills") : path.join(__dirname, "../../skills"),
    onLog: writeLog,
    openPage: (url) => void shell.openExternal(url).catch(() => undefined),
    moveToTrash: (item) => shell.trashItem(item),
    onWorktreeRemoving: (folder) => { stopTerminalsIn(folder, "Stopped because its conversation’s worktree was removed."); },
    shrinkPicture,
    attachments: {
      directory: path.join(app.getPath("userData"), "attachments"),
      usedByDraft: (token) => usedByDraft(desktopWindow.current, token),
    },
    // The Gateway operator token and the skills.sh token; the settings screen
    // calls this the Keychain and now it is one.
    secretEncryptor: {
      isAvailable: () => safeStorage.isEncryptionAvailable() && (process.platform !== "linux" || safeStorage.getSelectedStorageBackend() !== "basic_text"),
      encryptString: (value) => safeStorage.encryptString(value),
      decryptString: (value) => safeStorage.decryptString(value),
    },
  });
  await engine.start();
  analytics = new ProductAnalytics({ identityPath: path.join(userDataDir(), "analytics-id"),
    version: APP_VERSION, platform: process.platform,
    disabled: Boolean(process.env.CAPSULE_SMOKE_TEST || process.env.CAPSULE_ANALYTICS_DISABLED === "1"),
  });
  if (shutdown.started) return;
  /*
   * The browser tools, offered to agents Capsule spawns itself.
   *
   * Started after the engine so its URL exists before any agent is told about
   * it, and best effort: a port that will not bind is a browser the agent
   * cannot use, not a Capsule that will not open.
   */
  try {
    const unavailable = (what: string) => (error: unknown) => { console.warn(`${what} unavailable:`, error instanceof Error ? error.message : error); return undefined; };
    browserMcp = await startBrowserMcpServer((operation) => updateAdmission.run(IPC_CHANNELS.setBrowserControl, operation));
    if (process.platform === "darwin") {
      (await import("./simulator.js")).watchAgentsWorking(desktopHasWork);
      simulatorMcp = await startSimulatorMcpServer((operation) => updateAdmission.run(IPC_CHANNELS.simulatorAction, operation)).catch(unavailable("Simulator tools"));
    }
    /* Board tasks an agent may create from its thread; the engine scopes each call to that thread's project. */
    tasksMcp = await startTasksMcpServer(
      (threadId, name, args) => engine ? engine.callAgentTaskTool(threadId, name, args) : Promise.resolve({ ok: false, detail: "Capsule is closing." }),
      (operation) => updateAdmission.run(IPC_CHANNELS.createBoardCard, operation),
    ).catch(unavailable("Task tools"));
    /* Notes for every conversation in a project; the team board or the channel only for one that is on it. */
    const teamCall = (threadId: string, name: string, args: Record<string, unknown>) =>
      engine ? engine.callTeamTool(threadId, name, args) : Promise.resolve({ ok: false, detail: "Capsule is closing." });
    notesMcp = await startNotesMcpServer(teamCall, (operation) => updateAdmission.run(IPC_CHANNELS.updateProjectNotes, operation)).catch(unavailable("Note tools"));
    teamMcp = await startTeamMcpServer(teamCall, (operation) => updateAdmission.run(IPC_CHANNELS.updateTeam, operation)).catch(unavailable("Team tools"));
    channelMcp = await startChannelMcpServer(teamCall, (operation) => updateAdmission.run(IPC_CHANNELS.updateChannel, operation)).catch(unavailable("Channel tools"));
    engine.offerDirectMcpServers(({ threadId, harnessId }) => {
      if (!threadId || !browserMcp) return { servers: [], dispose: () => {} };
      const tasks = tasksMcp?.register({ threadId });
      const notes = notesMcp?.register({ threadId });
      const on = engine?.boardOf(threadId);
      const board = on && { server: `capsule-${on}`, connection: (on === "team" ? teamMcp : channelMcp)?.register({ threadId }) };
      const local = (name: string, connection: LocalMcpConnection | undefined) => connection ? [{
        type: "http" as const, name, url: connection.url, headers: Object.entries(connection.headers).map(([key, value]) => ({ name: key, value })),
      }] : [];
      const connection = browserMcp.register(browserAccess.target(threadId, harnessId));
      /*
       * The simulator tools reach only the device the user attached in this
       * thread's panel, and only while the setting allows it; both are read
       * at call time, so turning either off cuts a running agent off too.
       */
      const simulator = engine?.getSettings().agentSimulatorAccess === false ? undefined : simulatorMcp?.register({
        threadId,
        allowed: () => engine?.getSettings().agentSimulatorAccess === true,
        used: (udid) => desktopEvents.toWindow(IPC_EVENTS.state, { command: "simulator-used", udid, threadId }),
        wanted: () => desktopEvents.toWindow(IPC_EVENTS.state, { command: "simulator-wanted", threadId }),
      });
      return { servers: [...local("capsule-browser", connection), ...local("capsule-simulator", simulator), ...local("capsule-tasks", tasks), ...local("capsule-notes", notes), ...(board ? local(board.server, board.connection) : [])], dispose: () => { connection.dispose(); simulator?.dispose(); tasks?.dispose(); notes?.dispose(); board?.connection?.dispose(); backgroundBrowsers.revokeAgent(threadId); browserAccess.revoke(threadId); } };
    });
  } catch (error) {
    console.warn("Browser tools unavailable:", error instanceof Error ? error.message : error);
  }
  if (shutdown.started) return;
  bindEngineEvents();
  refreshDockBadge();
  await applyDesktopSettings(engine.getSettings());
  if (shutdown.started) return;
  scheduleUpdateCheck();
  // The first connection was made before anything listened for it.
  const status = await engine.getStatus();
  gatewayWake.observe(status);
  send(IPC_EVENTS.connection, status);
}


/*
 * `capsule://` links.
 *
 * A link is how another app hands work over: a pairing page, a note, a
 * terminal. Only routes the app already has are honoured — a link cannot ask
 * for anything the menu cannot — and an unknown one just brings the window
 * forward rather than failing silently.
 */
const ownsProfile = app.requestSingleInstanceLock();
const startup = new Startup(ownsProfile);
let logFile: LogFile | undefined;
const LOG_SHOWN = 500;
const OPENED_AT = new Date().toISOString();
const pageErrors = new ErrorLimit();
/** Capsule's own notes, kept on disk so there is something to read after a crash. */
function writeLog(note: LogNote): void {
  if (!ownsProfile) return;
  if (!logFile) {
    logFile = new LogFile(path.join(app.getPath("userData"), "logs"));
    const before = logFile.tail(LOG_SHOWN), last = before.at(-1);
    logFile.write({ text: `Capsule ${APP_VERSION} started`, detail: `${process.platform === "darwin" ? "macOS" : process.platform} ${process.getSystemVersion()}` });
    // Closing writes the last line, so any other last line is a crash or a power cut. Versions that did not say they started did not say they closed.
    if (last && last.text !== LAST_WORDS && before.some((entry) => /^Capsule \S+ started$/u.test(entry.text))) logFile.write({ text: "Capsule did not close normally last time", level: "warn", detail: `The last thing it wrote was “${last.text}”` });
  }
  logFile.write(note);
}
const LAST_WORDS = "Capsule closed";
const activity = new ActivityLog(writeLog, (id) => presetFor(id)?.name ?? "The agent");
const refusals = new ErrorLimit();
/** Requests that failed in the window or on a paired device, each once a minute. */
function noteRefusal(channel: string, error: unknown): void {
  if (!shutdown.started && refusals.allows(`${channel} ${String(error)}`)) activity.refused(channel, error);
}
// The monitor only watches: what an uncaught error does to the app is unchanged.
process.on("uncaughtExceptionMonitor", (error) => writeLog({ text: "Capsule crashed", level: "error", detail: describeError(error) }));
process.on("unhandledRejection", (reason) => {
  console.error("Unhandled rejection", reason);
  writeLog({ text: "Something failed that nothing was waiting for", level: "error", detail: describeError(reason) });
});
let smokeWindowReloaded = false;
let smokeWindowReopened = false;

function revealWindow(): void {
  if (!startup.canOpenWindow) return;
  const mainWindow = desktopWindow.current;
  if (!mainWindow) {
    windowCommands.ready = false;
    desktopWindow.current = createWindow();
    return;
  }
  // A page that stopped cannot show or do what was asked for.
  if (mainWindow.webContents.isCrashed()) reloadWorkspace(mainWindow);
  if (mainWindow.isMinimized()) mainWindow.restore();
  firstShow.show(mainWindow);
  mainWindow.focus();
}

function handleDeepLink(raw: string): void {
  if (!ownsProfile || shutdown.started) return;
  const link = readAppLink(raw);
  if (!link) return;
  if (link.command) windowCommands.run(link.command);
  else revealWindow();
}

/*
 * One Capsule per profile.
 *
 * Two instances open the same SQLite file, keep their own idea of which agent
 * sessions are live, both watch the same pull requests, and both try to bind
 * the remote-access port. The second instance hands its argv to the first and
 * quits.
 */
if (!ownsProfile) {
  app.quit();
} else {
  app.on("second-instance", (_event, argv) => {
    revealWindow();
    const url = argv.find((arg) => arg.startsWith(`${APP_SCHEME}://`));
    if (url) handleDeepLink(url);
  });
}

// macOS delivers a link through open-url, which can fire before the app is
// ready. Queue the route until the owning instance has painted its workspace.
app.on("open-url", (event, url) => {
  event.preventDefault();
  handleDeepLink(url);
});

// Dropped on the Dock icon, or opened with Capsule from Finder. It can arrive before the app is ready too.
app.on("open-file", (event, file) => {
  event.preventDefault();
  if (ownsProfile) void receive({ text: "", files: [file] }).catch((error) => console.error("Could not open what was dropped", error));
});

// Once, before the app is ready: a second call would replace the first.
protocol.registerSchemesAsPrivileged([backdropScheme, mediaScheme]);

app.whenReady().then(() => startup.run(async () => {
  app.setName("Capsule");
  // First, so a start that gets stuck shows how far it came.
  writeLog({ text: "Opening the workspace" });
  mediaFiles.serve();
  serveBackdropImages((token) => engine?.config.backdropImage(token));
  if (process.platform === "win32") app.setAppUserModelId("ai.capsule.desktop");
  // A build run from source would take the links away from the installed app, and keep them.
  if (app.isPackaged) app.setAsDefaultProtocolClient(APP_SCHEME);
  loadLocalEnv();
  applyDockIcon();
  registerIpc();
  powerMonitor.on("suspend", () => { dictation.stopAll(); gatewayWake.suspend(); });
  // Started before the window so the renderer's first calls have a promise to
  // wait on, and awaited after so the window still appears while it opens.
  const starting = startEngine();
  startResourceSampling();
  createMenu();
  createTray();
  startMacAddon();
  desktopWindow.current = createWindow();
  const launchLink = process.argv.find((arg) => arg.startsWith(`${APP_SCHEME}://`));
  if (launchLink) handleDeepLink(launchLink);
  // Before the engine has opened: closing the window during a slow start must
  // not leave a Dock icon that does nothing.
  app.on("activate", () => {
    // Hidden browser pages are not the workspace window.
    if (revealOnActivate(desktopWindow.current, windowCommands.ready)) revealWindow();
  });

  /*
   * A socket does not survive a closed lid. Nothing reconnected it, so the
   * Gateway stayed dead after every sleep until someone noticed the offline
   * banner and pressed Connect. Reconnect on wake, and only when it was
   * connected before — an app deliberately left offline stays offline.
   */
  powerMonitor.on("resume", () => {
    remoteAccess.handle?.wakeRelay();
    // Half a minute, for the network to come back.
    if (!shutdown.started && Date.now() - updatesCheckedAt > UPDATE_CHECK_MS) scheduleUpdateCheck(30_000);
    void (async () => {
      try {
        if (shutdown.started || !gatewayWake.shouldReconnect) return;
        const status = await engine?.getStatus();
        if (!status || status.state === "connected") return;
        // Disconnect may have been pressed while the status was read.
        if (!engine?.getSettings().gatewayUrl || !gatewayWake.shouldReconnect) return;
        await engine.connectGateway();
        send(IPC_EVENTS.connection, await engine.getStatus());
      } catch {
        // Still asleep, still offline, or the Gateway is gone. The banner
        // already says so and a manual Connect still works.
      }
    })();
  });
  try {
    await starting;
  } catch {
    // Written down where it failed. The window says so and offers Retry.
    return;
  }
  if (shutdown.started) return;
  await announceRemoteAccess();
})).catch((error) => console.error("Capsule startup failed", error));

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

/*
 * Quitting stops every running agent, and ⌘Q is one key away from ⌘W. Ask
 * first, but only when there is something to lose: a confirmation on an idle
 * app is a dialog that teaches people to dismiss dialogs.
 */
let quitConfirmed = false;
let quitAsking = false;
/** Arguments for the instance that starts once this one has quit, if any. */
let pendingRelaunch: string[] | undefined;

/*
 * Into or out of safe mode. The relaunch is registered only once quitting is
 * settled, so choosing "Keep working" over running turns cancels it too.
 */
function restartWithSafeMode(on: boolean): void {
  if (!on) delete process.env.CAPSULE_SAFE_MODE;
  // A link that started this instance has been followed already.
  pendingRelaunch = relaunchArgs(process.argv.filter((arg) => !arg.startsWith(`${APP_SCHEME}://`)), on);
  app.quit();
}

app.on("will-quit", () => {
  if (pendingRelaunch) app.relaunch({ args: pendingRelaunch });
});
const shutdown = new Shutdown(async () => {
  // It reads the database on a timer.
  menuBarPanel.close();
  quickTask.close();
  quickTaskKeys.release();
  dictation.stopAll();
  // Startup may be opening the database or a server when Quit arrives. Stop
  // those resources after they exist, rather than leaking a late completion.
  await startup.settled();
  await engineStarted?.catch(() => undefined);
  waitingChanged.cancel();
  updateRestart.stop();
  analytics?.stop();
  awake.release();
  if (sampleTimer) clearInterval(sampleTimer);
  clearTimeout(updateTimer);
  runNotifications.stop();
  desktopNotices.clear();
  stopAllTerminals();
  backgroundBrowsers.closeAll();
  const results = await Promise.allSettled([
    ...endingTerminals,
    engine?.stop(), browserMcp?.close(), simulatorMcp?.close(), tasksMcp?.close(), notesMcp?.close(), teamMcp?.close(), channelMcp?.close(), remoteAccess.set("off"), terminalAccess.stop(), import("./simulator.js").then((m) => m.stopSimulators()),
  ]);
  for (const result of results) {
    if (result.status === "rejected") console.error("Capsule shutdown cleanup failed", result.reason);
  }
  writeLog({ text: LAST_WORDS });
  // The window saved its drafts when it was told Capsule is closing. Put them on disk before it goes.
  const window = desktopWindow.current;
  if (window && !window.isDestroyed()) window.webContents.session.flushStorageData();
}, (error) => console.error("Capsule shutdown", error));

app.on("before-quit", (event) => {
  if (!ownsProfile) return;
  if (shutdown.ready) {
    if (process.env.CAPSULE_SMOKE_TEST) console.log("capsule: shutdown complete");
    return;
  }
  event.preventDefault();
  if (shutdown.started) return;
  if (!quitConfirmed) {
    // Agents work on while it asks, and quitting comes back once with the answer.
    if (quitAsking) { revealWindow(); return; }
    quitAsking = true;
    void busyTerminals(terminals.values(), process.platform)
      .then((programs) => confirmQuit(engine?.listActiveRuns().length ?? 0, {
        window: () => desktopWindow.current,
        reveal: revealWindow,
        ask: async (options, window) => (window ? await dialog.showMessageBox(window, options) : await dialog.showMessageBox(options)).response,
      }, programs, engine?.backgroundAgents() ?? 0))
      .then((confirmed) => {
        if (confirmed) { quitConfirmed = true; app.quit(); }
        else pendingRelaunch = undefined;
      })
      .finally(() => { quitAsking = false; });
    return;
  }
  startup.cancel();
  windowCommands.clear();
  send(IPC_EVENTS.state, { command: "app-shutting-down" });
  shutdown.quitWhenDone(() => app.quit(), () => app.exit(0));
});
