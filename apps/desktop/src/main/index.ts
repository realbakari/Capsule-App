import { trayMenuTemplate, type TrayAction, type TrayMenuInput, type TrayMenuItem } from "./tray-menu";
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
  oneOf,
  optStr,
  parseArgs,
  str,
  type ArgParser,
} from "@capsule/contracts";
import path from "node:path";
import { BackgroundBrowsers } from "./background-browsers";
import { PetVoice } from "./pet-voice";
import { ProductAnalytics } from "./analytics";
import { readPngBytes } from "./image-attachments";
import { RemoteUploads, remoteControlArgs, phoneSkillList, UPLOAD_LIMIT_BYTES } from "./remote-control";
import { hunkApplies, hunkApply } from "./hunk-args";
import { commitScope } from "./git-args";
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
  shell,
  webContents,
} from "electron";
import type { CapsuleEngine } from "@capsule/core";
import { isDirectSessionKey } from "@capsule/acp";
import { mergePath, readLoginShellEnvironment } from "@capsule/harness";
import electronUpdater from "electron-updater";
import { readNavigableUrl, type BrowserTarget } from "./browser-tools";
import { externalLinkTarget, isAppDocument } from "./app-navigation";
import { BrowserAccess } from "./browser-access";
import { RunNotifications } from "./run-notifications";
import { DesktopNotices } from "./desktop-notices";
import { observeBrowser } from "./browser-diagnostics";
import { secureBrowserSession } from "./browser-security";
import { startBrowserMcpServer, type BrowserMcpServer } from "./browser-mcp";
import { startSimulatorMcpServer, type SimulatorMcpServer } from "./simulator-mcp";
import { startTasksMcpServer, type TaskTarget } from "./tasks-mcp";
import type { LocalMcpServer } from "./local-mcp";
import { Updater, mergeUpdateStatus, notAppliedVersion, type InstallRecord } from "./updater";
import { UpdateAdmission } from "./update-admission";
import { NativeUpdateStager } from "./native-update-stager";
import { WindowReference } from "./window-reference";
import {
  IPC_CHANNELS,
  isRemoteEvent,
  readFollowUpOp,
  readBoardCardOp,
  readCreateBoardCard,
  readStartBestOfN,
  readRatingValue,
  isNewerRelease,
  pickReleaseAsset,
  PRESET_HARNESSES,
  attentionLabel,
  summariseAttention,
  approvalNotice,
  longCommandNotice,
  noticeChannels,
  runNotice,
  threadShelf,
  type Notice,
  parseThreadTriageAction,
  type MessageAttachment,
  type UpdateCheck,
  IPC_EVENTS,
  type ApprovalRequest,
  type CapsuleSettings,
  type HarnessId,
  type HarnessOptionPatch,
  type MonitoredProcess,
  type PopupMenuRequest,
  type RemoteAccess,
  type ResourceHistoryPoint,
  type ResourceSample,
  type Run,
  type Session,
  type SpawnHarnessInput,
  type GitPullRequestStackAction,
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
} from "@capsule/shared";
import { readAgentProcesses } from "@capsule/filesystem";
import { loadOrCreateTlsIdentity, phonePortFile, phoneSessionFile, startRemoteServer, type RemoteServerHandle } from "@capsule/remote";
import { startPty, TerminalOutputFlow, type PtySession } from "@capsule/terminal";
import { registerAgentStore } from "./agent-store";
import { registerAgentSignIn } from "./agent-sign-in";
import { popupContextMenu } from "./popup-menu";
import { remoteReachFromArgs } from "./remote-args";
import { pluginName, pluginToken, pluginsConfigureInput, pluginsEnabledInput, pluginsInspectInput, pluginsInstallInput, appRestartInput, automationCreateInput, automationEnabledInput, automationKeyInput, statusLineRequest, commandExpandInput, configFileTarget, keybindingEdit, mcpEnabledInput, mcpTestInput, permissionRuleEdit, profileCreateInput, setConfigValueInput, themeImportInput } from "./config-args";
import { registerBackdropScheme, serveBackdropImages } from "./backdrop-protocol";
import { configDirFor, relaunchArgs, safeModeFromArgs } from "./launch-config";
import { RemoteAccessLifecycle } from "./remote-access";
import { registerShareHandlers, remoteShareOptions, type ShareContext } from "./share-ipc";
import { startOnRememberedPort } from "./remote-port";
import {
  DEFAULT_WINDOW_SIZE,
  isHexColor,
  parseWindowState,
  restoreWindowBounds,
  type WindowState,
} from "./window-state";
import { ensureSqliteAbi } from "./sqlite-abi";
import { Shutdown } from "./shutdown";
import { Startup } from "./startup";

const desktopWindow = new WindowReference<BrowserWindow>();
/** Started with built-in defaults only: no settings file, command, hook or theme loads. */
const safeMode = safeModeFromArgs(process.argv, process.env);
let tray: Tray | undefined;
let engine: CapsuleEngine | undefined;
let analytics: ProductAnalytics | undefined;
/*
 * The window is shown before the engine has opened its database, so the
 * renderer's first calls can arrive first. They used to be answered with
 * "Capsule engine is not ready" — a red banner over an empty app on every
 * cold start. They wait for it instead.
 */
let engineStarted: Promise<void> | undefined;
let awakeBlocker: number | undefined;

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
  const candidates = [
    path.join(process.cwd(), ".env.local"),
    path.join(process.cwd(), ".env"),
    path.join(path.resolve(__dirname, "../../.."), ".env.local"),
    path.join(path.resolve(__dirname, "../../.."), ".env"),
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
function augmentPath(): void {
  loadLocalEnv();
  const extras = [
    "/opt/homebrew/bin",
    "/opt/homebrew/sbin",
    "/usr/local/bin",
    path.join(app.getPath("home"), ".local", "bin"),
    path.join(app.getPath("home"), ".claude", "bin"),
    path.join(app.getPath("home"), ".codex", "bin"),
  ].filter((dir) => existsSync(dir));

  const shellEnv = readLoginShellEnvironment();
  process.env.PATH = mergePath(shellEnv.PATH, process.env.PATH, extras.join(path.delimiter));
  // The rest only fills gaps: an explicit value in this process was set on
  // purpose and outranks the shell's.
  for (const [name, value] of Object.entries(shellEnv)) {
    if (name !== "PATH" && !process.env[name]) process.env[name] = value;
  }
}

/**
 * Image attachments, with a thumbnail the composer can actually show.
 *
 * nativeImage does the decoding and the downscale, so a 12MP screenshot
 * becomes a couple of kilobytes rather than being inlined whole. Anything that
 * is not a decodable image, or is too big to be worth reading, simply comes
 * back without one and keeps the generic file chip.
 */
const THUMBNAIL_SOURCE_LIMIT = 20 * 1024 * 1024;

function withThumbnails(attachments: MessageAttachment[]): MessageAttachment[] {
  return attachments.map((attachment) => {
    if (!attachment.mimeType?.startsWith("image/")) return attachment;
    if (attachment.size > THUMBNAIL_SOURCE_LIMIT) return attachment;
    try {
      const image = nativeImage.createFromPath(attachment.path);
      if (image.isEmpty()) return attachment;
      const { width, height } = image.getSize();
      if (!width || !height) return attachment;
      // Height-bounded, so a wide screenshot and a tall one both come back a
      // sensible size for a row of chips.
      const scaled = height > 96 ? image.resize({ height: 96, quality: "good" }) : image;
      return { ...attachment, thumbnail: scaled.toDataURL() };
    } catch {
      // A file we cannot decode is still a perfectly good attachment.
      return attachment;
    }
  });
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
let petWindow: BrowserWindow | undefined;
const petVoice = new PetVoice(app.isPackaged ? path.join(process.resourcesPath, "capsule-voice") : path.join(__dirname, "../../native/capsule-voice"));

/*
 * The pet: a small window that floats over everything and says whether
 * anything wants you.
 *
 * Frameless and transparent, so what shows on the desktop is the capsule and
 * nothing else. It sits at the "floating" level rather than "screen-saver":
 * above ordinary windows, never above a system dialog someone has to answer.
 * It stays out of the Dock and appears without taking focus. Clicking it may
 * take focus so its tray can be operated with the keyboard; moving it uses a
 * separate drag handle rather than swallowing the mascot's click target.
 */
let petPlace: { x: number; y: number } | undefined;
function petBounds(): { x: number; y: number; width: number; height: number } {
  const width = 320;
  const height = 208;
  // Where it was last put, while that spot is still on a display; else bottom right, a little in from the corner.
  if (petPlace) {
    const area = screen.getDisplayMatching({ ...petPlace, width, height }).workArea;
    return {
      width,
      height,
      x: Math.max(area.x, Math.min(petPlace.x, area.x + area.width - width)),
      y: Math.max(area.y, Math.min(petPlace.y, area.y + area.height - height)),
    };
  }
  const area = screen.getPrimaryDisplay().workArea;
  return {
    width,
    height,
    x: Math.round(area.x + area.width - width - 24),
    y: Math.round(area.y + area.height - height - 24),
  };
}

function openPetWindow(): void {
  if (petWindow && !petWindow.isDestroyed()) {
    petWindow.show();
    return;
  }
  petWindow = new BrowserWindow({
    ...petBounds(),
    frame: false,
    transparent: true,
    /*
     * The colour the window paints before the renderer has drawn anything.
     * Without it a transparent window still starts on the platform default
     * and flashes a pale rectangle over the desktop.
     */
    backgroundColor: "#00000000",
    hasShadow: false,
    resizable: false,
    movable: true,
    skipTaskbar: true,
    focusable: true,
    alwaysOnTop: true,
    fullscreenable: false,
    // Nothing to show until it has drawn; a transparent window that appears
    // early is a grey rectangle for a frame.
    show: false,
    webPreferences: {
      preload: preloadPath(),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });
  petWindow.setAlwaysOnTop(true, "floating");
  // Follows you between Spaces, the way a menu bar extra does.
  petWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: false });
  /*
   * Not shown on "ready-to-show". That fires on the renderer's first frame,
   * which here is the empty document before React has mounted and before the
   * pet's own stylesheet has landed — so the window appeared as a bare
   * rectangle and then became a capsule. The pet says when it has painted;
   * this is only the fallback for when it cannot.
   */
  petWindow.once("ready-to-show", () => {
    const fallback = setTimeout(() => {
      if (petWindow && !petWindow.isDestroyed() && !petWindow.isVisible()) petWindow.showInactive();
    }, 1500);
    fallback.unref?.();
  });
  petWindow.on("closed", () => {
    petVoice.cancel("companion");
    petWindow = undefined;
  });
  // Remembered by its bottom edge, so a window closed with the tray open comes back where the capsule stood.
  const remember = () => {
    if (!petWindow || petWindow.isDestroyed()) return;
    const bounds = petWindow.getBounds();
    petPlace = { x: bounds.x, y: bounds.y + bounds.height - 208 };
  };
  petWindow.on("close", remember);
  petWindow.on("hide", () => { remember(); petVoice.cancel("companion"); });
  /* A renderer that is gone cannot turn click-through off again, so a fresh one starts clickable. */
  const clickable = () => { if (petWindow && !petWindow.isDestroyed()) petWindow.setIgnoreMouseEvents(false); };
  petWindow.webContents.on("render-process-gone", () => { clickable(); petVoice.cancel("companion"); });
  petWindow.webContents.on("did-start-navigation", () => { clickable(); petVoice.cancel("companion"); });

  const rendererURL = process.env.ELECTRON_RENDERER_URL;
  if (rendererURL) void petWindow.loadURL(`${rendererURL}#pet`);
  else void petWindow.loadFile(path.join(__dirname, "../renderer/index.html"), { hash: "pet" });
}

function closePetWindow(): void {
  if (petWindow && !petWindow.isDestroyed()) petWindow.close();
  petWindow = undefined;
}

export function isPetOpen(): boolean {
  return Boolean(petWindow && !petWindow.isDestroyed());
}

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
      send(IPC_EVENTS.state, { command: "open-browser", url, threadId: owner });
    });
  },
};

