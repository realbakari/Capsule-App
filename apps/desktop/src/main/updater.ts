import { existsSync } from "node:fs";
import { isNewerRelease, type UpdateCheck } from "@capsule/shared";

export type UpdaterState = "idle" | "checking" | "available" | "downloading" | "ready" | "installing" | "unavailable";
export interface UpdaterStatus {
  state: UpdaterState;
  current: string;
  latest?: string;
  percent?: number;
  notes?: string;
  detail?: string;
  retry?: "check" | "download" | "install";
  checked?: boolean;
  notApplied?: string;
}

/** The library owns downloads and signature verification; this owns UI state. */
export interface AutoUpdaterLike {
  autoDownload: boolean;
  autoInstallOnAppQuit: boolean;
  checkForUpdates(): Promise<unknown>;
  downloadUpdate(): Promise<unknown>;
  quitAndInstall(isSilent?: boolean, isForceRunAfter?: boolean): void;
  on(event: string, handler: (...args: never[]) => void): unknown;
}
export interface UpdaterOptions {
  updater: AutoUpdaterLike;
  currentVersion: string;
  canInstall: boolean;
  onStatus: (status: UpdaterStatus) => void;
  autoDownload?: () => boolean;
  /** Check active work and flush persistence before native code closes windows. */
  prepareInstall?: () => Promise<void>;
  /** Synchronous admission, held until native quit or a cancelled attempt. */
  reserveInstall?: () => () => void;
  /** macOS local staging, without registering a future automatic quit. */
  stageInstall?: (signal: AbortSignal) => Promise<void>;
  /** The last step before the native code closes every window and quits. */
  leaving?: () => void;
  /** A download finished, so anything prepared from an earlier one is out of date. */
  downloaded?: () => void;
  /** The version the previous launch quit to install and did not come back on. */
  notApplied?: string;
  /** Remembers the version being installed, so the next launch can tell whether it applied. */
  recordInstall?: (target: string) => void;
}

const DEVELOPMENT_BUILD = "This is a development build. Updates install in the released app.";

export class Updater {
  private status: UpdaterStatus;
  private checking?: Promise<UpdaterStatus>;
  /** Where the finished download is, as the library reported it. */
  private files: string[] = [];
  /** A check made while an update is already waiting: it may find a newer one, and otherwise changes nothing. */
  private quiet = false;
  private installation?: { controller: AbortController; release?: () => void };
  constructor(private readonly options: UpdaterOptions) {
    // A build that cannot replace itself says so from the first read, before anyone presses check.
    this.status = options.canInstall ? { state: "idle", current: options.currentVersion, checked: false, notApplied: options.notApplied }
      : { state: "unavailable", current: options.currentVersion, detail: DEVELOPMENT_BUILD };
    const updater = options.updater;
    updater.autoDownload = false;
    updater.autoInstallOnAppQuit = false;
    updater.on("update-available", ((info: { version?: string; releaseNotes?: unknown }) => {
      const replaces = this.status.state === "ready" && Boolean(info.version && this.status.latest && isNewerRelease(info.version, this.status.latest));
      if (["downloading", "ready", "installing"].includes(this.status.state) && !replaces) return;
      this.set({ state: "available", latest: info.version, detail: undefined, retry: undefined, percent: undefined,
        notes: typeof info.releaseNotes === "string" ? info.releaseNotes : undefined });
      if (this.options.canInstall && (replaces || this.options.autoDownload?.())) void this.download();
    }) as never);
    updater.on("update-not-available", (() => {
      if (["downloading", "ready", "installing"].includes(this.status.state)) return;
      this.set({ state: "idle", checked: true, latest: undefined, notes: undefined, detail: undefined, retry: undefined, percent: undefined });
    }) as never);
    updater.on("download-progress", ((progress: { percent?: number }) => {
      if (this.status.state === "ready" || this.status.state === "installing") return;
      this.set({ state: "downloading", percent: Number.isFinite(progress.percent) ? Math.max(0, Math.min(100, Math.round(progress.percent!))) : 0 });
    }) as never);
    updater.on("update-downloaded", ((info: { version?: string }) => {
      if (this.status.state === "installing") return;
      this.options.downloaded?.();
      this.set({ state: "ready", latest: info.version ?? this.status.latest, percent: 100, detail: undefined, retry: undefined });
    }) as never);
    updater.on("error", ((error: Error) => { if (!this.quiet || this.status.state !== "ready") this.fail(error); }) as never);
  }

  current(): UpdaterStatus { return this.status; }

  check(): Promise<UpdaterStatus> {
    if (!this.options.canInstall) {
      this.set({ state: "unavailable", detail: DEVELOPMENT_BUILD, retry: undefined });
      return Promise.resolve(this.status);
    }
    if (["downloading", "installing"].includes(this.status.state)) return Promise.resolve(this.status);
    if (this.checking) return this.checking;
    const quiet = this.quiet = this.status.state === "ready";
    if (!quiet) this.set({ state: "checking", detail: undefined, retry: undefined });
    const operation = Promise.resolve().then(() => this.options.updater.checkForUpdates())
      .catch((error) => { if (!quiet) this.fail(error); }).then(() => this.status);
    this.checking = operation;
    void operation.finally(() => { if (this.checking === operation) { this.checking = undefined; this.quiet = false; } });
    return operation;
  }

