import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("electron", () => ({ app: { getPath: () => "/tmp" }, nativeImage: {} }));
const simctl = vi.hoisted(() => ({ boot: vi.fn(async () => true), shutdown: vi.fn(async () => undefined), revealed: vi.fn(async () => false) }));
vi.mock("@capsule/simulator", () => ({
  assertUdid: (value: unknown) => String(value),
  boot: simctl.boot, shutdown: simctl.shutdown, revealed: simctl.revealed,
  isRecording: () => false, stopAllRecordings: () => undefined,
  SimulatorBridge: class { stop = () => undefined; frame = async () => undefined; },
  screenshot: vi.fn(async () => { throw new Error("Not booted"); }),
}));

import { attachSimulator, shutIdleSimulators, simulatorAct, simulatorFrame, watchAgentsWorking } from "./simulator";

const unhandled = vi.fn();
afterEach(() => { process.off("unhandledRejection", unhandled); });

it("reports a failed frame once, to the caller only, and lets the next one try again", async () => {
  process.on("unhandledRejection", unhandled);
  const first = simulatorFrame("device");
  expect(simulatorFrame("device")).toBe(first);
  await expect(first).rejects.toThrow("Not booted");
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(unhandled).not.toHaveBeenCalled();
  const second = simulatorFrame("device");
  expect(second).not.toBe(first);
  await expect(second).rejects.toThrow("Not booted");
});

describe("a simulator nobody is using", () => {
  const minutes = (count: number) => Date.now() + count * 60_000;
  const start = (udid: string) => simulatorAct(udid, { type: "boot" });
  beforeEach(async () => {
    await shutIdleSimulators(minutes(600));
    vi.clearAllMocks();
    watchAgentsWorking(() => false);
  });

  it("is shut down ten minutes after it is let go, and an hour after an attached one was last used", async () => {
    await start("loose"); await start("held");
    attachSimulator("thread", "held");
    await shutIdleSimulators(minutes(9));
    expect(simctl.shutdown).not.toHaveBeenCalled();
    await shutIdleSimulators(minutes(11));
    expect(simctl.shutdown.mock.calls).toEqual([["loose"]]);
    await shutIdleSimulators(minutes(61));
    expect(simctl.shutdown.mock.calls).toEqual([["loose"], ["held"]]);
    attachSimulator("thread", undefined);
  });

  it("is left alone when somebody else started it, an agent is working or Apple's own window is open", async () => {
    simctl.boot.mockResolvedValueOnce(false);
    await start("theirs");
    await shutIdleSimulators(minutes(600));
    expect(simctl.shutdown).not.toHaveBeenCalled();
    await start("mine");
    watchAgentsWorking(() => true);
    await shutIdleSimulators(minutes(600));
    watchAgentsWorking(() => false);
    simctl.revealed.mockResolvedValueOnce(true);
    await shutIdleSimulators(minutes(600));
    expect(simctl.shutdown).not.toHaveBeenCalled();
    await shutIdleSimulators(minutes(600));
    expect(simctl.shutdown.mock.calls).toEqual([["mine"]]);
  });
});
