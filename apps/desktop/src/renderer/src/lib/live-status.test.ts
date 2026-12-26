import { expect, it } from "vitest";
import { backgroundLabel, delegationTime, quietMinutes, stepSummary, workingAgents } from "./live-status";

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
it("names the one task left running, and counts several", () => {
  expect(backgroundLabel([])).toBeUndefined();
  expect(backgroundLabel(["Watch the build"])).toBe("Running in the background: Watch the build");
  expect(backgroundLabel(["Watch the build", "Review the diff"])).toBe("2 tasks running in the background");
});
it("times a subagent to its end, or to now while it still works, and never guesses", () => {
  const startedAt = "2026-05-01T10:00:00.000Z"; const now = Date.parse(startedAt) + 90_000;
  const task = { id: "a", title: "a", status: "running", startedAt } as const;
  expect(delegationTime(task, true, now)).toBe("1m 30s");
  expect(delegationTime(task, false, now)).toBeUndefined();
  expect(delegationTime({ ...task, status: "failed", endedAt: "2026-05-01T10:00:12.000Z" }, false, now)).toBe("12s");
  expect(delegationTime({ ...task, status: "completed", background: true }, true, now)).toBe("1m 30s");
  expect(delegationTime({ ...task, startedAt: undefined }, true, now)).toBeUndefined();
  expect(delegationTime({ ...task, startedAt: "soon" }, true, now)).toBeUndefined();
});
