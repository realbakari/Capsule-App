import { describe, expect, it } from "vitest";
import { readToolStep, toolLabel, type ToolObservation } from "./tool-step.js";
import { summarizeToolRun } from "./tool-run-summary.js";

const event = { id: "call", type: "tool", timestamp: "2026-01-01T00:00:00.000Z" };
const read = (...reports: Array<Record<string, unknown>>) => reports.reduce<ToolObservation | undefined>((step, data) => readToolStep(data, event, step), undefined)!;

describe("a step that hands work to a subagent", () => {
  const start = { title: "Task", status: "in_progress", delegation: { role: "reviewer", title: "Review the parser" } };

  it("is named by the task, not the tool, and keeps the name through later reports", () => {
    const step = read(start, { status: "in_progress", delegation: { step: "Read parser.ts" } });
    expect(step).toMatchObject({ kind: "delegate", status: "running", delegation: { title: "Review the parser", step: "Read parser.ts" } });
    expect(toolLabel(step)).toBe("Review the parser");
    expect(toolLabel(read(start, { status: "failed", delegation: { error: "Out of tokens\nmore" } }))).toBe("Review the parser: Out of tokens");
  });

  it("is still running when its call ended but the subagent was sent to the background", () => {
    const launched = [start, { delegation: { background: true } }, { status: "completed" }];
    expect(read(...launched).status).toBe("running");
    expect(read(...launched, { status: "completed", delegation: { finished: true } }).status).toBe("completed");
    expect(read(start, { status: "completed" }).status).toBe("completed");
  });

  it("is never guessed from a report that names no subagent", () => {
    expect(read({ title: "Spawn agent", status: "completed", delegation: { step: "Reading" } })).not.toHaveProperty("delegation");
  });

  it("is counted as work handed over", () => {
    const step = read(start, { status: "completed" });
    expect(summarizeToolRun([step])).toBe("Handed a task to a subagent");
    expect(summarizeToolRun([step, step])).toBe("Handed 2 tasks to subagents");
  });
});

it("says what the agent did to its plan, and which skill it used", () => {
  const step = (title: string, rawInput: Record<string, unknown>) => read({ title, status: "completed", rawInput });
  expect(toolLabel(step("TaskCreate", { subject: "Fix the parser" }))).toBe("Added to the plan: Fix the parser");
  expect(step("TaskUpdate", { taskId: "1" }).kind).toBe("todo");
  expect(toolLabel(step("Skill", { skill: "verify" }))).toBe("Used skill verify");
});

it("names a command by what it does, not by the shell and setup every command starts with", () => {
  const wrapped = (script: string) => `/bin/zsh -lc 'd=/private/tmp/work.Tq0arPRA; export WORK_CACHE="$d/cache" PATH="$PWD/bin:$PATH"; ${script}'`;
  const labels = ["pnpm bench --files 64 --name streams-stay-open", "pnpm test --filter streams"].map((script) => {
    const step = read({ title: wrapped(script), kind: "execute", status: "completed", rawInput: wrapped(script) });
    // The title was cut before the part that differs.
    expect(step.title).toHaveLength(120);
    return toolLabel(step);
  });
  expect(labels).toEqual(["pnpm bench --files 64 --name streams-stay-open", "pnpm test --filter streams"]);
  expect(toolLabel(read({ title: "Bash", kind: "execute", rawInput: { command: "cd /tmp/a && pnpm test" } }))).toBe("pnpm test");
  // Cut at its first line, over a command kept without its shell.
  expect(toolLabel(read({ title: "/bin/zsh -lc 'set -e", kind: "execute", rawInput: { command: "set -e\ncd /tmp/a\npnpm test" } }))).toBe("pnpm test");
  expect(toolLabel(read({ title: "Run the tests", kind: "execute", rawInput: { command: "pnpm test" } }))).toBe("Run the tests");
});

it("says what was done to an automation, and never a program's name for a step", () => {
  expect(toolLabel({ title: "automations.create", status: "running" })).toBe("Setting up an automation");
  expect(toolLabel({ title: "automations.update", status: "completed" })).toBe("Changed an automation");
  expect(toolLabel({ title: "subAgentActivity", status: "completed" })).toBe("Subagent");
  expect(toolLabel({ title: "constructor", status: "completed" })).toBe("constructor");
});

it("takes an agent's word for what a step did over its name", () => {
  expect(read({ title: "Grep", kind: "search", status: "in_progress" }, { title: "Grep", kind: "search", status: "completed" })).toMatchObject({ kind: "search", command: false });
  expect(read({ title: "grep -r total src" })).toMatchObject({ kind: "execute", command: true });
});
