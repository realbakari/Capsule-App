import type { Run } from "@capsule/shared";
import { afterEach, expect, it, vi } from "vitest";
import { RunNotifications } from "./run-notifications";

const run = (id: string, status: string) => ({ id, status, sessionId: "s" }) as Run;
function watch() {
  const told: string[] = [];
  const agent = { subagents: 0 };
  return { told, agent, notifications: new RunNotifications(() => agent.subagents, (ended) => told.push(ended.id)) };
}
afterEach(() => { vi.useRealTimers(); });

it("alerts once per settled run, including when metadata arrives later", () => {
  const { told, notifications } = watch();
  for (const [id, status] of [["one", "running"], ["one", "completed"], ["one", "completed"], ["two", "failed"], ["three", "cancelled"], ["four", "blocked"]]) notifications.see(run(id!, status!));
  expect(told).toEqual(["one", "two", "three", "four"]);
});

it("says finished once the answer after the subagents is there, or when none comes", () => {
  vi.useFakeTimers();
  const { told, agent, notifications } = watch();
  agent.subagents = 1;
  notifications.see(run("first", "completed"));
  expect(told).toEqual([]);
  agent.subagents = 0;
  notifications.workChanged("s");
  notifications.see(run("report", "running"));
  vi.advanceTimersByTime(60_000);
  notifications.see(run("report", "completed"));
  expect(told).toEqual(["report"]);

  agent.subagents = 1;
  notifications.see(run("quiet", "completed"));
  agent.subagents = 0;
  notifications.workChanged("s");
  vi.advanceTimersByTime(60_000);
  expect(told).toEqual(["report", "quiet"]);

  agent.subagents = 1;
  notifications.see(run("broken", "failed"));
  expect(told).toEqual(["report", "quiet", "broken"]);
});

it("says nothing about a finish it still held when Capsule closes", () => {
  vi.useFakeTimers();
  const { told, agent, notifications } = watch();
  agent.subagents = 1;
  notifications.see(run("held", "completed"));
  agent.subagents = 0;
  notifications.workChanged("s");
  notifications.stop();
  vi.advanceTimersByTime(60_000);
  expect(told).toEqual([]);
});
