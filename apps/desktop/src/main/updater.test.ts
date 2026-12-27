import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";

import { Updater, mergeUpdateStatus, notAppliedVersion, type AutoUpdaterLike, type UpdaterStatus } from "./updater";

function fakeUpdater() {
  const handlers = new Map<string, (...args: never[]) => void>();
  const api: AutoUpdaterLike & { emit: (event: string, payload?: unknown) => void } = {
    autoDownload: true,
    autoInstallOnAppQuit: false,
    checkForUpdates: vi.fn(async () => undefined),
    downloadUpdate: vi.fn(async () => undefined),
    quitAndInstall: vi.fn(),
    on(event, handler) {
      handlers.set(event, handler);
      return this;
    },
    emit(event, payload) {
      handlers.get(event)?.(payload as never);
    },
  };
  return api;
}

describe("updating in place", () => {
  it("downloads automatically only when enabled, and never installs on quit", async () => {
    const api = fakeUpdater();
    let automatic = false;
    new Updater({ updater: api, currentVersion: "0.6.0", canInstall: true, onStatus: () => {}, autoDownload: () => automatic });
    api.emit("update-available", { version: "0.7.0" });
    expect(api.downloadUpdate).not.toHaveBeenCalled();
    automatic = true;
    api.emit("update-available", { version: "0.7.0" });
    await Promise.resolve();
    expect(api.downloadUpdate).toHaveBeenCalledTimes(1);
    api.emit("update-available", { version: "0.7.0" });
    expect(api.downloadUpdate).toHaveBeenCalledTimes(1);
    expect(api.quitAndInstall).not.toHaveBeenCalled();
    expect(api.autoInstallOnAppQuit).toBe(false);
  });

  it("preserves download retry and the failure when a fallback release exists", async () => {
    const api = fakeUpdater();
    const updater = new Updater({ updater: api, currentVersion: "0.6.0", canInstall: true, onStatus: () => {} });
    api.emit("update-available", { version: "0.7.0" });
    vi.mocked(api.downloadUpdate).mockRejectedValueOnce(new Error("Network interrupted"));
    await updater.download();
    api.emit("error", new Error("Network interrupted"));
    expect(mergeUpdateStatus(updater.current(), { state: "update-available", current: "0.6.0", url: "https://example.test/release" })).toMatchObject({ state: "update-available", canInstall: true, retry: "download", detail: "Network interrupted" });
    await updater.download();
    expect(api.downloadUpdate).toHaveBeenCalledTimes(2);
  });

  it("offers the download again when the file has gone, before installing and after a failure", async () => {
    const api = fakeUpdater();
    const file = path.join(mkdtempSync(path.join(tmpdir(), "capsule-update-")), "Capsule.zip");
    writeFileSync(file, "zip");
    vi.mocked(api.downloadUpdate).mockImplementation(async () => { writeFileSync(file, "zip"); api.emit("update-downloaded", { version: "0.7.0" }); return [file]; });
    let removeWhile = false;
    const updater = new Updater({ updater: api, currentVersion: "0.6.0", canInstall: true, onStatus: () => {},
      stageInstall: async () => { if (removeWhile) { rmSync(file); throw new Error("ENOENT"); } } });
    const gone = { state: "available", latest: "0.7.0", retry: undefined, detail: expect.stringMatching(/no longer on this computer/) };
    api.emit("update-available", { version: "0.7.0" });
    await updater.download();
    rmSync(file);
    expect(await updater.install()).toBe(false);
    expect(updater.current()).toMatchObject(gone);
    await updater.download();
    removeWhile = true;
    expect(await updater.install()).toBe(false);
    expect(updater.current()).toMatchObject(gone);
    removeWhile = false;
    await updater.download();
    expect(await updater.install()).toBe(true);
  });

  it("looks for a newer release while one waits, and replaces it only then", async () => {
    const api = fakeUpdater();
    const downloaded = vi.fn();
    const states: string[] = [];
    const updater = new Updater({ updater: api, currentVersion: "0.6.0", canInstall: true, onStatus: ({ state }) => { states.push(state); }, downloaded });
    api.emit("update-downloaded", { version: "0.7.0" });
    states.length = 0;
    vi.mocked(api.checkForUpdates).mockImplementationOnce(async () => { api.emit("update-available", { version: "0.7.0" }); });
    await updater.check();
    vi.mocked(api.checkForUpdates).mockImplementationOnce(async () => { api.emit("error", new Error("offline")); throw new Error("offline"); });
    await updater.check();
    expect(updater.current()).toMatchObject({ state: "ready", latest: "0.7.0", detail: undefined });
    expect(states).toEqual([]);
    vi.mocked(api.downloadUpdate).mockImplementationOnce(async () => { api.emit("update-downloaded", { version: "0.7.1" }); });
    vi.mocked(api.checkForUpdates).mockImplementationOnce(async () => { api.emit("update-available", { version: "0.7.1" }); });
    await updater.check();
    await vi.waitFor(() => expect(updater.current()).toMatchObject({ state: "ready", latest: "0.7.1" }));
    expect(downloaded).toHaveBeenCalledTimes(2);
  });

  it("reserves install once, blocks active work, and retains the downloaded update", async () => {
    const api = fakeUpdater();
    const prepare = vi.fn().mockRejectedValueOnce(new Error("A turn is running"));
    const updater = new Updater({ updater: api, currentVersion: "0.6.0", canInstall: true, onStatus: () => {}, prepareInstall: prepare });
    api.emit("update-downloaded", { version: "0.7.0" });
    expect(await updater.install()).toBe(false);
    expect(api.quitAndInstall).not.toHaveBeenCalled();
    expect(updater.current()).toMatchObject({ state: "ready", latest: "0.7.0", retry: "install" });
    let finish!: () => void;
    prepare.mockImplementationOnce(() => new Promise<void>((resolve) => { finish = resolve; }));
    const install = updater.install();
    expect(await updater.install()).toBe(false);
    expect(api.quitAndInstall).not.toHaveBeenCalled();
    finish();
    expect(await install).toBe(true);
    expect(api.quitAndInstall).toHaveBeenCalledTimes(1);
  });
  it("leaves download scheduling to the preference-aware wrapper", () => {
    const api = fakeUpdater();
    new Updater({ updater: api, currentVersion: "0.2.0", canInstall: true, onStatus: () => {} });
    expect(api.autoDownload).toBe(false);
    expect(api.autoInstallOnAppQuit).toBe(false);
  });

  it("walks offer, download, restart — each on its own click", async () => {
    const api = fakeUpdater();
    const seen: UpdaterStatus[] = [];
    const updater = new Updater({
      updater: api,
      currentVersion: "0.2.0",
      canInstall: true,
      onStatus: (status) => seen.push(status),
    });

    await updater.check();
    api.emit("update-available", { version: "0.3.0", releaseNotes: "Faster." });
    expect(updater.current()).toMatchObject({ state: "available", latest: "0.3.0" });

    // Nothing installs while only an offer has been made.
    expect(await updater.install()).toBe(false);
    expect(api.quitAndInstall).not.toHaveBeenCalled();

    await updater.download();
    api.emit("download-progress", { percent: 41.6 });
    expect(updater.current()).toMatchObject({ state: "downloading", percent: 42 });

    api.emit("update-downloaded", { version: "0.3.0" });
    expect(updater.current().state).toBe("ready");
    expect(await updater.install()).toBe(true);
    expect(api.quitAndInstall).toHaveBeenCalled();
    expect(seen.at(-1)?.state).toBe("installing");
  });

  it("does not try to replace a build that cannot be replaced", async () => {
    // A development run has nothing to swap, and asking only produces an error
    // to explain away.
    const api = fakeUpdater();
    const updater = new Updater({
      updater: api,
      currentVersion: "0.2.0",
      canInstall: false,
      onStatus: () => {},
    });
    expect(mergeUpdateStatus(updater.current())).toMatchObject({ development: true, detail: expect.stringContaining("development build") });
    expect((await updater.check()).state).toBe("unavailable");
    expect(api.checkForUpdates).not.toHaveBeenCalled();
  });

  it("treats a missing feed as something to route around, not a failure", async () => {
    const api = fakeUpdater();
    const updater = new Updater({
      updater: api,
      currentVersion: "0.2.0",
      canInstall: true,
      onStatus: () => {},
    });
    await updater.check();
    api.emit("error", new Error("Cannot find latest-mac.yml"));
    expect(updater.current()).toMatchObject({ state: "unavailable" });
  });
});