const backgroundBrowsers = new BackgroundBrowsers();
/* One ask per thread per half minute: an agent retrying a refused tool should not stack notices. */
const browserAsks = new Map<string, number>();
const browserAccess = new BrowserAccess(browserTarget, (owner, harnessId) => backgroundBrowsers.target(owner, harnessId), (owner) => {
  const now = Date.now();
  if (now - (browserAsks.get(owner) ?? 0) < 30_000) return;
  browserAsks.set(owner, now);
  send(IPC_EVENTS.state, { command: "browser-access-requested", threadId: owner });
});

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
  const candidates = [
    path.join(__dirname, "../preload/index.cjs"),
    path.join(__dirname, "../preload/index.js"),
    path.join(__dirname, "../preload/index.mjs"),
  ];
  const found = candidates.find((candidate) => existsSync(candidate));
  if (!found) {
    throw new Error(`Preload script missing. Looked in ${candidates.join(", ")}`);
  }
  return found;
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
      const releaseWrites = updateAdmission.reserve();
      try {
        if (!engine) throw new Error("Capsule is still starting. Try again shortly.");
        const releaseEngine = engine.reserveForUpdate();
        return () => { releaseEngine(); releaseWrites(); };
      } catch (error) { releaseWrites(); throw error; }
    },
    stageInstall: nativeStager ? (signal) => nativeStager.stage(signal) : undefined,
    prepareInstall: async () => {
      if (terminals.size > 0) throw new Error("Close terminal sessions before restarting to install.");
      if (backgroundBrowsers.size > 0) throw new Error("Close background browser pages before restarting to install.");
      if (!engine) throw new Error("Capsule is still starting. Try again shortly.");
      await engine.prepareForUpdate();
      if (terminals.size > 0) throw new Error("Close terminal sessions before restarting to install.");
    },
    /*
     * Progress arrives as events, and the renderer asks for the status when
     * it hears one rather than being handed a payload it might race with.
     */
    onStatus: () => send(IPC_EVENTS.state, { command: "update-status" }),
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
  return mergeUpdateStatus(ensureUpdater().current(), lastUpdateCheck, releasePageUrl);
}

function checkDesktopUpdates(): Promise<UpdateCheck> {
  if (["downloading", "ready", "installing"].includes(ensureUpdater().current().state)) return Promise.resolve(currentUpdateStatus());
  if (updateCheckPending) return updateCheckPending;
  const operation = (async () => {
    const status = await ensureUpdater().check();
    if (status.state === "unavailable") await checkForUpdates();
    send(IPC_EVENTS.state, { command: "update-status" });
    return currentUpdateStatus();
  })();
  updateCheckPending = operation;
  void operation.finally(() => { if (updateCheckPending === operation) updateCheckPending = undefined; });
  return operation;
}

/** Lives with the app, not a sidebar which can unmount or stay open for days. */
function scheduleUpdateCheck(delay = 4000): void {
  if (!app.isPackaged) return;
  clearTimeout(updateTimer);
  updateTimer = setTimeout(() => {
    void checkDesktopUpdates().then((status) => {
      scheduleUpdateCheck(status.state === "unreachable" ? 15 * 60_000 : 6 * 60 * 60_000);
    }, () => scheduleUpdateCheck(15 * 60_000));
  }, delay);
  updateTimer.unref();
}

