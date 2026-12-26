import { EventEmitter } from "node:events";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FirstShow } from "./first-show";
import { GatewayWake } from "./gateway-wake";
import { agentsAtWork, AWAKE_GRACE_MS, AwakeHold } from "./keep-awake";
import { openLocation } from "./open-path";
import { busyTerminals, confirmQuit, liveTurns, terminalsPrompt } from "./quit-prompt";
import { RendererRecovery } from "./renderer-recovery";
import { flashUntilFocused } from "./window-attention";

describe("quitting", () => {
  const host = (choice: number, open: boolean, platform: NodeJS.Platform = "darwin") => ({
    platform, window: () => open ? "window" : undefined, reveal: vi.fn(), focusApp: vi.fn(), ask: vi.fn(() => choice),
  });

  it("asks about running turns with the window closed", () => {
    const closed = host(1, false);
    expect(confirmQuit(2, closed)).toBe(false);
    expect(closed.ask).toHaveBeenCalledWith(expect.objectContaining({ message: "2 turns are still running." }), undefined);
    expect(closed.focusApp).toHaveBeenCalledOnce();
    expect(confirmQuit(1, host(0, false))).toBe(true);
  });

  it("asks over the open window, and never when idle", () => {
    const open = host(1, true);
    expect(confirmQuit(1, open)).toBe(false);
    expect(open.ask).toHaveBeenCalledWith(expect.objectContaining({ message: "A turn is still running." }), "window");
    expect(open.reveal).toHaveBeenCalledOnce();
    const idle = host(1, false);
    expect(confirmQuit(0, idle)).toBe(true);
    expect(idle.ask).not.toHaveBeenCalled();
  });

  it("reopens the window for Keep working where closing it was the quit", () => {
    const windows = host(1, false, "win32");
    confirmQuit(1, windows);
    expect(windows.reveal).toHaveBeenCalledOnce();
    const mac = host(1, false);
    confirmQuit(1, mac);
    expect(mac.reveal).not.toHaveBeenCalled();
    const leaving = host(0, false, "win32");
    confirmQuit(1, leaving);
    expect(leaving.reveal).not.toHaveBeenCalled();
  });

  it("asks about programs in terminals before quitting, reloading or closing", async () => {
    const shell = (idle: boolean | Error) => ({ idle: async () => { if (idle instanceof Error) throw idle; return idle; } });
    const shells = [shell(true), shell(false), shell(new Error("gone")), shell(false)];
    expect(await busyTerminals(shells, "darwin")).toBe(2);
    expect(await busyTerminals(shells, "win32")).toBe(0);
    const open = host(1, true);
    expect(confirmQuit(0, open, 1)).toBe(false);
    expect(open.ask).toHaveBeenCalledWith(expect.objectContaining({ message: "A program is still running in a terminal." }), "window");
    expect(terminalsPrompt(0, "reload")).toBeUndefined();
    expect(terminalsPrompt(2, "close")).toMatchObject({ message: "Programs are still running in 2 terminals.", cancelId: 1, defaultId: 1 });
  });

  it("asks about agents still working between turns", () => {
    const one = host(1, true);
    expect(confirmQuit(0, one, 0, 1)).toBe(false);
    expect(one.ask).toHaveBeenCalledWith(expect.objectContaining({ message: "An agent is still working in the background.", detail: "Quitting stops it." }), "window");
    const more = host(1, true);
    confirmQuit(0, more, 1, 2);
    expect(more.ask).toHaveBeenCalledWith(expect.objectContaining({ message: "2 agents are still working in the background.", detail: "A program is still running in a terminal. Quitting stops them." }), "window");
    const turn = host(1, true);
    confirmQuit(1, turn, 0, 1);
    expect(turn.ask).toHaveBeenCalledWith(expect.objectContaining({ message: "A turn is still running.", detail: expect.stringContaining("An agent is still working in the background. Quitting stops agents") }), "window");
  });

  it("counts turns that would be lost", () => {
    expect(liveTurns(["running", "queued", "waiting", "approval_required", "completed", "failed"].map((status) => ({ status })))).toBe(4);
  });
});

it("keeps the computer awake for a turn or a starting agent, not a connected idle one", () => {
  const done = [{ status: "completed" }];
  for (const harnessState of ["waiting", "running", "closed", undefined]) expect(agentsAtWork(done, [{ harnessState }])).toBe(false);
  expect(agentsAtWork(done, [{ harnessState: "spawning" }])).toBe(true);
  for (const status of ["running", "waiting", "approval_required"]) expect(agentsAtWork([{ status }], [])).toBe(true);
  // What an agent left running after its reply is work too.
  expect(agentsAtWork(done, [{ harnessState: "waiting" }], true)).toBe(true);
});