describe("what the sidebar is told", () => {
  const base: UpdaterStatus = { state: "idle", current: "0.2.0" };

  it("offers an in-place install when the feed has one", () => {
    expect(
      mergeUpdateStatus({ ...base, state: "available", latest: "0.3.0" }, undefined),
    ).toMatchObject({ state: "update-available", latest: "0.3.0", canInstall: true });
  });

  it("falls back to the download when there is no feed to read", () => {
    // Every release before 0.3.0 shipped without update metadata, so this is
    // the path a 0.2.0 install actually takes.
    const fallback = {
      state: "update-available" as const,
      current: "0.2.0",
      latest: "v0.3.0",
      url: "https://example.com/releases",
      download: { name: "Capsule-0.3.0-arm64.dmg", url: "https://example.com/dmg" },
    };
    const merged = mergeUpdateStatus({ ...base, state: "unavailable" }, fallback);
    expect(merged.state).toBe("update-available");
    // Manual recovery remains secondary; the main control retries the check.
    expect(merged.canInstall).toBeUndefined();
    expect(merged.download?.name).toBe("Capsule-0.3.0-arm64.dmg");
    // A build that cannot install says so with a flag, so the window need not match its wording.
    expect(merged.development).toBe(true);
  });

  it("keeps manual recovery metadata without disguising a failed check", () => {
    expect(mergeUpdateStatus({ ...base, state: "unavailable", retry: "check", detail: "Feed unavailable" }, {
      state: "update-available", current: "0.2.0", latest: "0.3.0", url: "https://example.test/release",
    })).toMatchObject({ state: "unreachable", retry: "check", latest: "0.3.0", detail: "Feed unavailable" });
  });

  it("retains a failed release check alongside development installation limits", () => {
    expect(mergeUpdateStatus({ ...base, state: "unavailable", detail: "Development build" }, {
      state: "unreachable", current: base.current, detail: "Network unavailable",
    })).toMatchObject({ state: "unreachable", detail: "Network unavailable Development build" });
  });

  it("reports progress while it downloads", () => {
    expect(
      mergeUpdateStatus({ ...base, state: "downloading", percent: 12, latest: "0.3.0" }, undefined),
    ).toMatchObject({ state: "downloading", percent: 12 });
  });

  it("says up to date when the feed says so", () => {
    expect(mergeUpdateStatus(base, undefined)).toMatchObject({ state: "up-to-date" });
  });
});