async function checkForUpdates(): Promise<UpdateCheck> {
  const result = await fetchLatestRelease();
  lastUpdateCheck = result;
  return result;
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

/*
 * Written on move, resize and close. A window nobody saved opens at the
 * default size every launch, which is what made Capsule look like it opened
 * small and then jumped to the size you actually work in.
 */
/** The colour the renderer last painted, remembered for the next launch. */
let paintedBackground: string | undefined;

function saveWindowState(window: BrowserWindow): void {
  if (window.isDestroyed() || window.isMinimized() || window.isFullScreen()) return;
  const maximized = window.isMaximized();
  // Its normal frame, not the maximised one: unmaximising has to land
  // somewhere.
  const bounds = maximized ? window.getNormalBounds() : window.getBounds();
  try {
    writeFileSync(
      windowStatePath(),
      JSON.stringify({
        ...bounds,
        maximized,
        ...(paintedBackground ? { background: paintedBackground } : {}),
      }),
      "utf8",
    );
  } catch {
    // A window position is not worth failing over.
  }
}

function reloadWorkspace(window: BrowserWindow): void {
  if (window.isDestroyed()) return;
  rendererReady = false;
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

function createWindow(): BrowserWindow {
  const saved = readWindowState();
  const restored = restoreWindowBounds(saved, screen.getAllDisplays());
  const window = new BrowserWindow({
    ...DEFAULT_WINDOW_SIZE,
    ...(restored ?? {}),
    minWidth: 960,
    minHeight: 640,
    title: "Capsule",
    // Keep native Windows caption controls, resize borders and snap layouts.
    ...(process.platform === "darwin" ? { titleBarStyle: "hiddenInset" as const, trafficLightPosition: { x: 16, y: 18 } } : {}),
    /*
     * The frame the window paints before the renderer has drawn anything. It
     * was always the dark base, so opening the app in light mode flashed
     * near-black, and even in dark mode it was a shade under every surface the
     * app then painted. `nativeTheme` is what the renderer will resolve
     * "system" to, so the two agree.
     */
    /*
     * The colour the app painted last time, when it is known. The palette is a
     * setting that only the renderer can resolve, and it does so several
     * frames after this window has already drawn itself — so guessing from the
     * system theme alone opened a #0a0a0a window in front of a #181818 app.
     */
    backgroundColor:
      saved?.background ?? (nativeTheme.shouldUseDarkColors ? "#0a0a0a" : "#f4f4f1"),
    // Shown once it has something to show: a window that appears before its
    // first paint is a flash of empty chrome no matter what colour it is.
    show: false,
    icon: loadIcon("icon.png"),
    webPreferences: {
      preload: preloadPath(),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      webviewTag: true,
    },
  });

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
    if (protocol !== "http:" && protocol !== "https:") {
      event.preventDefault();
      return;
    }
    delete webPreferences.preload;
    webPreferences.nodeIntegration = false;
    webPreferences.nodeIntegrationInSubFrames = false;
    webPreferences.nodeIntegrationInWorker = false;
    webPreferences.webSecurity = true;
    webPreferences.allowRunningInsecureContent = false;
    webPreferences.disableDialogs = true;
    webPreferences.contextIsolation = true;
    webPreferences.sandbox = true;
    webPreferences.partition = "persist:capsule-browser";
  });

  window.webContents.on("did-attach-webview", (_event, contents) => {
    observeBrowser(contents);
    // Sites never acquire camera, microphone, clipboard-read, geolocation or
    // filesystem privileges through a preview. These rules cover redirects too.
    secureBrowserSession(contents.session);
    browserGuestIds.add(contents.id);
    // A focused page receives ⌘F itself; hand it to the browser's own find bar.
    contents.on("before-input-event", (event, input) => {
      if (input.type !== "keyDown" || input.key.toLowerCase() !== "f" || !(input.meta || input.control) || input.shift || input.alt) return;
      event.preventDefault();
      desktopWindow.send(IPC_EVENTS.state, { command: "browser-find", webContentsId: contents.id });
    });
    contents.once("destroyed", () => {
      browserGuestIds.delete(contents.id);
      if (browserViewId === contents.id) browserViewId = undefined;
    });
    contents.setWindowOpenHandler((details) => {
      // Popup links stay in the sandboxed guest. Never forward page-supplied
      // custom schemes to an external application.
      const target = readNavigableUrl(details.url);
      if (target.url) void contents.loadURL(target.url).catch(() => undefined);
      return { action: "deny" };
    });
    contents.on("will-navigate", (event, url) => {
      try {
        const protocol = new URL(url).protocol;
        if (protocol !== "http:" && protocol !== "https:") event.preventDefault();
      } catch {
        event.preventDefault();
      }
    });
    contents.on("will-redirect", (event, url) => {
      if (!readNavigableUrl(url).url) event.preventDefault();
    });
  });

  window.webContents.on("did-fail-load", (_event, code, description, url) => {
    console.error(`Renderer failed to load (${code}) ${description} ${url}`);
  });
  window.webContents.on("render-process-gone", (_event, details) => {
    console.error("Renderer process gone", details);
    stopAllTerminals();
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
    if (isMainFrame && !isSameDocument) rendererReady = false;
  });
  window.webContents.on("did-navigate", () => stopAllTerminals());
  window.on("closed", stopAllTerminals);
  /* macOS "swipe between pages" with three fingers: left goes back, as in a browser. Two-finger swipes stay wheel events for the sidebar. */
  window.on("swipe", (_event, direction) => {
    if (direction === "left" || direction === "right") window.webContents.send(IPC_EVENTS.state, { command: direction === "left" ? "history-back" : "history-forward" });
  });
  window.webContents.on("console-message", (_event, ...payload) => {
    console.error("[renderer]", ...payload);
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
  if (rendererURL) {
    void window.loadURL(rendererURL);
  } else {
    void window.loadFile(path.join(__dirname, "../renderer/index.html"));
  }
  // The renderer cannot see the window's fullscreen state, and it changes the
  // header layout, so push it on both transitions and once at startup.
  window.on("enter-full-screen", reportFullscreen);
  window.on("leave-full-screen", reportFullscreen);
  /*
   * Not shown on "ready-to-show": that fires on the renderer's first frame,
   * which for a dev build is the empty document Vite serves before React has
   * mounted. The window appeared blank and then filled in — the pop the app
   * seemed to do on every start. The renderer says when it has painted, and
   * these are the fallbacks for when it cannot.
   */
  if (saved?.maximized) window.maximize();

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
    if (startup.canOpenWindow && !window.isDestroyed() && !window.isVisible()) window.show();
  };
  // The renderer signals rendererReady once React has settled data and completed two
  // animation frames. If the renderer crashes or fails to signal, fallback after 1500ms.
  window.once("ready-to-show", () => {
    const fallback = setTimeout(showWhenPainted, 1500);
    fallback.unref?.();
  });
  window.webContents.on("did-finish-load", () => {
    reportFullscreen();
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
    // ps reports every process it can see; the ones it cannot are the
    // difference between what it listed and what it could attribute.
    inaccessibleCount: 0,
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
  if (sampleTimer) return;
  const sample = () => { void sampleResources().catch((error) => console.warn("Resource sampling failed:", error)); };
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

function stopTerminal(id: string): void {
  terminalOutputs.get(id)?.dispose();
  terminalOutputs.delete(id);
  terminals.get(id)?.kill();
  terminals.delete(id);
  terminalFolders.delete(id);
}

function stopTerminalsIn(folder: string): number {
  const root = path.resolve(folder);
  let stopped = 0;
  for (const [id, cwd] of terminalFolders) {
    const resolved = path.resolve(cwd);
    if (resolved !== root && !resolved.startsWith(root + path.sep)) continue;
    stopTerminal(id);
    // stopTerminal drops the output flow, so its exit is never announced; the dock still needs to hear it.
    send(IPC_EVENTS.terminalExit, { id, code: -1, error: "Stopped because its conversation was paused." });
    stopped += 1;
  }
  return stopped;
}

function stopAllTerminals(): void {
  for (const id of new Set([...terminals.keys(), ...terminalOutputs.keys()])) stopTerminal(id);
}

function send(channel: string, payload: unknown): void {
  desktopWindow.send(channel, payload);
  for (const listener of remoteListeners) {
    try {
      listener(channel, payload);
    } catch {
      // A dead socket must not stop the window from being updated.
    }
  }
}

function windowFocused(): boolean {
  return Boolean(desktopWindow.current?.isFocused());
}

/** The Dock bounces once on macOS; on Windows the taskbar button flashes until the window is focused. */
function requestAttention(): void {
  if (windowFocused()) return;
  if (process.platform === "darwin" && app.dock) app.dock.bounce("informational");
  const window = desktopWindow.current;
  if (process.platform === "win32" && window && !window.isDestroyed()) {
    window.flashFrame(true);
    window.once("focus", () => { if (!window.isDestroyed()) window.flashFrame(false); });
  }
}

const desktopNotices = new DesktopNotices({
  show: ({ title, body, silent, sessionId }) => {
    if (!Notification.isSupported()) return undefined;
    const notification = new Notification({ title, body, silent });
    if (sessionId) notification.on("click", () => commandWindow({ command: "open-session", sessionId }));
    notification.show();
    return notification;
  },
  schedule: (run, ms) => setTimeout(run, ms).unref?.(),
});

/*
 * Every notice goes through the shared policy: the open window shows its own
 * toast for another thread, and only a backgrounded app gets a desktop
 * notification, which names the thread and opens it.
 */
function notifyThread(sessionId: string | undefined, notice: Pick<Notice, "kind" | "detail">): void {
  const settings = engine?.getSettings();
  const session = sessionId ? engine?.repos.getSession(sessionId) : undefined;
  if (!settings || !session || session.state === "archived") return;
  const quiet = notice.kind !== "snooze-ended" && threadShelf(session) !== "active";
  const channels = noticeChannels(notice.kind, windowFocused() ? "app" : "background", settings, quiet);
  if (!channels.desktop) return;
  const project = engine?.repos.getProject(session.projectId)?.name;
  desktopNotices.push({ ...notice, sessionId: session.id, threadTitle: session.title, project }, channels.sound);
  if (channels.attention) requestAttention();
}

function notifyApproval(approval: ApprovalRequest): void {
  notifyThread(approval.sessionId ?? engine?.getRun(approval.runId)?.sessionId, approvalNotice(approval));
}

function notifyLongCommand(command: { sessionId: string; title: string; seconds: number }): void {
  const notice = longCommandNotice(command);
  // The window has no other way to hear of it, so it gets the notice for its toast.
  send(IPC_EVENTS.state, { command: "long-command", sessionId: command.sessionId, detail: notice.detail });
  notifyThread(command.sessionId, notice);
}

const runNotifications = new RunNotifications();
function notifyRunSettled(run: Run): void {
  if (!runNotifications.firstSettlement(run)) return;
  const notice = runNotice(run);
  if (notice) notifyThread(run.sessionId, notice);
}

function notifySessionWoke(session: Session): void {
  notifyThread(session.id, { kind: "snooze-ended" });
}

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
  } catch {
    // The badge is a hint; never let it take a notification path down.
  }
}

function desktopHasWork(): boolean {
  if (!engine) return false;
  const liveRun = engine
    .listRuns()
    .some((run) => ["running", "waiting", "approval_required"].includes(run.status));
  if (liveRun) return true;
  return engine
    .listSessions()
    .some(
      (session) =>
        session.harnessState === "spawning" ||
        session.harnessState === "running" ||
        session.harnessState === "waiting",
    );
}

function applyKeepAwake(settings?: CapsuleSettings): void {
  const enabled = Boolean(settings?.keepAwakeWhileRunning && desktopHasWork());
  if (enabled && awakeBlocker == null) {
    awakeBlocker = powerSaveBlocker.start("prevent-app-suspension");
  } else if (!enabled && awakeBlocker != null) {
    powerSaveBlocker.stop(awakeBlocker);
    awakeBlocker = undefined;
  }
}

function applyMenuBar(settings?: CapsuleSettings): void {
  const show = settings?.showMenuBarExtra !== false;
  if (show && !tray) createTray();
  if (!show && tray) {
    tray.destroy();
    tray = undefined;
  }
}

async function applyDesktopSettings(settings?: CapsuleSettings): Promise<void> {
  analytics?.setConsent(settings?.analyticsEnabled === true);
  // A throwaway startup fixture must not change this Mac's login item,
  // power state, menu-bar preference, or remote-access listener.
  if (process.env.CAPSULE_SMOKE_TEST) return;
  applyLaunchAtLogin(Boolean(settings?.launchAtLogin));
  applyNativeTheme(settings?.appearanceTheme);
  applyMenuBar(settings);
  applyKeepAwake(settings);
  // A reach asked for at launch holds for that launch; a settings change,
  // including an edit to the settings file, must not close it.
  await remoteAccess.follow(remoteReachFromArgs(process.argv, process.env) ?? settings?.remoteAccess ?? "off");
}

/*
 * Reading Capsule from another device.
 *
 * The listener exists only while this setting says so, and every call it
 * forwards is checked against the paired device's scopes — a viewer holding
 * "read" cannot reach a channel that runs a command, writes a file, or opens
 * a shell.
 */
const remoteAccess = new RemoteAccessLifecycle<RemoteServerHandle>(
  (reach) => {
    const start = (port: number | undefined) => startRemoteServer({
      serveDir: path.join(__dirname, "../renderer"), reach,
      publicUrl: process.env.CAPSULE_REMOTE_PUBLIC_URL,
      port,
      // The phone listener needs a certificate; behind an HTTPS proxy the
      // proxy is the secure path and no second listener is opened.
      ...(process.env.CAPSULE_REMOTE_PUBLIC_URL ? {} : {
        tls: loadOrCreateTlsIdentity(path.join(app.getPath("userData"), "remote")),
        hostName: computerName(),
        appVersion: APP_VERSION,
        phoneSessions: phoneSessionFile(path.join(app.getPath("userData"), "remote")),
        phonePortStore: phonePortFile(path.join(app.getPath("userData"), "remote")),
        advertise: advertisePhoneListener,
        phonePort: remotePort(process.env.CAPSULE_REMOTE_PHONE_PORT),
      }),
      invoke: async (channel, args, caller) => {
        const result = await forwardToHandler(channel, remoteControlArgs(channel, args, { transport: caller.transport, uploads: remoteUploads }));
        return caller.transport === "phone" && channel === "listSkills"
          ? phoneSkillList(result as import("@capsule/shared").Skill[]) : result;
      },
      subscribe: (emit) => subscribeRemote(emit),
      onChange: () => send(IPC_EVENTS.state, { command: "remote-updated" }),
      ...remoteShareOptions(shareContext),
    });
    const fixed = remotePort(process.env.CAPSULE_REMOTE_PORT);
    return fixed ? start(fixed) : startOnRememberedPort(path.join(app.getPath("userData"), "state", "remote-port"), start);
  },
  () => send(IPC_EVENTS.state, { command: "remote-updated" }),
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
  saveDialog: async (defaultName) => {
    const win = desktopWindow.current ?? BrowserWindow.getFocusedWindow();
    const options: Electron.SaveDialogOptions = {
      title: "Export conversation",
      defaultPath: path.join(app.getPath("documents"), defaultName),
      buttonLabel: "Export",
      filters: [{ name: "Markdown", extensions: ["md"] }],
    };
    const result = win ? await dialog.showSaveDialog(win, options) : await dialog.showSaveDialog(options);
    return result.canceled ? undefined : result.filePath;
  },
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

async function applyRemoteAccess(reach: RemoteAccess): Promise<void> {
  const wasOn = remoteAccess.reach !== "off";
  await remoteAccess.set(reach);
  // Turning access off forgets every paired device, phones included. Starting
  // up with it off is not a change: that must not wipe phones paired while a
  // `--remote` launch had it on.
  if (reach === "off" && wasOn) phoneSessionFile(path.join(app.getPath("userData"), "remote")).clear();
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
  await applyRemoteAccess(reach);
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

const remoteListeners = new Set<(event: string, payload: unknown) => void>();

/*
 * A phone's photo or text file. Arguments are already rebuilt and capped by
 * remoteControlArgs; here the bytes are checked against the declared type,
 * written under Capsule's own folder for that thread, and recorded so the
 * phone can attach it — by this path, and only to this thread.
 */
const remoteUploads = new RemoteUploads();
async function saveRemoteUpload(sessionId: string, name: string, mimeType: string, data: string): Promise<MessageAttachment> {
  requireRemoteThread(sessionId);
  const bytes = Buffer.from(data, "base64");
  if (!bytes.length || bytes.length > UPLOAD_LIMIT_BYTES) throw new Error("That file is empty or over 3 MB.");
  const isJpeg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  if (mimeType === "image/jpeg" && !isJpeg) throw new Error("That photo isn't a JPEG.");
  if (mimeType === "image/png" && !readPngBytes(new Uint8Array(bytes))) throw new Error("That image isn't a PNG.");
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
  if (!engine?.repos.getSession(sessionId)) throw new Error("That thread isn't on this computer.");
}

function subscribeRemote(emit: (event: string, payload: unknown) => void): () => void {
  const forward = (event: string, payload: unknown) => {
    if (isRemoteEvent(event)) emit(event, payload);
  };
  remoteListeners.add(forward);
  return () => remoteListeners.delete(forward);
}

function registerIpc(): void {
  const requireEngine = () => {
    if (!engine) throw new Error("Capsule engine is not ready");
    return engine;
  };

  const handle = (channel: string, fn: (...args: unknown[]) => unknown) => {
    const guarded = (...args: unknown[]) => {
      if (shutdown.started) throw new Error("Capsule is shutting down.");
      return updateAdmission.run(channel, () => fn(...args));
    };
    handlers.set(channel, guarded);
    ipcMain.handle(channel, async (_event, ...args) => {
      try {
        // Startup, not an error: a call that beat the engine waits for it.
        if (engineStarted) await engineStarted;
        return await guarded(...args);
      } catch (error) {
        console.error(`IPC ${channel} failed`, error);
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
  // Deliberately absent from the remote read allowlist: a paired viewer is
  // not the relay identity and must not inherit its private channel access.
  handle(IPC_CHANNELS.relayStatus, async () => { const relay = requireEngine().sharedChannels; await relay.restore(); return relay.viewStatus(); });
  handle(IPC_CHANNELS.connectRelay, async (input) => { const relay = requireEngine().sharedChannels; await relay.connect(input as import("@capsule/shared").RelayConnectionInput); return relay.viewStatus(); });
  handle(IPC_CHANNELS.disconnectRelay, () => { const relay = requireEngine().sharedChannels; relay.disconnect(); return relay.status(); });
  handle(IPC_CHANNELS.rememberRelay, () => { const relay = requireEngine().sharedChannels; relay.remember(); return relay.viewStatus(); });
  handle(IPC_CHANNELS.forgetRelay, () => requireEngine().sharedChannels.forget());
  handle(IPC_CHANNELS.channelAvatar, (pubkey) => requireEngine().sharedChannels.avatar(pubkey as string));
  handle(IPC_CHANNELS.sharedChannelDetails, (channel, name) => requireEngine().sharedChannels.details(channel as string, name as string));
  handle(IPC_CHANNELS.updateSharedChannel, (input) => requireEngine().sharedChannels.update(input as import("@capsule/shared").ChannelUpdate));
  handle(IPC_CHANNELS.manageSharedChannel, (channel, action) => requireEngine().sharedChannels.manage(channel as string, action as import("@capsule/shared").ChannelManagementAction));
  handle(IPC_CHANNELS.channelReactions, (message) => requireEngine().sharedChannels.reactions(message as string));
  handle(IPC_CHANNELS.reactToChannelMessage, (message, emoji, action) => requireEngine().sharedChannels.react(message as string, emoji as string, action as "add" | "remove"));
  handle(IPC_CHANNELS.listSharedChannels, () => requireEngine().sharedChannels.channels());
  handle(IPC_CHANNELS.createSharedChannel, (input) => requireEngine().sharedChannels.create(input as import("@capsule/shared").NewSharedChannel));
  handle(IPC_CHANNELS.channelMembership, (channel, action) => requireEngine().sharedChannels.membership(channel as string, action as "join" | "leave"));
  handle(IPC_CHANNELS.channelMembers, (channel) => requireEngine().sharedChannels.members(channel as string));
  handle(IPC_CHANNELS.inviteChannelMember, (input) => requireEngine().sharedChannels.invite(input as import("@capsule/shared").ChannelInvitation));
  handle(IPC_CHANNELS.removeChannelMember, (channel, pubkey) => requireEngine().sharedChannels.removeMember(channel as string, pubkey as string));
  handle(IPC_CHANNELS.channelMessages, (channel, parent) => requireEngine().sharedChannels.messages(channel as string, parent as string | undefined));
  handle(IPC_CHANNELS.postChannelMessage, async (input) => {
    const engine = requireEngine();
    const message = await engine.sharedChannels.post(input as import("@capsule/shared").ChannelPost);
    void engine.channelRoutes.tick();
    return message;
  });
  handle(IPC_CHANNELS.channelRouteStatus, (channel) => requireEngine().channelRoutes.status(channel as string));
  handle(IPC_CHANNELS.configureChannelRoute, (input) => requireEngine().channelRoutes.configure(input));
  handle(IPC_CHANNELS.listSavedChannelRoutes, () => requireEngine().channelRoutes.saved());
  handle(IPC_CHANNELS.removeChannelRoute, (id) => requireEngine().channelRoutes.remove(id));
  handle(IPC_CHANNELS.runChannelHarness, (input) => requireEngine().channelHarness.start(input as import("@capsule/shared").ChannelHarnessInput));
  handle(IPC_CHANNELS.listChannelHarnessJobs, (channel, message) => requireEngine().channelHarness.list(channel as string, message as string));
  handle(IPC_CHANNELS.shareChannelHarnessReply, (id, content) => requireEngine().channelHarness.share(id as string, content as string));
  handle(IPC_CHANNELS.createProject, (input) =>
    requireEngine().createProject(input as Parameters<CapsuleEngine["createProject"]>[0]),
  );
  handle(IPC_CHANNELS.cloneRepository, (input) =>
    requireEngine().cloneRepository(input as Parameters<CapsuleEngine["cloneRepository"]>[0]),
  );
  handleArgs(IPC_CHANNELS.getProject, [id], (projectId: string) =>
    requireEngine().getProject(projectId),
  );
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
  handleArgs(IPC_CHANNELS.deleteSession, [id], async (sessionId: string) => {
    await requireEngine().deleteSession(sessionId);
    backgroundBrowsers.close(sessionId);
  });
  handleArgs(IPC_CHANNELS.listMessages, [id], (sessionId: string) =>
    requireEngine().listMessages(sessionId),
  );
  handleArgs(IPC_CHANNELS.messageImage, [id, num], async (messageId: string, index: number) => {
    const bytes = await requireEngine().readMessageImage(messageId, index);
    if (!bytes) return undefined;
    const image = nativeImage.createFromBuffer(bytes);
    if (image.isEmpty()) return undefined;
    const { width, height } = image.getSize();
    if (!width || !height) return undefined;
    const ratio = Math.min(1, 320 / width, 180 / height);
    const thumbnail = image.resize({ width: Math.max(1, Math.round(width * ratio)), height: Math.max(1, Math.round(height * ratio)), quality: "good" }).toDataURL();
    return thumbnail.length <= 128 * 1024 ? thumbnail : undefined;
  });
  handle(IPC_CHANNELS.listMessagePage, (sessionId, options) =>
    requireEngine().listMessagePage(
      String(sessionId),
      options as { limit?: number; before?: { createdAt: string; id: string; }; } | undefined,
    ),
  );
  handle(IPC_CHANNELS.sendMessage, (input) =>
    requireEngine().sendMessage(input as Parameters<CapsuleEngine["sendMessage"]>[0], "person"),
  );
  handle(IPC_CHANNELS.startRun, (input) =>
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
  handle(IPC_CHANNELS.readFileVersioned, (projectId, relative, root) =>
    requireEngine().readFileVersioned(
      String(projectId),
      String(relative),
      8_000,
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
  handle(IPC_CHANNELS.writeFile, (projectId, relative, content, options) =>
    requireEngine().writeFile(String(projectId), String(relative), String(content), {
      // Only the renderer's own editor calls this channel, and reaching it
      // required a person typing into the file.
      origin: (options as { origin?: "user" | "agent"; } | undefined)?.origin ?? "user",
      ...(() => {
        const revision = (options as { expectedRevision?: string; } | undefined)?.expectedRevision;
        return revision === undefined ? {} : { expectedRevision: revision };
      })(),
      ...(() => {
        const root = (options as { root?: string; } | undefined)?.root;
        return root ? { root } : {};
      })(),
    }),
  );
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
    requireEngine().assertLocalCommandsAllowed();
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
  handle(IPC_CHANNELS.disconnectGateway, () => requireEngine().disconnectGateway());
  handle(IPC_CHANNELS.getSettings, () => requireEngine().getSettings());
  handle(IPC_CHANNELS.updateSettings, async (patch) => {
    const next = await requireEngine().updateSettings(patch as never);
    await applyDesktopSettings(next);
    return next;
  });
  handle(IPC_CHANNELS.getDiagnostics, () => requireEngine().getDiagnostics());
  handle(IPC_CHANNELS.search, (query) => requireEngine().search(String(query)));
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
  handle(IPC_CHANNELS.answerAgentQuestion, (approvalId, answers) =>
    requireEngine().answerAgentQuestion(String(approvalId), answers),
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
  handle(IPC_CHANNELS.regenerateTitle, (id) => requireEngine().regenerateTitle(String(id)));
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
  handle(IPC_CHANNELS.gitCreatePullRequest, (projectId, input) =>
    requireEngine().gitCreatePullRequest(
      String(projectId),
      input as { title?: string; body?: string; sessionId?: string; } | undefined,
    ),
  );
  handle(IPC_CHANNELS.gitMergePullRequest, (projectId, sessionId, target) =>
    requireEngine().gitMergePullRequest(
      String(projectId),
      sessionId ? String(sessionId) : undefined,
      target ? String(target) : undefined,
    ),
  );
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
  handle(IPC_CHANNELS.searchContents, (projectId, query, sessionId) =>
    requireEngine().searchContents(String(projectId), String(query), typeof sessionId === "string" ? sessionId : undefined),
  );
  handle(IPC_CHANNELS.listLocalServers, () => requireEngine().localServers());
  /*
   * The Simulator surface. Everything here is a write for a paired viewer:
   * a boot, a tap and a screenshot all reach the machine, and the viewer has
   * no device to show one on.
   */
  handle(IPC_CHANNELS.listSimulators, async () => (await import("./simulator.js")).simulatorInventory());
  handle(IPC_CHANNELS.listSimulatorApps, async (udid) => (await import("./simulator.js")).simulatorApps(udid));
  handle(IPC_CHANNELS.simulatorScreen, async (udid) => (await import("./simulator.js")).simulatorFrame(udid));
  handle(IPC_CHANNELS.simulatorAction, async (udid, action) => (await import("./simulator.js")).simulatorAct(udid, action));
  handle(IPC_CHANNELS.readSimulatorSettings, async (udid) => (await import("./simulator.js")).simulatorSettings(udid));
  handle(IPC_CHANNELS.attachSimulator, async (threadId, udid) => (await import("./simulator.js")).attachSimulator(threadId, udid));
  handle(IPC_CHANNELS.openPath, async (target) => {
    const location = String(target);
    if (!location) return;
    if (/^https?:\/\//i.test(location)) {
      await shell.openExternal(location);
      return;
    }
    await shell.openPath(location);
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
  handleArgs(IPC_CHANNELS.openInApp, [str, id, optStr, optStr], async (appId: string, projectId: string, sessionId?: string, target?: string) => {
    const engine = requireEngine();
    const location = engine.resolveOpenTarget(projectId, sessionId, target);
    const { openInCatalog, openWithApp } = await import("./open-in.js");
    await openWithApp(await openInCatalog(engine.getSettings(), location), appId, location);
  });
  // The same containment as Open in: only the conversation's folder or something inside the project's folders.
  handleArgs(IPC_CHANNELS.revealInFolder, [id, optStr, optStr], (projectId: string, sessionId?: string, target?: string) => {
    shell.showItemInFolder(requireEngine().resolveOpenTarget(projectId, sessionId, target));
  });
  handle(IPC_CHANNELS.pickDirectory, async () => {
    const win = desktopWindow.current ?? BrowserWindow.getFocusedWindow();
    const options: Electron.OpenDialogOptions = {
      title: "Open folder",
      message: "Choose the code folder Capsule should work in",
      buttonLabel: "Open",
      properties: ["openDirectory", "createDirectory"],
    };
    const result = win
      ? await dialog.showOpenDialog(win, options)
      : await dialog.showOpenDialog(options);
    return result.canceled ? undefined : result.filePaths[0];
  });
  handle(IPC_CHANNELS.pickFiles, async () => {
    const win = desktopWindow.current ?? BrowserWindow.getFocusedWindow();
    const options: Electron.OpenDialogOptions = {
      title: "Open files",
      buttonLabel: "Open",
      properties: ["openFile", "multiSelections"],
    };
    const result = win
      ? await dialog.showOpenDialog(win, options)
      : await dialog.showOpenDialog(options);
    return result.canceled ? [] : result.filePaths;
  });
  /*
   * A screenshot on the clipboard, written to a file the agent can open.
   *
   * Pasting an image did nothing at all: the composer only ever accepted
   * filesystem paths, which is why dropping a file worked and pasting a
   * screenshot did not — clipboard image data has no path to hand over. This
   * reads the bitmap the OS is holding and gives it one.
   *
   * Stored under userData rather than a temp directory, because an attachment
   * has to still be there when the turn runs, and a prompt can be stashed and
   * picked up days later.
   */
  /*
   * Which WebContents the browser pane is showing.
   *
   * A <webview> is a guest the main process can reach by id, so the agent's
   * browser tools run here rather than hopping through the renderer. The
   * renderer only has to say which id it owns, and say so again as undefined
   * when the pane closes — a stale id would let a tool drive a page nobody is
   * looking at.
   */
  handle(IPC_CHANNELS.togglePet, (visible) => {
    const wanted = typeof visible === "boolean" ? visible : !isPetOpen();
    if (wanted) openPetWindow();
    else closePetWindow();
    return wanted;
  });
  handle(IPC_CHANNELS.getPetState, () => {
    const engine = requireEngine();
    // Historical failures must not overshadow a newer turn. Fetch state only,
    // never deserialize every historical prompt/result just to animate a pet.
    return { visible: isPetOpen(), summary: summariseAttention({ sessions: engine.listSessions(), runs: engine.listLatestRunStates() }) };
  });
  // Voice is local to the companion. These handlers are deliberately absent
  // from the remote handler map, including for paired viewers with write access.
  const voiceHandler = (channel: string, action: () => unknown, focused = false) => ipcMain.handle(channel, (event) => {
    if (shutdown.started || !petWindow || petWindow.isDestroyed() || event.sender !== petWindow.webContents || event.senderFrame !== petWindow.webContents.mainFrame) throw new Error("Voice is available only from the companion.");
    if (focused && (!petWindow.isVisible() || !petWindow.isFocused())) throw new Error("Focus the companion to use voice.");
    return action();
  });
  /* A read of what the Mac supports, so Settings › Voice may ask too; it never opens the microphone. */
  ipcMain.handle(IPC_CHANNELS.getPetVoiceStatus, (event) => {
    const frames = [petWindow, desktopWindow.current].filter((window): window is BrowserWindow => Boolean(window && !window.isDestroyed()))
      .map((window) => window.webContents.mainFrame);
    if (shutdown.started || !event.senderFrame || !frames.includes(event.senderFrame)) throw new Error("Voice status is available only in Capsule's own windows.");
    return petVoice.status();
  });
  voiceHandler(IPC_CHANNELS.listenPetCommand, () => petVoice.listen(() => {
    if (petWindow && !petWindow.isDestroyed()) petWindow.webContents.send(IPC_EVENTS.petVoice, { phase: "listening" });
  }), true);
  voiceHandler(IPC_CHANNELS.finishPetCommand, () => petVoice.finish("companion"));
  voiceHandler(IPC_CHANNELS.cancelPetVoice, () => petVoice.cancel("companion"));
  /*
   * Composer dictation. Like companion voice these stay out of the remote
   * handler map: only the desktop window's own frame may start the microphone,
   * and partial text goes back to that frame alone.
   */
  const dictationHandler = (channel: string, action: (sender: Electron.WebContents, ...args: unknown[]) => unknown) => ipcMain.handle(channel, (event, ...args) => {
    const window = desktopWindow.current;
    if (shutdown.started || !window || window.isDestroyed() || event.sender !== window.webContents || event.senderFrame !== window.webContents.mainFrame) throw new Error("Dictation is available only in the desktop window.");
    return action(event.sender, ...args);
  });
  dictationHandler(IPC_CHANNELS.startDictation, (sender) => {
    const release = () => petVoice.cancel("dictation");
    sender.once("did-start-navigation", release);
    sender.once("render-process-gone", release);
    sender.once("destroyed", release);
    return petVoice.dictate((payload) => { if (!sender.isDestroyed()) sender.send(IPC_EVENTS.dictation, payload); }).finally(() => {
      sender.off("did-start-navigation", release);
      sender.off("render-process-gone", release);
      sender.off("destroyed", release);
    });
  });
  dictationHandler(IPC_CHANNELS.finishDictation, () => petVoice.finish("dictation"));
  dictationHandler(IPC_CHANNELS.cancelDictation, () => petVoice.cancel("dictation"));
  dictationHandler(IPC_CHANNELS.openDictationSettings, (_sender, pane) => {
    if (process.platform !== "darwin") return;
    const target = pane === "microphone" ? "com.apple.preference.security?Privacy_Microphone"
      : pane === "speech" ? "com.apple.preference.security?Privacy_SpeechRecognition"
      : pane === "dictation" ? "com.apple.preference.keyboard?Dictation"
      : undefined;
    if (!target) throw new Error("Unknown settings pane.");
    return shell.openExternal(`x-apple.systempreferences:${target}`);
  });
  voiceHandler(IPC_CHANNELS.speakPetStatus, () => {
    const engine = requireEngine();
    return petVoice.speak(summariseAttention({ sessions: engine.listSessions(), runs: engine.listLatestRunStates() }));
  });
  /*
   * Local to the companion's own frame, like voice, and absent from the remote
   * handler map: a paired viewer has no window to click through.
   */
  ipcMain.handle(IPC_CHANNELS.setPetPassthrough, (event, passthrough) => {
    if (typeof passthrough !== "boolean") throw new Error("Invalid companion passthrough.");
    if (!petWindow || petWindow.isDestroyed() || event.sender !== petWindow.webContents || event.senderFrame !== petWindow.webContents.mainFrame) return;
    petWindow.setIgnoreMouseEvents(passthrough, { forward: true });
  });
  handle(IPC_CHANNELS.setPetExpanded, (expanded) => {
    if (typeof expanded !== "boolean") throw new Error("Invalid companion layout.");
    if (!petWindow || petWindow.isDestroyed()) return;
    const bounds = petWindow.getBounds();
    const area = screen.getDisplayMatching(bounds).workArea;
    const height = Math.min(expanded ? 520 : 208, area.height);
    petWindow.setBounds({ ...bounds, height, x: Math.max(area.x, Math.min(bounds.x, area.x + area.width - bounds.width)), y: Math.max(area.y, Math.min(bounds.y + bounds.height - height, area.y + area.height - height)) });
  });
  /* Opened from the pet, which is a different window and cannot route itself. */
  handle(IPC_CHANNELS.focusSession, (sessionId) => {
    if (typeof sessionId !== "string" || !sessionId) return false;
    commandWindow({ command: "open-session", sessionId });
    return true;
  });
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
    if (allowed && backgroundBrowsers.has(threadId)) throw new Error("This thread has a background page. Expand Background page to manage its agent access, or close it before controlling the visible page.");
    browserAccess.allow(threadId, allowed);
  });
  handle(IPC_CHANNELS.controlBackgroundBrowser, (owner, command) => {
    if (typeof owner !== "string" || !command || typeof command !== "object") throw new Error("Invalid background browser request.");
    if ((command as { kind?: unknown }).kind === "close") { backgroundBrowsers.close(owner); return { exists: false }; }
    const thread = requireEngine().listSessions().find((item) => item.id === owner && item.state === "active");
    if (!thread) throw new Error("Select an active conversation first.");
    if ((command as { kind?: unknown; allowed?: unknown }).kind === "agent" && (command as { allowed?: unknown }).allowed === true
      && (!thread.harnessId || !isDirectSessionKey(thread.openclawSessionKey))) {
      throw new Error("Start a direct agent in this thread before allowing background control.");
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
  handle(IPC_CHANNELS.clearBrowserData, async (id, kind) => {
    if (typeof id !== "number" || !browserGuestIds.has(id)) throw new Error("That browser page is no longer open.");
    if (kind !== "cache" && kind !== "storage") throw new Error("Unknown browser data operation.");
    const guest = webContents.fromId(id);
    if (!guest || guest.isDestroyed()) throw new Error("That browser page is no longer open.");
    const { clearBrowserData } = await import("./browser-data.js");
    await clearBrowserData(guest.session, kind);
    return true;
  });
  handle(IPC_CHANNELS.copyBrowserScreenshot, async (id) => {
    if (typeof id !== "number" || !browserGuestIds.has(id)) throw new Error("That browser page is no longer open.");
    const guest = webContents.fromId(id);
    if (!guest || guest.isDestroyed()) throw new Error("That browser page is no longer open.");
    const { copyBrowserScreenshot } = await import("./browser-clipboard.js");
    await copyBrowserScreenshot(guest, (image) => clipboard.writeImage(image));
    return true;
  });
  handle(IPC_CHANNELS.captureBrowserElement, async (id, rect) => {
    if (typeof id !== "number" || !browserGuestIds.has(id)) throw new Error("That browser page is no longer open.");
    const guest = webContents.fromId(id);
    if (!guest || guest.isDestroyed()) throw new Error("That browser page is no longer open.");
    const { captureElement } = await import("./browser-inspect.js");
    const png = await captureElement(guest, rect);
    if (!png) return undefined;
    const { saveImageAttachment } = await import("./image-attachments.js");
    return saveImageAttachment(path.join(app.getPath("userData"), "attachments"), png);
  });
  handle(IPC_CHANNELS.emulateBrowserDevice, async (id, device) => {
    if (typeof id !== "number" || !browserGuestIds.has(id)) throw new Error("That browser page is no longer open.");
    const guest = webContents.fromId(id);
    if (!guest || guest.isDestroyed()) throw new Error("That browser page is no longer open.");
    const { emulateDevice } = await import("./browser-inspect.js");
    emulateDevice(guest, device);
    return true;
  });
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
  handleArgs(IPC_CHANNELS.configTrust, [id, bool], (projectId: string, trusted: boolean) => requireEngine().trustProject(projectId, trusted));
  handleArgs(IPC_CHANNELS.configReload, [optStr], (projectId?: string) => requireEngine().reloadConfig(projectId));
  handleArgs(IPC_CHANNELS.configEditPermissionRule, [permissionRuleEdit], (edit: import("@capsule/shared").PermissionRuleEdit) =>
    requireEngine().editPermissionRule(edit));
  handleArgs(IPC_CHANNELS.commandsList, [optStr], (projectId?: string) => requireEngine().listCommands(projectId));
  handleArgs(IPC_CHANNELS.commandsExpand, [commandExpandInput], (input: import("@capsule/shared").CommandExpandInput) =>
    requireEngine().expandCommand(input));
  handleArgs(IPC_CHANNELS.appRestart, [appRestartInput], (input: { safeMode: boolean }) => restartWithSafeMode(input.safeMode));
  handleArgs(IPC_CHANNELS.keybindingsSet, [keybindingEdit], (edit: import("@capsule/shared").KeybindingEdit) => requireEngine().editKeybindings(edit));
  handleArgs(IPC_CHANNELS.mcpTest, [mcpTestInput], (input: import("@capsule/shared").McpTestInput) => requireEngine().testMcpServer(input));
  handleArgs(IPC_CHANNELS.mcpSetEnabled, [mcpEnabledInput], (input: import("@capsule/shared").McpEnabledInput) => requireEngine().setMcpServerEnabled(input));
  handleArgs(IPC_CHANNELS.statusLineRun, [statusLineRequest], (input: import("@capsule/shared").StatusLineRequest) => requireEngine().runStatusLine(input));
  handleArgs(IPC_CHANNELS.automationsRunNow, [automationKeyInput], (input: import("@capsule/shared").AutomationKeyInput) => requireEngine().runAutomationNow(input));
  handleArgs(IPC_CHANNELS.automationsSetEnabled, [automationEnabledInput], (input: import("@capsule/shared").AutomationEnabledInput) => requireEngine().setAutomationEnabled(input));
  handleArgs(IPC_CHANNELS.automationsDismissMissed, [automationKeyInput], (input: import("@capsule/shared").AutomationKeyInput) => requireEngine().dismissMissedAutomation(input));
  handleArgs(IPC_CHANNELS.automationsCreate, [automationCreateInput], (input: import("@capsule/shared").AutomationCreateInput) => requireEngine().createAutomation(input));
  handleArgs(IPC_CHANNELS.sessionsMarkRead, [id], (sessionId: string) => requireEngine().markSessionRead(sessionId));
  // A folder or zip is picked here, so the renderer never names a path to read.
  handleArgs(IPC_CHANNELS.pluginsInspect, [pluginsInspectInput], async (input: import("@capsule/shared").PluginsInspectInput) => {
    if (input.from === "git") return requireEngine().inspectPlugin({ kind: "git", url: input.url! });
    const win = desktopWindow.current ?? BrowserWindow.getFocusedWindow();
    const zip = input.from === "zip";
    const options: Electron.OpenDialogOptions = zip
      ? { title: "Install plugin from zip", buttonLabel: "Inspect", properties: ["openFile"], filters: [{ name: "Zip", extensions: ["zip"] }] }
      : { title: input.from === "dev" ? "Load plugin folder for development" : "Choose plugin folder", buttonLabel: input.from === "dev" ? "Load" : "Inspect", properties: ["openDirectory"] };
    const picked = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options);
    const chosen = picked.canceled ? undefined : picked.filePaths[0];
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
    const win = desktopWindow.current ?? BrowserWindow.getFocusedWindow();
    const options: Electron.OpenDialogOptions = { title: "Import theme", buttonLabel: "Import", properties: ["openFile"], filters: [{ name: "Theme", extensions: ["json"] }] };
    const picked = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options);
    const file = picked.canceled ? undefined : picked.filePaths[0];
    if (!file) return { imported: false };
    if (statSync(file).size > MAX_THEME_FILE_BYTES) throw new Error("A theme file is at most 256 KB.");
    return requireEngine().importTheme({ kind: "file", text: readFileSync(file, "utf8"), name: path.basename(file) });
  });
  handle(IPC_CHANNELS.backdropChooseImage, async () => {
    const win = desktopWindow.current ?? BrowserWindow.getFocusedWindow();
    const options: Electron.OpenDialogOptions = { title: "Choose backdrop image", buttonLabel: "Choose", properties: ["openFile"], filters: [{ name: "Images", extensions: ["png", "jpg", "jpeg", "webp", "gif"] }] };
    const picked = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options);
    const file = picked.canceled ? undefined : picked.filePaths[0];
    return file ? requireEngine().importBackdropImage(file) : undefined;
  });
  /*
   * Both routes, one answer. The updater knows whether this build can replace
   * itself; the GitHub check knows what the latest release is even when that
   * release shipped no update feed, which every one before 0.3.0 did.
   */
  handle(IPC_CHANNELS.checkForUpdates, checkDesktopUpdates);
  /*
   * What is already known, for the renderer that just heard the status change.
   *
   * It used to answer that event by running the full check again — a GitHub
   * request and a fresh autoUpdater check, per event. Progress events arrive
   * many times a second, so downloading an update meant hundreds of calls to
   * an API that allows sixty an hour, and each one reset the download it was
   * reporting on. This reads the state and nothing else.
   */
  handle(IPC_CHANNELS.updateStatus, currentUpdateStatus);
  handle(IPC_CHANNELS.downloadUpdate, async () => {
    await ensureUpdater().download();
    return currentUpdateStatus();
  });
  handle(IPC_CHANNELS.installUpdate, () => ensureUpdater().install());
  /*
   * Electron's own accounting for this app's process tree. It costs nothing to
   * collect and needs no native code — which is also its limit: per-process
   * disk throughput and a host-wide process scan are not exposed here, so they
   * are absent rather than guessed at.
   */
  /*
   * Host conditions, all from Electron's powerMonitor. Worth reporting next to
   * the process table because they explain it: a machine on battery in a
   * serious thermal state is throttling, and a slow agent turn is the symptom
   * rather than the cause.
   */
  handle(IPC_CHANNELS.sourceControlTools, () => requireEngine().sourceControlTools());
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
  // The renderer has painted the app, not just an empty document.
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
  handle(IPC_CHANNELS.remoteStatus, () => ({
    reach: remoteAccess.reach,
    ...(remoteReachFromArgs(process.argv, process.env) !== undefined ? { heldByLaunch: true } : {}),
    controlAvailable: remoteAccess.handle?.controlAvailable ?? false,
    phoneAvailable: remoteAccess.handle?.phoneAvailable ?? false,
    ...(remoteAccess.handle ? { url: remoteAccess.handle.url } : {}),
    ...(remoteAccess.pairingUrl ? { pairingUrl: remoteAccess.pairingUrl } : {}),
    ...(remoteAccess.error ? { error: remoteAccess.error } : {}),
    devices: (remoteAccess.handle?.sessions() ?? []).map((session) => ({
      id: session.id,
      label: session.label,
      ...(session.transport ? { transport: session.transport } : {}),
      scopes: session.scopes,
      createdAt: session.createdAt,
      lastSeenAt: session.lastSeenAt,
      expiresAt: session.expiresAt,
    })),
  }));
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
  handle(IPC_CHANNELS.rendererReady, async (surface) => {
    /*
     * The renderer says which window it is, because the two are the same
     * bundle. The pet reveals itself without taking focus — it is an
     * indicator, not somewhere to go.
     */
    if (surface === "pet") {
      if (petWindow && !petWindow.isDestroyed() && !petWindow.isVisible()) petWindow.showInactive();
      return true;
    }
    const mainWindow = desktopWindow.current;
    if (mainWindow && !mainWindow.isVisible()) mainWindow.show();
    mainWindow?.webContents.invalidate();
    rendererReady = true;
    deliverDeepLink();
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
            remoteListeners.add(listener);
            try {
              requireEngine().events.emit("state", payload);
              reportFullscreen();
              if (windowFocused()) throw new Error("Closed window still has focus");
              if (!delivered) throw new Error("Closed window blocked remote events");
            } finally {
              remoteListeners.delete(listener);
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
  handle(IPC_CHANNELS.providerUsage, () => requireEngine().providerUsage());
  handle(IPC_CHANNELS.turnDiff, (runId, options) => {
    const value = options as { relative?: unknown; summaryOnly?: unknown; ignoreWhitespace?: unknown } | undefined;
    const channel = IPC_CHANNELS.turnDiff;
    return requireEngine().turnDiff(id(runId, channel, 0), { relative: optStr(value?.relative, channel, 1), summaryOnly: optBool(value?.summaryOnly, channel, 1), ignoreWhitespace: optBool(value?.ignoreWhitespace, channel, 1) });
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
  handle(IPC_CHANNELS.rateRun, (runId, value) => {
    const channel = IPC_CHANNELS.rateRun;
    const rating = readRatingValue(value);
    if (rating === undefined) throw new Error("A rating is thumbs up, thumbs down or none.");
    return requireEngine().rateRun(id(runId, channel, 0), rating);
  });
  handleArgs(IPC_CHANNELS.runRatings, [id], (sessionId: string) => requireEngine().runRatings(sessionId));
  handle(IPC_CHANNELS.resultsLeaderboard, () => requireEngine().resultsLeaderboard());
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

function bindEngineEvents(): void {
  if (!engine) return;
  engine.events.on("connection", (status) => send(IPC_EVENTS.connection, status));
  engine.events.on("run", (run: Run) => {
    analytics?.observeRun(run, () => engine?.repos.getSession(run.sessionId));
    send(IPC_EVENTS.run, run);
    notifyRunSettled(run);
    applyKeepAwake(engine?.getSettings());
    refreshTrayAttention();
    refreshDockBadge();
  });
  engine.events.on("session-woke", (session: Session) => notifySessionWoke(session));
  engine.events.on("run-event", (event) => send(IPC_EVENTS.run, event));
  engine.events.on("long-command", notifyLongCommand);
  engine.events.on("message", (message) => send(IPC_EVENTS.message, message));
  engine.events.on("state", (payload: { command?: string } | undefined) => {
    send(IPC_EVENTS.state, payload);
    // Read, settle and snooze change what is waiting; settings may turn the badge off.
    const command = payload?.command;
    if (command === "sessions-updated" || command === "settings-updated" || command === "config-updated") { refreshDockBadge(); refreshTrayAttention(); }
    if (command === "sessions-updated") desktopNotices.viewed((sessionId) => engine?.repos.getSession(sessionId)?.lastViewedAt);
    if (command === "config-updated") void applyDesktopSettings(engine?.getSettings());
  });
  engine.events.on("approval", (approval: ApprovalRequest) => {
    send(IPC_EVENTS.approval, approval);
    if (approval.status === "pending") notifyApproval(approval);
    refreshTrayAttention();
    refreshDockBadge();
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
  const openSettings = () => send(IPC_EVENTS.state, { command: "settings" });
  const openAbout = () => send(IPC_EVENTS.state, { command: "about" });
  const restartItem: Electron.MenuItemConstructorOptions = {
    label: safeMode ? "Restart Normally" : "Restart Without Customizations",
    click: () => restartWithSafeMode(!safeMode),
  };
  const mac = process.platform === "darwin";
  const template: Electron.MenuItemConstructorOptions[] = [
    ...(mac
      ? [
          {
            label: app.name,
            submenu: [
              {
                label: "About Capsule",
                click: openAbout,
              },
              { type: "separator" as const },
              {
                label: "Settings…",
                accelerator: "CommandOrControl+,",
                click: openSettings,
              },
              restartItem,
              { type: "separator" as const },
              { role: "services" as const },
              { type: "separator" as const },
              { role: "hide" as const },
              { role: "hideOthers" as const },
              { role: "unhide" as const },
              { type: "separator" as const },
              { role: "quit" as const },
            ],
          },
        ]
      : []),
    {
      label: "File",
      submenu: [
        {
          label: "New Task",
          accelerator: "CommandOrControl+N",
          click: () => commandWindow({ command: "new-task" }),
        },
        {
          label: "Open Folder…",
          accelerator: "CommandOrControl+O",
          click: () => commandWindow({ command: "open-folder" }),
        },
        {
          label: "Open Files…",
          accelerator: "CommandOrControl+Shift+O",
          click: () => commandWindow({ command: "open-files" }),
        },
        {
          label: "New Project from Folder…",
          accelerator: "CommandOrControl+Shift+N",
          click: () => commandWindow({ command: "new-project" }),
        },
        ...(!mac
          ? [
              { type: "separator" as const },
              {
                label: "Settings…",
                accelerator: "CommandOrControl+,",
                click: openSettings,
              },
              restartItem,
            ]
          : []),
        { role: "close" },
      ],
    },
    { role: "editMenu" },
    {
      label: "View",
      submenu: [
        {
          label: "Command Palette",
          accelerator: "CommandOrControl+K",
          click: () => commandWindow({ command: "palette" }),
        },
        {
          label: "Skills",
          accelerator: "CommandOrControl+Shift+S",
          click: () => commandWindow({ command: "skills" }),
        },
        {
          label: "Runtimes",
          accelerator: "CommandOrControl+Shift+R",
          click: () => commandWindow({ command: "harness" }),
        },
        { type: "separator" },
        {
          label: "Reload",
          accelerator: "CommandOrControl+R",
          click: () => {
            const window = desktopWindow.current;
            if (window) reloadWorkspace(window);
          },
        },
        { role: "toggleDevTools" },
        { type: "separator" },
        { role: "togglefullscreen" },
      ],
    },
    { role: "windowMenu" },
    {
      role: "help",
      submenu: [
        {
          label: "About Capsule",
          click: openAbout,
        },
        {
          label: "Explore skills.sh",
          click: () => void shell.openExternal("https://skills.sh"),
        },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function createTray(): void {
  if (tray) return;
  try {
    const image =
      loadIcon("trayTemplate@2x.png") ??
      loadIcon("trayTemplate.png") ??
      loadIcon("icon.png") ??
      nativeImage.createEmpty();
    if (process.platform === "darwin" && !image.isEmpty()) {
      image.setTemplateImage(true);
    }
    tray = new Tray(image);
    tray.setToolTip("Capsule");
    buildTrayMenu();
  } catch (error) {
    console.warn("Menu bar extra failed", error);
  }
}

/*
 * The menu bar extra, as a place to find the thread that wants you.
 *
 * It held a fixed list of destinations and never changed, so with a dozen
 * threads running there was no way to tell which one had stopped for a
 * decision without opening them. The threads waiting on a person go at the
 * top, most urgent first, and clicking one opens it.
 */
function trayAction(action: TrayAction): void {
  switch (action.kind) {
    case "open-session": commandWindow({ command: "open-session", sessionId: action.sessionId }); break;
    case "new-conversation": commandWindow({ command: "new-task" }); break;
    case "show": revealWindow(); break;
    case "settings": commandWindow({ command: "settings" }); break;
    case "quit": app.quit(); break;
    case "companion":
      if (action.open) openPetWindow();
      else closePetWindow();
      buildTrayMenu();
      break;
  }
}

function toElectronMenu(items: TrayMenuItem[]): Electron.MenuItemConstructorOptions[] {
  return items.map((item) => ({
    label: item.label,
    sublabel: item.sublabel,
    type: item.type === "submenu" ? undefined : item.type,
    checked: item.checked,
    enabled: item.enabled,
    accelerator: item.accelerator,
    // The shortcuts belong to the window; the menu only shows them.
    registerAccelerator: false,
    submenu: item.submenu ? toElectronMenu(item.submenu) : undefined,
    click: item.action ? () => trayAction(item.action!) : undefined,
  }));
}

function buildTrayMenu(): void {
  if (!tray) return;
  try {
    let input: TrayMenuInput = {
      summary: { items: [], counts: { "needs-input": 0, blocked: 0, ready: 0, running: 0 } },
      sessions: [], latestRuns: [], projectNames: new Map(), companionOpen: isPetOpen(), canOpenWindow: startup.canOpenWindow,
    };
    // The menu must open whatever the engine is doing.
    try {
      if (engine) {
        const latestRuns = engine.listLatestRunStates();
        const sessions = engine.listSessions();
        input = {
          ...input,
          // Latest per thread, as the Dock counts: an old failed turn is history, not something waiting.
          summary: summariseAttention({ sessions, runs: latestRuns }),
          sessions,
          latestRuns,
          projectNames: new Map(engine.listProjects().map((project) => [project.id, project.name])),
        };
      }
    } catch { /* an empty menu still quits and reopens */ }
    tray.setContextMenu(Menu.buildFromTemplate(toElectronMenu(trayMenuTemplate(input))));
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

async function startEngine(): Promise<void> {
  engineStarted = startEngineOnce();
  await engineStarted;
}

async function startEngineOnce(): Promise<void> {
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
    browserMcp = await startBrowserMcpServer((operation) => updateAdmission.run(IPC_CHANNELS.setBrowserControl, operation));
    if (process.platform === "darwin") {
      simulatorMcp = await startSimulatorMcpServer((operation) => updateAdmission.run(IPC_CHANNELS.simulatorAction, operation)).catch((error: unknown) => {
        console.warn("Simulator tools unavailable:", error instanceof Error ? error.message : error);
        return undefined;
      });
    }
    /* Board tasks an agent may create from its thread; the engine scopes each call to that thread's project. */
    tasksMcp = await startTasksMcpServer(
      (threadId, name, args) => engine ? engine.callAgentTaskTool(threadId, name, args) : Promise.resolve({ ok: false, detail: "Capsule is closing." }),
      (operation) => updateAdmission.run(IPC_CHANNELS.createBoardCard, operation),
    ).catch((error: unknown) => {
      console.warn("Task tools unavailable:", error instanceof Error ? error.message : error);
      return undefined;
    });
    engine.offerDirectMcpServers(({ threadId, harnessId }) => {
      if (!threadId || !browserMcp) return { servers: [], dispose: () => {} };
      const tasks = tasksMcp?.register({ threadId });
      const connection = browserMcp.register(browserAccess.target(threadId, harnessId));
      /*
       * The simulator tools reach only the device the user attached in this
       * thread's panel, and only while the setting allows it; both are read
       * at call time, so turning either off cuts a running agent off too.
       */
      const simulator = simulatorMcp?.register({
        threadId,
        allowed: () => engine?.getSettings().agentSimulatorAccess === true,
      });
      return { servers: [{
        type: "http",
        name: "capsule-browser",
        url: connection.url,
        headers: Object.entries(connection.headers).map(([name, value]) => ({ name, value })),
      }, ...(simulator ? [{
        type: "http" as const,
        name: "capsule-simulator",
        url: simulator.url,
        headers: Object.entries(simulator.headers).map(([name, value]) => ({ name, value })),
      }] : []), ...(tasks ? [{
        type: "http" as const,
        name: "capsule-tasks",
        url: tasks.url,
        headers: Object.entries(tasks.headers).map(([name, value]) => ({ name, value })),
      }] : [])], dispose: () => { connection.dispose(); simulator?.dispose(); tasks?.dispose(); backgroundBrowsers.revokeAgent(threadId); browserAccess.revoke(threadId); } };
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
  send(IPC_EVENTS.connection, await engine.getStatus());
}


/*
 * `capsule://` links.
 *
 * A link is how another app hands work over: a pairing page, a note, a
 * terminal. Only routes the app already has are honoured — a link cannot ask
 * for anything the menu cannot — and an unknown one just brings the window
 * forward rather than failing silently.
 */
const APP_SCHEME = "capsule";
const ownsProfile = app.requestSingleInstanceLock();
const startup = new Startup(ownsProfile);
/*
 * A command for the window that waits until it can be heard. Once the main
 * window closed, tray, menu and pet actions sent to nobody and showed nothing;
 * they now reopen it and the command lands when the new renderer is ready.
 */
let pendingCommand: { command: string; [key: string]: unknown } | undefined;

function commandWindow(payload: { command: string; [key: string]: unknown }): void {
  pendingCommand = payload;
  revealWindow();
  deliverDeepLink();
}
let rendererReady = false;
let smokeWindowReloaded = false;
let smokeWindowReopened = false;

function revealWindow(): void {
  if (!startup.canOpenWindow) return;
  const mainWindow = desktopWindow.current;
  if (!mainWindow) {
    rendererReady = false;
    desktopWindow.current = createWindow();
    return;
  }
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

function handleDeepLink(raw: string): void {
  if (!ownsProfile || shutdown.started) return;
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return;
  }
  if (parsed.protocol !== `${APP_SCHEME}:`) return;
  // `capsule://settings`, `capsule://skills`, and so on: the same commands the
  // menu sends, named the same way.
  const route = (parsed.hostname || parsed.pathname.replace(/^\/+/, "")).toLowerCase();
  const allowed = ["settings", "skills", "approvals", "runs", "harness", "palette", "about"];
  if (allowed.includes(route)) pendingCommand = { command: route };
  revealWindow();
  deliverDeepLink();
}

function deliverDeepLink(): void {
  if (!startup.canOpenWindow || !rendererReady || !pendingCommand) return;
  send(IPC_EVENTS.state, pendingCommand);
  pendingCommand = undefined;
}

/*
 * One Capsule per profile.
 *
 * Two instances open the same SQLite file, keep their own idea of which agent
 * sessions are live, both watch the same pull requests, and both try to bind
 * the remote-access port. Nothing stopped it: a second launch simply started
 * and neither said a word. The second instance now hands its argv to the first
 * and quits.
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

registerBackdropScheme();

app.whenReady().then(() => startup.run(async () => {
  app.setName("Capsule");
  serveBackdropImages((token) => engine?.config.backdropImage(token));
  if (process.platform === "win32") app.setAppUserModelId("ai.capsule.desktop");
  app.setAsDefaultProtocolClient(APP_SCHEME);
  augmentPath();
  applyDockIcon();
  registerIpc();
  powerMonitor.on("suspend", () => petVoice.cancel());
  // Started before the window so the renderer's first calls have a promise to
  // wait on, and awaited after so the window still appears while it opens.
  const starting = startEngine();
  startResourceSampling();
  createMenu();
  createTray();
  desktopWindow.current = createWindow();
  const launchLink = process.argv.find((arg) => arg.startsWith(`${APP_SCHEME}://`));
  if (launchLink) handleDeepLink(launchLink);
  try {
    await starting;
  } catch (error) {
    console.error("Capsule engine failed to start", error);
  }
  if (shutdown.started) return;
  await announceRemoteAccess();

  app.on("activate", () => {
    // Companions and hidden browser pages are not the workspace window.
    revealWindow();
  });

  /*
   * A socket does not survive a closed lid. Nothing reconnected it, so the
   * Gateway stayed dead after every sleep until someone noticed the offline
   * banner and pressed Connect. Reconnect on wake, and only when it was
   * connected before — an app deliberately left offline stays offline.
   */
  powerMonitor.on("resume", () => {
    void (async () => {
      try {
        if (shutdown.started) return;
        const status = await engine?.getStatus();
        if (!status || status.state === "connected") return;
        if (!engine?.getSettings().gatewayUrl) return;
        await engine.connectGateway();
        send(IPC_EVENTS.connection, await engine.getStatus());
      } catch {
        // Still asleep, still offline, or the Gateway is gone. The banner
        // already says so and a manual Connect still works.
      }
    })();
  });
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
/** Arguments for the instance that starts once this one has quit, if any. */
let pendingRelaunch: string[] | undefined;

/*
 * Into or out of safe mode. The relaunch is registered only once quitting is
 * settled, so choosing "Keep working" over running turns cancels it too.
 */
function restartWithSafeMode(on: boolean): void {
  if (!on) delete process.env.CAPSULE_SAFE_MODE;
  pendingRelaunch = relaunchArgs(process.argv, on);
  app.quit();
}

app.on("will-quit", () => {
  if (pendingRelaunch) app.relaunch({ args: pendingRelaunch });
});
const shutdown = new Shutdown(async () => {
  petVoice.cancel();
  // Startup may be opening the database or a server when Quit arrives. Stop
  // those resources after they exist, rather than leaking a late completion.
  await startup.settled();
  analytics?.stop();
  applyKeepAwake(undefined);
  if (sampleTimer) clearInterval(sampleTimer);
  clearTimeout(updateTimer);
  stopAllTerminals();
  backgroundBrowsers.closeAll();
  const results = await Promise.allSettled([
    engine?.stop(), browserMcp?.close(), simulatorMcp?.close(), tasksMcp?.close(), remoteAccess.set("off"), import("./simulator.js").then((m) => m.stopSimulatorBridges()),
  ]);
  for (const result of results) {
    if (result.status === "rejected") console.error("Capsule shutdown cleanup failed", result.reason);
  }
}, (error) => console.error("Capsule shutdown", error));

app.on("before-quit", (event) => {
  if (!ownsProfile) return;
  if (shutdown.ready) {
    if (process.env.CAPSULE_SMOKE_TEST) console.log("capsule: shutdown complete");
    return;
  }
  event.preventDefault();
  if (shutdown.started) return;
  const running = engine?.listRuns().filter((run) =>
    ["running", "queued", "waiting", "approval_required"].includes(run.status),
  ).length ?? 0;
  const mainWindow = desktopWindow.current;
  if (running > 0 && !quitConfirmed && mainWindow) {
    revealWindow();
    const choice = dialog.showMessageBoxSync(mainWindow, {
      type: "question",
      buttons: ["Quit anyway", "Keep working"],
      defaultId: 1,
      cancelId: 1,
      message: running === 1 ? "A turn is still running." : `${running} turns are still running.`,
      detail: "Quitting stops agents started directly by Capsule and disconnects from the Gateway. Gateway-hosted work may continue. Anything already written stays.",
    });
    if (choice !== 0) {
      pendingRelaunch = undefined;
      return;
    }
    quitConfirmed = true;
  }
  startup.cancel();
  pendingCommand = undefined;
  send(IPC_EVENTS.state, { command: "app-shutting-down" });
  shutdown.quitWhenDone(() => app.quit(), () => app.exit(0));
});
