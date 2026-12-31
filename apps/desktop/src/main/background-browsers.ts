import { BrowserWindow, type Event } from "electron";
import { randomUUID } from "node:crypto";
import { browserDevice, type BackgroundBrowserCommand, type BackgroundBrowserView } from "@capsule/shared";
import { emulateAppearance, emulateDevice } from "./browser-view";
import { isLocalAddress } from "./browser-certificates";
import { browserScreenshot, openPage, readNavigableUrl, type BrowserTarget } from "./browser-tools";
import { secureBrowserSession } from "./browser-security";
import { observeBrowser } from "./browser-diagnostics";

const MAX_PAGES = 4;
const WIDTH = 1024, HEIGHT = 768;
const LIFETIME_MS = 30 * 60_000;
interface Page {
  window: BrowserWindow;
  expiresAt: number;
  timer: ReturnType<typeof setTimeout>;
  agentAllowed: boolean;
  agentGeneration: number;
  /** The agent opened it for itself. It ends with the agent. */
  own?: boolean;
  /** Everything it loads comes from this computer, so a page cannot carry the project's files anywhere. */
  local: boolean;
  /** Where the agent last pointed, and how many times it has. */
  pointer?: BackgroundBrowserView["pointer"];
  harnessId?: string;
  remoteShared: boolean;
  error?: string;
  epoch: number;
  cached?: BackgroundBrowserView;
  capturing?: Promise<BackgroundBrowserView>;
}

/** Explicit, temporary pages. No invisible process restoration or profile import. */
export class BackgroundBrowsers {
  private readonly pages = new Map<string, Page>();

  constructor(private readonly anySite: () => boolean = () => false) {}

  has(owner: string): boolean { return this.pages.has(owner); }
  isOwn(owner: string): boolean { return this.pages.get(owner)?.own === true; }
  /** Whether an agent may go there unasked: anywhere on a page the person gave it or with the setting on, else only to what this computer serves. */
  mayOpen(owner: string, url = ""): boolean {
    const page = this.pages.get(owner);
    return (page ? !page.local : this.anySite()) || isLocalAddress(url);
  }
  get size(): number { return this.pages.size; }
  /** Pages the person started. An agent's own holds nothing they would miss. */
  get kept(): number { return [...this.pages.values()].filter((page) => !page.own).length; }

