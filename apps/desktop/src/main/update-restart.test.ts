import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { UpdateRestart } from "./update-restart";

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

function restart(blocker?: string) {
  const state = { ready: true, blocker, programs: 0, mayEnd: true };
  const install = vi.fn(async () => true), ask = vi.fn(async () => state.mayEnd), changed = vi.fn();
  const update = new UpdateRestart({ ready: () => state.ready, blocker: () => state.blocker, programs: async () => state.programs, mayEndPrograms: ask, install, changed });
  return { state, install, ask, changed, update };
}

it("installs at the first press when nothing runs", async () => {
  const { install, ask, update } = restart();
  await update.request();
  expect([install.mock.calls.length, ask.mock.calls.length, update.waiting]).toEqual([1, 0, undefined]);
});

it("waits out a change being saved, so one press is enough", async () => {
  const { state, install, update } = restart("a change is saved");
  await update.request();
  expect([install.mock.calls.length, update.waiting]).toEqual([0, "a change is saved"]);
  state.blocker = undefined;
  await vi.advanceTimersByTimeAsync(4_000);
  expect(install).toHaveBeenCalledOnce();
});

it("says what it waits for as that changes, and a second press never takes the first back", async () => {
  const { state, install, changed, update } = restart("your agents finish");
  await update.request();
  await update.request();
  expect(update.waiting).toBe("your agents finish");
  state.blocker = "the running checks finish";
  changed.mockClear();
  await vi.advanceTimersByTimeAsync(2_000);
  expect([update.waiting, changed.mock.calls.length]).toEqual(["the running checks finish", 1]);
  // A queued follow-up starts between two looks: that is not quiet yet.
  state.blocker = undefined; await vi.advanceTimersByTimeAsync(2_000);
  state.blocker = "your agents finish"; await vi.advanceTimersByTimeAsync(2_000);
  expect(install).not.toHaveBeenCalled();
  state.blocker = undefined; await vi.advanceTimersByTimeAsync(4_000);
  expect(install).toHaveBeenCalledOnce();
});

it("restarts now or not at all when asked to while it waits", async () => {
  const now = restart("your agents finish");
  await now.update.request();
  await now.update.request("now");
  expect([now.install.mock.calls.length, now.update.anyway, now.update.waiting]).toEqual([1, true, undefined]);
  const off = restart("your agents finish");
  await off.update.request();
  await off.update.request(false);
  off.state.blocker = undefined;
  await vi.advanceTimersByTimeAsync(10_000);
  expect([off.install.mock.calls.length, off.update.waiting]).toEqual([0, undefined]);
});

it("asks about programs in a terminal once, at the press", async () => {
  const { state, install, ask, update } = restart("your agents finish");
  state.programs = 1;
  await update.request();
  state.blocker = undefined;
  await vi.advanceTimersByTimeAsync(4_000);
  expect([ask.mock.calls.length, install.mock.calls.length]).toEqual([1, 1]);
  const kept = restart(); kept.state.programs = 1; kept.state.mayEnd = false;
  await kept.update.request();
  expect(kept.install).not.toHaveBeenCalled();
});
