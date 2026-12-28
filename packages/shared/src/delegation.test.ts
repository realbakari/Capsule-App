import { describe, expect, it } from "vitest";
import { delegatedTasks, readDelegationDetails } from "./delegation.js";
import type { Run, RunEvent } from "./types.js";

const run = { id: "run", sessionId: "thread", status: "running" } as Run;
const event = (data: Record<string, unknown>, extra = {}): RunEvent => ({ id: "event", runId: run.id, type: "tool", timestamp: "2026-01-01", message: "", data, ...extra });
const start = { toolCallId: "task", title: "Agent", status: "in_progress", rawInput: { subagent_type: "reviewer", description: "Review changes" } };
describe("delegation telemetry", () => {
  it("requires structured identity, never guesses from prose or a tool title", () => {
    expect(delegatedTasks(run, [event({ title: "Spawn Agent", toolCallId: "shell", status: "completed" }), event({ toolCallId: "x", rawOutput: { usage: { total_tokens: 30 } } })])).toEqual([]);
  });
  it("folds partial updates in stable order and preserves explicitly reported zero", () => {
    const tasks = delegatedTasks(run, [event(start), event({ ...start, toolCallId: "second" }), event({ toolCallId: "task", status: "completed", rawOutput: { usage: { total_tokens: 0 } } })]);
    expect(tasks.map((task) => task.id)).toEqual(["task", "second"]);
    expect(tasks[0]).toMatchObject({ title: "Review changes", role: "reviewer", status: "completed", totalTokens: 0 });
    expect(tasks[1]?.totalTokens).toBeUndefined();
  });
  it("scopes both routes to the owning run and thread", () => {
    const details = readDelegationDetails(start);
    const direct = { toolCallId: "task", status: "in_progress", delegation: details };
    expect(delegatedTasks(run, [event(direct, { runId: "other" }), event(start, { sessionId: "other" })])).toEqual([]);
    expect(delegatedTasks(run, [event(direct)])[0]).toMatchObject({ status: "running", title: "Review changes" });
    expect(delegatedTasks(run, [event({ data: start })])[0]).toMatchObject({ status: "running" });
    expect(delegatedTasks(run, [event({ delegationTool: direct, status: "error" })])[0]).toMatchObject({ status: "running" });
  });
  it("names a command a subagent runs by what it does", () => {
    const step = `/bin/zsh -lc 'cd /tmp/work && export CACHE="/tmp/${"c".repeat(150)}" && pnpm test streams'`;
    const [task] = delegatedTasks(run, [event(start), event({ toolCallId: "task", status: "in_progress", delegation: { role: "reviewer", step } }), event({ toolCallId: "task", status: "in_progress", delegation: { role: "reviewer", step: "Reading the notes" } })]);
    expect(task).toMatchObject({ steps: ["pnpm test streams", "Reading the notes"], activity: "Reading the notes" });
  });
  it("does not turn parent completion into child completion or infer token totals", () => {
    expect(delegatedTasks({ ...run, status: "completed" }, [event(start)])[0]?.status).toBe("running");
    expect(readDelegationDetails({ rawInput: { subagent_type: "worker" }, rawOutput: { usage: { total_tokens: -1 } } })?.totalTokens).toBeUndefined();
    expect(readDelegationDetails({ rawInput: { subagent_type: "worker" }, rawOutput: { usage: { total_tokens: "100" } } })?.totalTokens).toBeUndefined();
  });
  it("bounds labels and task count, including malformed stored metadata", () => {
    expect(readDelegationDetails({ rawInput: { subagent_type: "x".repeat(10000) } })?.role?.length).toBeLessThanOrEqual(180);
    expect(delegatedTasks(run, Array.from({ length: 150 }, (_, i) => event({ ...start, toolCallId: String(i) })))).toHaveLength(100);
    expect(delegatedTasks(run, [event({ toolCallId: "bad", delegation: { role: {}, totalTokens: Infinity } })])).toEqual([]);
  });
  it("keeps when a task started and ended, and the first line of why it failed", () => {
    const at = (second: number) => ({ timestamp: `2026-01-01T00:00:${String(second).padStart(2, "0")}.000Z` });
    const [failed] = delegatedTasks(run, [
      event(start, at(1)), event({ toolCallId: "task", delegation: { step: "Read a.ts" } }, at(5)),
      event({ toolCallId: "task", status: "failed", details: { output: "\n  The model is overloaded.\nRequest 42" } }, at(9)),
      event({ toolCallId: "task", status: "failed", delegation: { totalTokens: 4 } }, at(12)),
    ]);
    expect(failed).toMatchObject({ status: "failed", startedAt: at(1).timestamp, endedAt: at(9).timestamp, error: "The model is overloaded.", totalTokens: 4 });
    const [again] = delegatedTasks(run, [event(start, at(1)), event({ toolCallId: "task", status: "failed", delegation: { error: "Out of memory" } }, at(3)), event({ toolCallId: "task", status: "in_progress" }, at(4))]);
    expect(again).toMatchObject({ status: "running", startedAt: at(1).timestamp });
    expect([again!.endedAt, again!.error]).toEqual([undefined, undefined]);
    // The Gateway keeps the call apart from its output.
    expect(delegatedTasks(run, [event({ delegationTool: start }, at(1)), event({ delegationTool: { toolCallId: "task", status: "failed" }, details: { output: "No access" } }, at(2))])[0]).toMatchObject({ error: "No access" });
  });
  it("takes a name that comes after the first report, and keeps a title once there is one", () => {
    const report = (delegation: Record<string, unknown>) => event({ toolCallId: "agent:1", status: "in_progress", delegation });
    expect(delegatedTasks(run, [report({ role: "Subagent" }), report({ role: "Euler" }), report({ role: "Euler", step: "ls" })])[0]).toMatchObject({ role: "Euler", title: "Euler" });
    expect(delegatedTasks(run, [report({ role: "Subagent", title: "Check the callers" }), report({ role: "Euler" })])[0]).toMatchObject({ role: "Euler", title: "Check the callers" });
  });
  it("does not take a background launch for the end of the task", () => {
    const at = (second: number) => ({ timestamp: `2026-01-01T00:00:0${second}.000Z` });
    const launched = [event({ ...start, rawInput: { ...start.rawInput, run_in_background: true } }, at(1)), event({ toolCallId: "task", status: "completed" }, at(2))];
    expect(delegatedTasks(run, launched)[0]).toMatchObject({ status: "completed", background: true });
    expect(delegatedTasks(run, launched)[0]!.endedAt).toBeUndefined();
    expect(delegatedTasks(run, [...launched, event({ toolCallId: "task", status: "completed", delegation: { finished: true } }, at(8))])[0]).toMatchObject({ finished: true, endedAt: at(8).timestamp });
  });
});