  async control(owner: string, command: BackgroundBrowserCommand, harnessId?: string, local = false): Promise<BackgroundBrowserView> {
    if (command.kind === "close") { this.close(owner); return { exists: false }; }
    let page = this.pages.get(owner);
    if (command.kind === "start") {
      if (page) throw new Error("This conversation already has a background page. Close it before starting another.");
      if (this.pages.size >= MAX_PAGES) throw new Error("At most four background pages can run. Close one first.");
      const { url, detail } = readNavigableUrl(command.url);
      if (!url) throw new Error(detail);
      const window = new BrowserWindow({ show: false, width: WIDTH, height: HEIGHT, useContentSize: true, webPreferences: {
        partition: `capsule-background:${randomUUID()}`, sandbox: true, contextIsolation: true,
        nodeIntegration: false, nodeIntegrationInSubFrames: false, nodeIntegrationInWorker: false,
        webSecurity: true, allowRunningInsecureContent: false, backgroundThrottling: false, disableDialogs: true,
      } });
      const partition = window.webContents.session;
      const opens = (address: string) => Boolean(readNavigableUrl(address).url) && (!local || isLocalAddress(address));
      secureBrowserSession(partition);
      observeBrowser(window.webContents);
      window.webContents.setAudioMuted(true);
      // There is one page, so what would open in a tab of its own opens here.
      window.webContents.setWindowOpenHandler(({ url: opened }) => {
        if (opens(opened)) void window.loadURL(opened).catch(() => { /* Its diagnostics say why. */ });
        return { action: "deny" };
      });
      window.webContents.on("will-prevent-unload", (event) => event.preventDefault());
      const guardNavigation = (event: Event, destination: string) => { if (!opens(destination)) event.preventDefault(); };
      window.webContents.on("will-navigate", guardNavigation);
      window.webContents.on("will-redirect", guardNavigation);
      window.webContents.session.webRequest.onBeforeRequest((details, callback) => {
        // WebSocket subresources carry live reload and app updates. Top-level
        // navigation still goes through the separate HTTP(S)-only guards.
        callback({ cancel: !/^(?:data:|blob:)/.test(details.url) && !(/^(?:https?|wss?):/.test(details.url) && (!local || isLocalAddress(details.url))) });
      });
      const entry: Page = { window, expiresAt: Date.now() + LIFETIME_MS, agentAllowed: false, agentGeneration: 0, remoteShared: false, epoch: 0, local,
        timer: setTimeout(() => { if (this.pages.get(owner) === entry) this.close(owner); }, LIFETIME_MS) };
      entry.timer.unref();
      window.on("closed", () => {
        clearTimeout(entry.timer);
        if (this.pages.get(owner) === entry) this.pages.delete(owner);
        // A closed hidden window must not leave a service worker or its profile
        // networking in the background. This partition belongs only to this page.
        partition.webRequest.onBeforeRequest((_details, callback) => callback({ cancel: true }));
        void Promise.all([partition.closeAllConnections(), partition.clearStorageData(), partition.clearCache()])
          .catch(() => { /* App shutdown may already have disposed Chromium. */ });
      });
      window.webContents.on("did-start-navigation", (_event, _url, inPlace, main) => {
        if (main && !inPlace) { entry.epoch++; entry.cached = undefined; entry.error = undefined; }
      });
      window.webContents.on("render-process-gone", () => { entry.error = "The page process stopped. Close this page and start it again."; entry.cached = undefined; entry.epoch++; });
      this.pages.set(owner, entry);
      page = entry;
      try {
        // Name lookups and calls between browsers are not requests, so those go to a proxy that is not there. Chromium never sends this computer's own addresses to one.
        if (local) { window.webContents.setWebRTCIPHandlingPolicy("disable_non_proxied_udp"); await partition.setProxy({ proxyRules: "127.0.0.1:9" }); }
        await openPage(window.webContents, url);
      }
      catch (failure) { entry.error = failure instanceof Error ? failure.message : String(failure); }
    } else {
      if (!page || page.window.isDestroyed()) throw new Error("No background page is running for this conversation.");
      if (command.kind === "agent") {
        if (typeof command.allowed !== "boolean") throw new Error("Invalid agent grant.");
        if (command.allowed && !harnessId) throw new Error("Start a direct agent in this conversation before allowing background control.");
        page.agentAllowed = command.allowed; page.harnessId = harnessId; page.agentGeneration++;
      } else if (command.kind === "share") {
        if (typeof command.allowed !== "boolean") throw new Error("Invalid remote sharing grant.");
        page.remoteShared = command.allowed;
      } else throw new Error("Unknown background browser operation.");
      page.epoch++; page.cached = undefined;
    }
    return this.inspect(owner, false);
  }

  /** A page the agent opens for itself. Another conversation's own page, the oldest, makes room when all are taken. */
  async openOwn(owner: string, harnessId: string, url: string): Promise<BrowserTarget> {
    if (!this.mayOpen(owner, url)) throw new Error("Agents may open only what this computer serves. The person can allow other sites in Settings.");
    if (this.pages.size >= MAX_PAGES) {
      const oldest = [...this.pages].find(([, page]) => page.own && !page.remoteShared);
      if (oldest) this.close(oldest[0]);
    }
    await this.control(owner, { kind: "start", url }, undefined, !this.anySite());
    const page = this.pages.get(owner);
    if (!page) throw new Error("The page closed while it was opening.");
    page.own = true;
    await this.control(owner, { kind: "agent", allowed: true }, harnessId);
    if (page.error) throw new Error(page.error);
    return this.target(owner, harnessId)!.acquire!();
  }

