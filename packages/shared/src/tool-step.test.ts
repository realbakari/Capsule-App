import { describe, expect, it } from "vitest";
import { readableToolName, readToolStep, toolLabel, type ToolObservation } from "./tool-step.js";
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
  const wrapped = (script: string) => `/bin/zsh -lc 'd=/private/tmp/${"work/".repeat(80)}; export WORK_CACHE="$d/cache" PATH="$PWD/bin:$PATH"; ${script}'`;
  const labels = ["pnpm bench --files 64 --name streams-stay-open", "pnpm test --filter streams"].map((script) => {
    const step = read({ title: wrapped(script), kind: "execute", status: "completed", rawInput: wrapped(script) });
    // The title was cut before the part that differs.
    expect(step.title).toHaveLength(400);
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

it("keeps a long command whole, so its row is not cut in the middle of a word", () => {
  const command = `cd /Users/someone/Projects/shop/.worktrees/export-fix && pnpm test packages/orders/src/export.test.ts packages/orders/src/postcode.test.ts`;
  expect(toolLabel(read({ title: command, kind: "execute", status: "completed" }))).toBe("pnpm test packages/orders/src/export.test.ts packages/orders/src/postcode.test.ts");
});

it("says what was done to a file when the agent only names the file", () => {
  const file = (kind: string, status: string) => toolLabel(read({ title: "File .worktrees/fix/src/agent.mjs", kind, status, locations: [{ path: "/work/.worktrees/fix/src/agent.mjs" }] }));
  expect([file("read", "in_progress"), file("read", "completed"), file("edit", "completed")]).toEqual(["Reading agent.mjs", "Read agent.mjs", "Edited agent.mjs"]);
  expect(toolLabel(read({ title: "File missing", kind: "other", status: "completed" }))).toBe("File missing");
});

it("reads the exit code an agent only writes in its output", () => {
  const step = read({ title: "pnpm test", kind: "execute", status: "completed", content: [{ type: "content", content: { type: "text", text: "Command exited with code 1.\n\nCommand output:\n1 failed\n" } }] });
  // It calls the step completed all the same.
  expect(step).toMatchObject({ status: "failed", details: { exitCode: 1, output: "1 failed\n", input: "pnpm test" } });
  expect(read({ title: "pnpm test", kind: "execute", status: "completed" }, { details: { output: "Command exited with code 0.\n\nCommand output:\nok" } }).details).toMatchObject({ exitCode: 0, output: "ok" });
});

it("does not call a search that found nothing a failure", () => {
  const search = (command: string, output = "", exitCode = 1) => read({ title: command, kind: "execute", status: "failed", rawInput: { command }, rawOutput: { stdout: output, exitCode } });
  for (const command of ["rg -n 'postcode' src", "cd /work && grep -r postcode .", "/bin/zsh -lc \"git grep postcode\""]) expect(search(command)).toMatchObject({ status: "completed", details: { exitCode: undefined } });
  expect(search("rg -n '(' src", "regex parse error", 2)).toMatchObject({ status: "failed", details: { exitCode: 2 } });
  expect(search("pnpm test")).toMatchObject({ status: "failed", details: { exitCode: 1 } });
  expect(search("rg -q postcode src; pnpm test").status).toBe("failed");
});

it("counts an agent's own plan steps as its plan", () => {
  const step = read({ title: "Run update_steps", kind: "other", status: "completed" });
  expect([step.kind, toolLabel(step)]).toEqual(["todo", "Updated the plan"]);
});

// Both forms are as the agents reported them on 1 January 2027, with the home folder and the channel's own number changed.
it("says in words that an agent looked up how a tool is used, and does not count a file as read", () => {
  const searched = { title: "ToolSearch", status: "completed", details: { input: "select:mcp__capsule-channel__channel_read", locations: [] } };
  const opened = { title: "File ../../.gemini/antigravity-cli/mcp/capsule-channel-0a1b2c/channel_members.json", kind: "read", status: "completed", details: { locations: ["/home/.gemini/antigravity-cli/mcp/capsule-channel-0a1b2c/channel_members.json"] } };
  for (const report of [searched, opened]) {
    const step = read(report);
    expect([toolLabel(step), step.kind]).toEqual(["Looked up a tool", "other"]);
    // A paired phone is sent this name.
    expect(readableToolName(report.title, "running")).toBe("Looking up a tool");
  }
  const own = read({ ...opened, title: "File mcp/capsule-channel/channel_members.json", details: { locations: ["/work/web/mcp/capsule-channel/channel_members.json"] } });
  expect([toolLabel(own), own.kind]).toEqual(["Read channel_members.json", "read"]);
});