  async download(): Promise<UpdaterStatus> {
    if (!this.options.canInstall || this.status.state !== "available") return this.status;
    this.set({ state: "downloading", percent: 0, detail: undefined, retry: undefined });
    try {
      const files = await this.options.updater.downloadUpdate();
      this.files = Array.isArray(files) ? files.filter((file): file is string => typeof file === "string") : [];
    }
    catch (error) { this.fail(error, "download"); }
    return this.status;
  }

  async install(): Promise<boolean> {
    if (!this.options.canInstall || this.status.state !== "ready") return false;
    if (this.offerAgainIfGone()) return false;
    const attempt = { controller: new AbortController(), release: undefined as (() => void) | undefined };
    this.installation = attempt;
    this.set({ state: "installing", detail: undefined, retry: undefined, notApplied: undefined });
    try {
      attempt.release = this.options.reserveInstall?.();
      await this.options.prepareInstall?.();
      // Native updater errors can arrive while persistence is being flushed.
      // A failed attempt must stay recoverable instead of closing the app.
      if (this.installation !== attempt) return false;
      await this.options.stageInstall?.(attempt.controller.signal);
      if (this.installation !== attempt) return false;
      if (this.status.latest) this.options.recordInstall?.(this.status.latest);
      this.options.leaving?.();
      this.options.updater.quitAndInstall(false, true);
      return true;
    } catch (error) {
      // A native error can end this attempt while its preparation still awaits.
      // Its late rejection must not release or overwrite a newer retry.
      if (this.installation === attempt) this.fail(error, "install");
      return false;
    }
  }

  private fail(error: unknown, operation?: "check" | "download" | "install"): void {
    if (this.installation) {
      const attempt = this.installation;
      this.installation = undefined;
      attempt.controller.abort();
      attempt.release?.();
    }
    if (this.offerAgainIfGone()) return;
    // Duplicate library error events must not discard the offer or downloaded file.
    const hasDownloadedUpdate = this.status.state === "ready" || this.status.state === "installing";
    const retry = hasDownloadedUpdate ? "install"
      : this.status.retry ?? operation ?? (this.status.state === "downloading" ? "download" : "check");
    this.set({
      state: retry === "download" ? "available" : retry === "install" ? "ready" : "unavailable",
      retry,
      detail: error instanceof Error ? error.message : String(error),
    });
  }
  /** A cleaner can take the download away before it is installed. Trying the same install again would never work. */
  private offerAgainIfGone(): boolean {
    if (!["ready", "installing"].includes(this.status.state) || !this.files.some((file) => !existsSync(file))) return false;
    this.files = [];
    this.set({ state: "available", percent: undefined, retry: undefined, detail: "The downloaded update is no longer on this computer. Download it again." });
    return true;
  }
  private set(patch: Partial<UpdaterStatus>): void {
    this.status = { ...this.status, ...patch, current: this.options.currentVersion };
    this.options.onStatus(this.status);
  }
}

/**
 * One answer for action replies, startup snapshots and broadcasts. `releaseUrl`
 * names the page for a version, so "Release notes" opens the notes for the
 * update on offer even when only the in-place updater has heard of it.
 */
export function mergeUpdateStatus(updater: UpdaterStatus, fallback?: UpdateCheck, releaseUrl?: (version: string) => string): UpdateCheck {
  const latest = updater.latest ?? fallback?.latest;
  // The page and download were read for one release; a later check can move past it.
  const release = !updater.latest || !fallback?.latest || sameVersion(updater.latest, fallback.latest) ? fallback : undefined;
  const url = release?.url ?? (latest && releaseUrl ? releaseUrl(latest) : undefined);
  const common = { current: updater.current, latest, detail: updater.detail, retry: updater.retry, notApplied: updater.notApplied,
    notes: updater.notes, ...(url ? { url } : {}), ...(release?.download ? { download: release.download } : {}) };
  switch (updater.state) {
    case "available": return { ...common, state: "update-available", canInstall: true };
    case "downloading": return { ...common, state: "downloading", percent: updater.percent ?? 0 };
    case "ready": return { ...common, state: "ready-to-install" };
    case "installing": return { ...common, state: "installing" };
    case "checking": return { ...common, state: "checking" };
    case "idle": return { current: updater.current, state: updater.checked === false ? "unknown" : "up-to-date",
      ...(updater.notApplied ? { notApplied: updater.notApplied } : {}) };
    default: return updater.retry ? { ...common, state: "unreachable" }
      : { ...(fallback ?? { state: "unreachable", current: updater.current }),
        development: true,
        detail: [fallback?.detail, updater.detail].filter(Boolean).join(" ") || undefined };
  }
}

/** The record left beside the settings just before Capsule quits to install an update. */
export interface InstallRecord {
  from: string;
  target: string;
}

function sameVersion(a: string, b: string): boolean {
  return a.replace(/^v/i, "") === b.replace(/^v/i, "");
}

/**
 * The version an install attempt meant to bring, when Capsule restarted still
 * on the version it tried to leave. A record from any other version (a manual
 * install, a downgrade) says nothing about this launch.
 */
export function notAppliedVersion(record: unknown, appVersion: string): string | undefined {
  if (typeof record !== "object" || record === null) return undefined;
  const { from, target } = record as Partial<Record<keyof InstallRecord, unknown>>;
  if (typeof from !== "string" || typeof target !== "string") return undefined;
  return sameVersion(from, appVersion) && !sameVersion(target, appVersion) ? target : undefined;
}
