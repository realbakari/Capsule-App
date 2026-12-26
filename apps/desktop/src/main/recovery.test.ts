import { EventEmitter } from "node:events";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { coalesce } from "./coalesce";
import { ignoreLostOutput } from "./stdio-errors";
import { UnresponsiveWatch } from "./unresponsive";
import { staysInTray } from "./window-close";

it("ignores output lost with a closed terminal, and nothing else", () => {
  const stream = new EventEmitter();
  ignoreLostOutput([stream as never]);
  for (const code of ["EPIPE", "EIO", "ENOSPC", "EDQUOT"]) expect(() => stream.emit("error", Object.assign(new Error(code), { code }))).not.toThrow();
  expect(() => stream.emit("error", Object.assign(new Error("denied"), { code: "EACCES" }))).toThrow("denied");
});

describe("with a clock", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it("runs one refresh for a burst of events", () => {
    const task = vi.fn();
    const refresh = coalesce(task, 250);
    for (let i = 0; i < 40; i++) { refresh(); vi.advanceTimersByTime(5); }
    vi.advanceTimersByTime(250);
    expect(task).toHaveBeenCalledTimes(1);
    refresh(); refresh.cancel(); vi.advanceTimersByTime(500);
    expect(task).toHaveBeenCalledTimes(1);
  });

  it("asks about a window that stays frozen, and reloads only when told to", async () => {
    let answer: (reload: boolean) => void = () => undefined;
    const ask = vi.fn(() => new Promise<boolean>((resolve) => { answer = resolve; }));
    const reload = vi.fn();
    const watch = new UnresponsiveWatch(ask, reload, 1_000);
    watch.stopped(); vi.advanceTimersByTime(900); watch.settled(); vi.advanceTimersByTime(5_000);
    expect(ask).not.toHaveBeenCalled();
    watch.stopped(); watch.stopped(); await vi.advanceTimersByTimeAsync(1_000);
    expect(ask).toHaveBeenCalledTimes(1);
    answer(false); await vi.advanceTimersByTimeAsync(1_000);
    expect(reload).not.toHaveBeenCalled();
    expect(ask).toHaveBeenCalledTimes(2);
    answer(true); await vi.advanceTimersByTimeAsync(0);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("takes the question back when the window answers again", async () => {
    let signal: AbortSignal | undefined;
    const reload = vi.fn();
    const watch = new UnresponsiveWatch((given) => { signal = given; return new Promise((resolve) => given.addEventListener("abort", () => resolve(true))); }, reload, 1_000);
    watch.stopped(); await vi.advanceTimersByTimeAsync(1_000);
    watch.settled(); await vi.advanceTimersByTimeAsync(0);
    expect(signal?.aborted).toBe(true);
    expect(reload).not.toHaveBeenCalled();
  });
});

it("keeps a closed Windows window in the tray only while something would be cut off", () => {
  const idle = { platform: "win32" as NodeJS.Platform, tray: true, leaving: false, working: false, reachable: false, scheduled: false };
  expect(staysInTray(idle)).toBe(false);
  for (const reason of ["working", "reachable", "scheduled"] as const) expect(staysInTray({ ...idle, [reason]: true })).toBe(true);
  expect(staysInTray({ ...idle, working: true, leaving: true })).toBe(false);
  expect(staysInTray({ ...idle, working: true, tray: false })).toBe(false);
  expect(staysInTray({ ...idle, working: true, platform: "darwin" })).toBe(false);
});
