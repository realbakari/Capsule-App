import { expect, it } from "vitest";
import { quietMinutes, stepSummary, workingAgents } from "./live-status";

it("mentions silence only after a minute, and never without a time", () => {
  const at = "2026-05-01T10:00:00.000Z";
  const now = Date.parse(at);
  expect(quietMinutes(at, now + 59_000)).toBeUndefined();
  expect(quietMinutes(at, now + 150_000)).toBe(2);
  expect(quietMinutes(undefined, now)).toBeUndefined();
});
it("counts steps and says which failed", () => {
  expect(stepSummary([])).toBeUndefined();
  expect(stepSummary([{ status: "completed" }])).toBe("1 step");
  expect(stepSummary([{ status: "completed" }, { status: "failed" }])).toBe("2 steps, 1 failed");
});
it("keeps only subagents still at work", () => {
  const task = (id: string, status: "running" | "completed" | "unknown") => ({ id, title: id, status });
  expect(workingAgents([task("a", "running"), task("b", "completed"), task("c", "unknown")]).map((item) => item.id)).toEqual(["a"]);
});
