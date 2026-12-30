import { expect, it } from "vitest";
import type { RunEvent } from "@capsule/shared";
import { DockProgress } from "./dock";

const plan = (runId: string, ...statuses: string[]) => ({
  id: "e", runId, type: "progress", createdAt: "2026-11-05T00:00:00Z",
  data: { streamKind: "plan", entries: statuses.map((status, index) => ({ content: `Step ${index}`, status })) },
}) as unknown as RunEvent;

it("shows how far the steps agents listed are, across turns, and nothing when none did", () => {
  const progress = new DockProgress();
  expect(progress.see({ id: "e", runId: "a", type: "tool", message: "Read a file", createdAt: "" } as unknown as RunEvent)).toBe(false);
  expect(progress.value).toBe(-1);
  expect(progress.see(plan("a", "completed", "in_progress"))).toBe(true);
  expect(progress.see(plan("a", "completed", "in_progress"))).toBe(false);
  expect(progress.value).toBe(0.5);
  progress.see(plan("b", "completed", "completed"));
  expect(progress.value).toBe(0.75);
  progress.ended("b");
  progress.ended("a");
  expect(progress.value).toBe(-1);
});