describe("holding sleep off", () => {
  function hold() {
    const calls: string[] = [];
    let next = 0;
    return { calls, awake: new AwakeHold({ start: () => { calls.push(`start ${++next}`); return next; }, stop: (id) => { calls.push(`stop ${id}`); } }) };
  }
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it("holds through a short gap between turns, and lets go a minute after the last", () => {
    const { calls, awake } = hold();
    awake.update(true, true);
    awake.update(true, false);
    vi.advanceTimersByTime(AWAKE_GRACE_MS - 1);
    awake.update(true, true);
    vi.advanceTimersByTime(AWAKE_GRACE_MS * 2);
    expect(calls).toEqual(["start 1"]);
    awake.update(true, false);
    vi.advanceTimersByTime(AWAKE_GRACE_MS / 2);
    awake.update(true, false);
    vi.advanceTimersByTime(AWAKE_GRACE_MS / 2);
    expect(calls).toEqual(["start 1", "stop 1"]);
  });

  it("lets go at once when turned off or quitting, and never starts for nothing", () => {
    const { calls, awake } = hold();
    awake.update(true, false);
    awake.update(false, true);
    awake.release();
    expect(calls).toEqual([]);
    awake.update(true, true);
    awake.update(false, true);
    vi.advanceTimersByTime(AWAKE_GRACE_MS);
    expect(calls).toEqual(["start 1", "stop 1"]);
  });
});

describe("waking the computer", () => {
  const gateway = (state: string) => ({ state, kind: "openclaw" });

  it("reconnects a Gateway that was connected at sleep, until it succeeds", () => {
    const wake = new GatewayWake();
    wake.observe(gateway("connected"));
    wake.suspend();
    wake.observe(gateway("disconnected"));
    expect(wake.shouldReconnect).toBe(true);
    // A brief wake with no network, then sleep again.
    wake.suspend();
    expect(wake.shouldReconnect).toBe(true);
    wake.observe(gateway("connected"));
    expect(wake.shouldReconnect).toBe(false);
  });

  it("leaves alone a Gateway never used, disconnected by the person, or already lost", () => {
    const wake = new GatewayWake();
    wake.observe(gateway("disconnected"));
    wake.observe({ state: "connected", kind: "mock" });
    wake.suspend();
    expect(wake.shouldReconnect).toBe(false);
    wake.observe(gateway("connected"));
    wake.disconnected();
    wake.suspend();
    expect(wake.shouldReconnect).toBe(false);
    wake.observe(gateway("connected"));
    wake.suspend();
    wake.disconnected();
    expect(wake.shouldReconnect).toBe(false);
  });
});

it("reports a file or folder that could not be opened", async () => {
  const opener = { openExternal: vi.fn(async () => {}), openPath: vi.fn(async (path: string) => path === "/gone" ? "The file doesn't exist." : "") };
  await expect(openLocation("/gone", opener)).rejects.toThrow("The file doesn't exist.");
  await expect(openLocation("/here", opener)).resolves.toBeUndefined();
  await openLocation("https://example.test", opener);
  await openLocation("", opener);
  expect(opener.openExternal).toHaveBeenCalledExactlyOnceWith("https://example.test");
  expect(opener.openPath).toHaveBeenCalledTimes(2);
});

it("reloads a crashed workspace once, then asks instead of looping", () => {
  let now = 0;
  const recovery = new RendererRecovery(() => now);
  expect(recovery.gone("clean-exit")).toBe("none");
  expect(recovery.gone("crashed")).toBe("reload");
  now = 59_999;
  expect(recovery.gone("oom")).toBe("ask");
  now = 60_000;
  expect(recovery.gone("crashed")).toBe("reload");
});

it("maximizes a window saved maximized only as it is first shown, and focuses it", () => {
  const calls: string[] = [];
  const window = { isDestroyed: () => false, maximize: () => calls.push("maximize"), show: () => calls.push("show") };
  const firstShow = new FirstShow<typeof window>();
  firstShow.maximizeWhenShown(window);
  expect(calls).toEqual([]);
  expect(firstShow.isPending(window)).toBe(true);
  firstShow.show(window);
  firstShow.show(window);
  expect(calls).toEqual(["maximize", "show", "show"]);
  expect(firstShow.isPending(window)).toBe(false);
});

it("keeps one focus listener however many notices flash the taskbar", () => {
  const window = Object.assign(new EventEmitter(), { isDestroyed: () => false, flashFrame: vi.fn() });
  for (let i = 0; i < 20; i += 1) flashUntilFocused(window);
  expect(window.listenerCount("focus")).toBe(1);
  window.emit("focus");
  expect(window.flashFrame).toHaveBeenLastCalledWith(false);
  flashUntilFocused(window);
  expect(window.listenerCount("focus")).toBe(1);
});