  target(owner: string, harnessId: string): BrowserTarget | undefined {
    const page = this.pages.get(owner);
    if (!page) return undefined;
    const check = () => {
      if (this.pages.get(owner) !== page || page.window.isDestroyed() || !page.agentAllowed || page.harnessId !== harnessId) {
        throw new Error("Background page access is off for this agent. Enable it in this conversation's Browser panel.");
      }
    };
    return {
      check, contents: () => { check(); return page.window.webContents; },
      acquire: () => {
        check();
        const generation = page.agentGeneration;
        const checkLease = () => {
          check();
          if (generation !== page.agentGeneration) throw new Error("Background page access changed during this operation. Retry with the current grant.");
        };
        return {
          check: checkLease, contents: () => { checkLease(); return page.window.webContents; },
          limits: () => page.local ? " It is a private page for what this computer serves: files and links from other sites do not load here." : "",
          used: (spot) => { page.pointer = { ...spot, count: (page.pointer?.count ?? 0) + 1 }; page.cached = undefined; },
          view: async ({ device, appearance }) => {
            checkLease();
            const { webContents } = page.window, size = browserDevice(device);
            if (size) { emulateDevice(webContents, size.id); page.window.setContentSize(size.width ?? WIDTH, size.height ?? HEIGHT); }
            if (appearance) await emulateAppearance(webContents, appearance);
            page.epoch++; page.cached = undefined;
          },
        };
      },
    };
  }

  /** Shared reads cannot create pages, grant access, navigate, or expose private previews. */
  async inspect(owner: string, remote: boolean): Promise<BackgroundBrowserView> {
    const page = this.pages.get(owner);
    if (!page || page.window.isDestroyed()) return { exists: false };
    if (remote && !page.remoteShared) return { exists: true, remoteShared: false };
    if (page.cached && Date.now() - (page.cached.capturedAt ?? 0) < 1000) return page.cached;
    if (page.capturing) return page.capturing.then(() => this.inspect(owner, remote));
    const epoch = page.epoch;
    const capture = (async (): Promise<BackgroundBrowserView> => {
      const contents = page.window.webContents;
      const result: BackgroundBrowserView = { exists: true, agentAllowed: page.agentAllowed, remoteShared: page.remoteShared, own: page.own, pointer: page.pointer,
        expiresAt: page.expiresAt, url: contents.getURL().slice(0, 2048), error: page.error, capturedAt: Date.now() };
      if (!page.error && !contents.isLoading()) {
        try {
          const screenshot = await browserScreenshot({ contents: () => contents });
          if (screenshot.ok && screenshot.image) result.image = `data:image/jpeg;base64,${screenshot.image.data}`;
          else result.error = screenshot.detail;
        } catch (failure) { result.error = failure instanceof Error ? failure.message : String(failure); }
      }
      if (this.pages.get(owner) !== page || epoch !== page.epoch || (remote && !page.remoteShared)) {
        return { exists: this.pages.has(owner), remoteShared: false };
      }
      page.cached = result;
      return result;
    })();
    page.capturing = capture;
    try { return await capture; }
    finally { if (page.capturing === capture) page.capturing = undefined; }
  }

  close(owner: string): void {
    const page = this.pages.get(owner);
    if (!page) return;
    this.pages.delete(owner); clearTimeout(page.timer); page.epoch++;
    if (!page.window.isDestroyed()) page.window.destroy();
  }
  /** The setting changed, so pages opened under the other rule go. */
  followSetting(): void { for (const [owner, page] of [...this.pages]) if (page.own && page.local === this.anySite()) this.close(owner); }
  revokeAgent(owner: string): void {
    const page = this.pages.get(owner);
    if (page?.own) { this.close(owner); return; }
    if (page) { page.agentAllowed = false; page.harnessId = undefined; page.agentGeneration++; page.epoch++; page.cached = undefined; }
  }
  closeAll(): void { for (const owner of this.pages.keys()) this.close(owner); }
}
