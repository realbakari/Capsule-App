import { afterEach, expect, it, vi } from "vitest";

vi.mock("electron", () => ({ app: {}, nativeImage: {} }));
vi.mock("@capsule/simulator", () => ({
  assertUdid: (value: unknown) => String(value),
  screenshot: vi.fn(async () => { throw new Error("Not booted"); }),
}));

import { simulatorFrame } from "./simulator";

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