describe("an install that did not apply", () => {
  it("records the version being installed just before quitting", async () => {
    const api = fakeUpdater();
    const recorded: string[] = [];
    vi.mocked(api.quitAndInstall).mockImplementation(() => expect(recorded).toEqual(["0.3.0"]));
    const updater = new Updater({ updater: api, currentVersion: "0.2.0", canInstall: true, onStatus: () => undefined, recordInstall: (target) => recorded.push(target) });
    api.emit("update-available", { version: "0.3.0" });
    api.emit("update-downloaded", { version: "0.3.0" });
    expect(await updater.install()).toBe(true);
    expect(api.quitAndInstall).toHaveBeenCalledOnce();
  });

  it("records nothing when preparation stops the restart", async () => {
    const api = fakeUpdater();
    const recordInstall = vi.fn();
    const updater = new Updater({ updater: api, currentVersion: "0.2.0", canInstall: true, onStatus: () => undefined, recordInstall,
      prepareInstall: async () => { throw new Error("Close terminal sessions before restarting to install."); } });
    api.emit("update-downloaded", { version: "0.3.0" });
    expect(await updater.install()).toBe(false);
    expect(recordInstall).not.toHaveBeenCalled();
  });

  it("tells a launch still on the old version that the update did not apply", () => {
    expect(notAppliedVersion({ from: "0.2.0", target: "0.3.0" }, "0.2.0")).toBe("0.3.0");
    expect(notAppliedVersion({ from: "0.2.0", target: "0.3.0" }, "0.3.0")).toBeUndefined();
    // Installed by hand in between: the record is about another version, not a failure.
    expect(notAppliedVersion({ from: "0.2.0", target: "0.3.0" }, "0.4.0")).toBeUndefined();
    expect(notAppliedVersion({ from: "v0.2.0", target: "0.3.0" }, "0.2.0")).toBe("0.3.0");
    expect(notAppliedVersion("garbage", "0.2.0")).toBeUndefined();
    expect(notAppliedVersion({ from: 2, target: "0.3.0" }, "0.2.0")).toBeUndefined();
  });

  it("carries the failed version to the window until another install starts", async () => {
    const api = fakeUpdater();
    const updater = new Updater({ updater: api, currentVersion: "0.2.0", canInstall: true, notApplied: "0.3.0", onStatus: () => undefined });
    expect(mergeUpdateStatus(updater.current())).toMatchObject({ state: "unknown", notApplied: "0.3.0" });
    api.emit("update-available", { version: "0.3.0" });
    expect(mergeUpdateStatus(updater.current())).toMatchObject({ state: "update-available", notApplied: "0.3.0" });
    api.emit("update-downloaded", { version: "0.3.0" });
    await updater.install();
    expect(mergeUpdateStatus(updater.current()).notApplied).toBeUndefined();
  });

  it("links the notes for the version on offer", () => {
    const releaseUrl = (version: string) => `https://example.test/releases/v${version}`;
    expect(mergeUpdateStatus({ state: "ready", current: "0.2.0", latest: "0.3.0" }, undefined, releaseUrl).url).toBe("https://example.test/releases/v0.3.0");
    expect(mergeUpdateStatus({ state: "available", current: "0.2.0", latest: "0.3.0" }, { state: "update-available", current: "0.2.0", url: "https://example.test/page" }, releaseUrl).url)
      .toBe("https://example.test/page");
  });

  it("does not offer an older release's page or download for a newer update", () => {
    const releaseUrl = (version: string) => `https://example.test/releases/v${version}`;
    const cached = { state: "update-available" as const, current: "0.2.0", latest: "v0.3.0", url: "https://example.test/old",
      download: { name: "old.dmg", url: "https://example.test/old.dmg" } as never };
    const newer = mergeUpdateStatus({ state: "available", current: "0.2.0", latest: "0.4.0" }, cached, releaseUrl);
    expect(newer).toMatchObject({ latest: "0.4.0", url: "https://example.test/releases/v0.4.0" });
    expect(newer.download).toBeUndefined();
    expect(mergeUpdateStatus({ state: "available", current: "0.2.0", latest: "0.3.0" }, cached, releaseUrl))
      .toMatchObject({ url: "https://example.test/old", download: { name: "old.dmg" } });
  });
});

