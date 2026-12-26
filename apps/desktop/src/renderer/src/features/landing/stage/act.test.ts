import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createPlayer, type Phase } from "./act";

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
  vi.stubGlobal("window", globalThis);
  vi.stubGlobal("requestAnimationFrame", (next: () => void) => setTimeout(next, 16));
  vi.stubGlobal("document", { hidden: false, addEventListener: () => {}, removeEventListener: () => {} });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

function scene() {
  const root = { dataset: {}, getAnimations: () => [], querySelector: () => null, querySelectorAll: () => [] } as unknown as HTMLElement;
  let phase: Phase = "idle";
  let plays = 0;
  const player = createPlayer({ root, layout: "wide", touch: false, initial: {}, ending: {}, change: () => {},
    script: async (act) => { plays += 1; await act.wait(1000); }, onPhase: (next) => { phase = next; } });
  return { player, phase: () => phase, plays: () => plays };
}

it("plays again when a pause pressed just after Replay is taken back", async () => {
  const { player, phase, plays } = scene();
  player.start(); await vi.advanceTimersByTimeAsync(1500);
  expect(phase()).toBe("done");
  player.toggle(); player.toggle();
  expect(phase()).toBe("held");
  await vi.advanceTimersByTimeAsync(1000);
  expect(plays()).toBe(1);
  player.toggle();
  expect(phase()).toBe("playing");
  await vi.advanceTimersByTimeAsync(1500);
  expect([phase(), plays()]).toEqual(["done", 2]);
});

it("plays once when the pause after Replay is taken back before the scene has gone back to its start", async () => {
  const { player, phase, plays } = scene();
  player.start(); await vi.advanceTimersByTimeAsync(1500);
  player.toggle(); player.toggle(); await vi.advanceTimersByTimeAsync(100); player.toggle();
  await vi.advanceTimersByTimeAsync(1500);
  expect([phase(), plays()]).toEqual(["done", 2]);
});
