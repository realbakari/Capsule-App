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