describe("a check that arrives while an update is already in hand", () => {
  it("does not let a superseded preparation install or unlock a newer retry", async () => {
    const api = fakeUpdater();
    const releases = [vi.fn(), vi.fn()];
    const finishes: Array<() => void> = [];
    let reservations = 0;
    const updater = new Updater({ updater: api, currentVersion: "0.6.0", canInstall: true, onStatus() {},
      reserveInstall: () => releases[reservations++]!,
      prepareInstall: () => new Promise<void>((resolve) => { finishes.push(resolve); }),
    });
    api.emit("update-downloaded", { version: "0.7.0" });
    const first = updater.install();
    api.emit("error", new Error("Preparation failed"));
    expect(releases[0]).toHaveBeenCalledOnce();
    const second = updater.install();
    finishes[0]!();
    expect(await first).toBe(false);
    expect(api.quitAndInstall).not.toHaveBeenCalled();
    expect(releases[1]).not.toHaveBeenCalled();
    finishes[1]!();
    expect(await second).toBe(true);
    expect(api.quitAndInstall).toHaveBeenCalledOnce();
    expect(releases[1]).not.toHaveBeenCalled();
  });

  it("retains a downloaded update on late errors and aborts a failed restart preparation", async () => {
    const api = fakeUpdater();
    let finish!: () => void;
    const updater = new Updater({ updater: api, currentVersion: "0.6.0", canInstall: true, onStatus: () => {},
      prepareInstall: () => new Promise<void>((resolve) => { finish = resolve; }) });
    api.emit("update-downloaded", { version: "0.7.0" });
    api.emit("error", new Error("Late transport error"));
    expect(updater.current()).toMatchObject({ state: "ready", latest: "0.7.0", retry: "install" });
    const installing = updater.install();
    api.emit("error", new Error("Native updater unavailable"));
    finish();
    expect(await installing).toBe(false);
    expect(api.quitAndInstall).not.toHaveBeenCalled();
    expect(updater.current()).toMatchObject({ state: "ready", retry: "install", detail: "Native updater unavailable" });
  });

  it("does not interrupt a download in progress", async () => {
    /*
     * Every progress event told the renderer the status had changed, and the
     * renderer answered by running a full check — so a single download issued
     * a check per event, and each one reset the state to "checking". The
     * percentage was lost, the sidebar fell back to "Update available", and
     * the next click started the same download over again.
     */
    const api = fakeUpdater();
    const updater = new Updater({
      updater: api,
      currentVersion: "0.2.0",
      canInstall: true,
      onStatus: () => {},
    });
    api.emit("update-available", { version: "0.3.0" });
    api.emit("download-progress", { percent: 42 });
    expect(updater.current().state).toBe("downloading");

    const status = await updater.check();
    expect(status.state).toBe("downloading");
    expect(status.percent).toBe(42);
    expect(api.checkForUpdates).not.toHaveBeenCalled();
  });

  it("does not throw away an update already downloaded and waiting", async () => {
    const api = fakeUpdater();
    const updater = new Updater({
      updater: api,
      currentVersion: "0.2.0",
      canInstall: true,
      onStatus: () => {},
    });
    api.emit("update-available", { version: "0.3.0" });
    api.emit("update-downloaded", { version: "0.3.0" });
    expect(updater.current().state).toBe("ready");

    // Asking again must not send someone who already has the file back to
    // "download it" — that is the second download the user should never need.
    const status = await updater.check();
    expect(status.state).toBe("ready");
    expect(mergeUpdateStatus(status, undefined).state).toBe("ready-to-install");
  });
});
