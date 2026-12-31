import { describe, expect, it } from "vitest";
import { summarizeToolRun, toolKindFrom, type ChatMessage, type Run, type RunEvent } from "@capsule/shared";
import { turnFacts } from "./next-step.js";
import { turnTranscript, toolKindOrder, toolObservationState, toolLabel, waitingNotice } from "./turn-timeline.js";

const run = { id: "run", status: "running" } as Run;
const time = (second: number) => new Date(1_000_000 + second * 1000).toISOString();
const message = (id: string, second: number): ChatMessage => ({ id, sessionId: "s", role: second ? "assistant" : "user", content: id, createdAt: time(second) });
const event = (id: string, second: number, status = "in_progress"): RunEvent => ({
  id: `${id}:${second}`, runId: run.id, type: "tool", message: "Execute git status", timestamp: time(second),
  data: { toolCallId: id, status, kind: "execute" },
});

describe("turn transcript", () => {
  it("merges direct and nested gateway details without duplicating a tool or losing input", () => {
    const started = { ...event("a", 1), data: { toolCallId: "a", details: { input: "git status", locations: ["README.md"] } } };
    const completed = { ...event("a", 2), data: { data: { toolCallId: "a", status: "completed", rawOutput: "clean" } } };
    const rows = turnTranscript([], [started, completed], run).rows;
    expect(rows).toMatchObject([{ kind: "activity", tools: [{ id: "a", status: "completed", details: { input: "git status", output: "clean", locations: ["README.md"] } }] }]);
    expect(turnTranscript([], [started, completed, { ...event("a", 3), data: { toolCallId: "a", content: [], locations: [] } }], run).rows)
      .toMatchObject([{ tools: [{ details: { input: "git status", output: "", locations: [] } }] }]);
  });
  it("intersperses work and replies, retaining the invocation position after completion", () => {
    const messages = [message("prompt", 0), message("checking", 1), message("summary", 4)];
    const result = turnTranscript(messages, [event("a", 2), event("b", 3), event("a", 5, "completed")], run);
    expect(result.rows.map((row) => row.id)).toEqual(["prompt", "checking", "activity:a", "summary"]);
    const activity = result.rows[2];
    expect(activity?.kind).toBe("activity");
    if (activity?.kind !== "activity") throw new Error("Expected activity");
    expect(activity.tools.map((tool) => tool.status)).toEqual(["completed", "running"]);
  });
  it("filters other runs, never takes reasoning for a tool, and reads legacy nested tool metadata", () => {
    const result = turnTranscript([], [
      { ...event("foreign", 1), runId: "other" },
      { ...event("thought", 1), type: "thinking" },
      { ...event("legacy", 2), message: "", data: { streamKind: "tool", data: { toolCallId: "legacy", text: "Read files", status: "failed" } } },
    ], run);
    expect(result.rows.filter((row) => row.kind === "activity")).toMatchObject([{ kind: "activity", tools: [{ id: "legacy", title: "Read files", status: "failed" }] }]);
  });
  it("never infers successful tool completion from a successful turn", () => {
    const result = turnTranscript([], [event("a", 1)], run);
    const row = result.rows[0];
    if (row?.kind !== "activity") throw new Error("Expected activity");
    const tool = row.tools[0]!;
    expect(toolObservationState(tool, { ...run, status: "completed" })).toBe("Completion not reported");
    expect(toolObservationState(tool, { ...run, status: "cancelled" })).toBe("Stopped");
    expect(toolObservationState(tool, { ...run, status: "approval_required" })).toBe("Waiting");
    expect(toolObservationState({ ...tool, status: "completed" }, { ...run, status: "approval_required" })).toBe("Completed");
    expect(toolObservationState(tool, run, true)).toBe("Stopping");
  });
  it("classifies tool kinds from the ACP kind and the title", () => {
    expect(toolKindFrom("read", "anything", false)).toBe("read");
    expect(toolKindFrom("execute", "git status", true)).toBe("execute");
    expect(toolKindFrom("move", "Organize module", false)).toBe("move");
    expect(toolKindFrom("switch_mode", "Use planning mode", false)).toBe("switch_mode");
    expect(toolKindFrom(undefined, "todo_write", false)).toBe("todo");
    expect(toolKindFrom(undefined, "Read README.md", false)).toBe("read");
    expect(toolKindFrom(undefined, "grep src", false)).toBe("search");
    expect(toolKindOrder([
      { id: "a", timestamp: time(1), title: "Read", command: false, kind: "read", status: "completed" },
      { id: "b", timestamp: time(2), title: "Edit", command: false, kind: "edit", status: "completed" },
      { id: "c", timestamp: time(3), title: "Read again", command: false, kind: "read", status: "completed" },
    ])).toEqual(["read", "edit"]);
  });

  it.each([false, true])("preserves move and mode changes through route metadata (nested: %s)", (nested) => {
    const events = ["move", "switch_mode"].map((kind, index) => {
      const data = { toolCallId: kind, kind, title: "Agent operation", status: "in_progress" };
      return { ...event(kind, index), data: nested ? { data } : data };
    });
    expect(turnTranscript([], events, run).rows).toMatchObject([
      { kind: "activity", tools: [{ kind: "move" }, { kind: "switch_mode" }] },
    ]);
  });

  it("bounds inline work and does not double-count anonymous completions", () => {
    const result = turnTranscript([], [...Array.from({ length: 140 }, (_, i) => event(String(i), i)),
      { ...event("end", 200), type: "tool.completed", data: undefined }], run);
    expect(result.partial).toBe(true);
    expect(result.rows).toHaveLength(1);
    expect(result.rows[0]?.kind === "activity" && result.rows[0].tools.length).toBe(100);
  });
});

describe("work log notes", () => {
  const settled = { ...run, status: "completed" } as Run;
  const note = (id: string, second: number, type: string, data: Record<string, unknown> = {}, text = ""): RunEvent => ({
    id: `${id}:${second}`, runId: run.id, type, message: text, timestamp: time(second), data,
  });

  it("keeps the agent's thoughts in the work they explain, one per stretch and in their place", () => {
    const events = [note("t", 1, "thinking", { streamKind: "thinking" }, "Read the "), note("t", 2, "thinking", { streamKind: "thinking" }, "parser first."), event("a", 3), note("t", 4, "thinking", { streamKind: "thinking", segment: true }, "Now edit it.")];
    const { rows } = turnTranscript([], [...events, event("b", 5)], settled);
    expect(rows).toMatchObject([{ kind: "activity", tools: [{ id: "a" }, { id: "b" }], thoughts: [
      { at: 0, note: { text: "Read the parser first." } }, { at: 1, note: { text: "Now edit it.\n\n" } }] }]);
    // Said on its own, or before a step the agent was stopped from, it keeps its own row.
    expect(turnTranscript([], events.slice(0, 2), settled).rows.map((row) => row.kind)).toEqual(["note"]);
    const blocked = { ...event("c", 5, "failed"), data: { ...event("c", 5, "failed").data, details: { blocked: "It deletes outside the folder." } } };
    expect(turnTranscript([], [events[0]!, blocked, events[3]!], settled).rows.map((row) => row.kind)).toEqual(["note", "activity"]);
  });

  it("leaves reasoning to the live card until the first step, then keeps it in the log, and out entirely when hidden", () => {
    const events = [note("t", 1, "thinking", { streamKind: "thinking" }, "Hmm"), event("a", 2)];
    expect(turnTranscript([], events.slice(0, 1), run).rows).toEqual([]);
    expect(turnTranscript([], events, run).rows).toMatchObject([{ kind: "activity", thoughts: [{ at: 0 }] }]);
    expect(turnTranscript([], events, run, { reasoning: "hidden" }).rows).toMatchObject([{ kind: "activity", thoughts: [] }]);
    expect(turnTranscript([], events, settled, { reasoning: "hidden" }).rows).toMatchObject([{ kind: "activity", thoughts: [] }]);
  });

  it("records a person's decisions, but not a runtime's own approval frame", () => {
    const events = [
      note("r", 1, "approval.resolved", { status: "running" }, "Approval granted"),
      note("d", 2, "approval.resolved", { decision: "approved_once", action: "Run command", target: "git push" }),
      note("n", 3, "approval.resolved", { decision: "denied", action: "Edit file", target: "src/a.ts" }),
      note("q", 4, "approval.resolved", { decision: "denied", action: "Question", question: true }),
      note("a", 5, "question.answered", { questions: [{ question: "Which branch?", answer: "main" }] }),
    ];
    expect(turnTranscript([], events, run).rows.map((row) => row.kind === "note" && row.note.kind === "decision" ? [row.note.outcome, row.note.subject, row.note.detail] : row.kind)).toEqual([
      ["allowed", "Run command", "git push"],
      ["denied", "Edit file", "src/a.ts"],
      ["unanswered", "Question", undefined],
      ["answered", "main", "Which branch? main"],
    ]);
  });

  it("folds what a person allowed into the tool it allowed, and leaves no row of its own", () => {
    const ask = (id: string, second: number) => note(`ask-${id}`, second, "approval.requested", { approval: { id: `approval-${id}`, details: { toolCallId: id } } });
    const allow = (id: string, second: number, more: Record<string, unknown> = {}) => note(`ok-${id}`, second, "approval.resolved", { approvalId: `approval-${id}`, decision: "approved_once", action: "Allow Bash?", ...more });
    // The first is from an older record, which names the tool only in the request.
    const events = [event("a", 1), ask("a", 2), allow("a", 3, { target: "Target not reported by the agent" }), event("b", 4), allow("b", 5, { toolCallId: "b", decision: "approved_session" }), event("c", 6), allow("gone", 7)];
    const { rows } = turnTranscript([], events, run);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.kind === "activity" && rows[0].tools.map((tool) => [tool.id, tool.allowed])).toEqual([["a", "once"], ["b", "session"], ["c", undefined]]);
  });

  it("tells a refusal on the tool it was for, as refused and not failed", () => {
    const denied = note("n", 2, "approval.resolved", { toolCallId: "a", decision: "denied", action: "Allow Bash?", target: "git push" });
    const { rows } = turnTranscript([], [event("a", 1), denied, event("a", 3, "failed")], run);
    expect(rows).toHaveLength(1);
    const tool = rows[0]?.kind === "activity" ? rows[0].tools[0]! : undefined;
    expect([tool?.status, toolObservationState(tool!, run), turnFacts({ tools: [tool!], tasks: [] }).lastCommand]).toEqual(["denied", "Denied", undefined]);
  });

  it("does not say that a step ran when the turn was stopped before anyone answered", () => {
    const ask = note("ask", 2, "approval.requested", { approval: { id: "approval-a", details: { toolCallId: "a" } } });
    const stopped = { ...run, status: "cancelled" } as Run;
    // Some agents report such a step as failed when they are stopped, and some say nothing more about it.
    for (const rest of [[], [event("a", 3, "failed")]]) {
      const row = turnTranscript([], [event("a", 1), ask, ...rest], stopped).rows[0];
      const tools = row?.kind === "activity" ? row.tools : [];
      expect([toolObservationState(tools[0]!, stopped), summarizeToolRun(tools)]).toEqual(["Not answered", "1 not allowed"]);
    }
    const waiting = turnTranscript([], [event("a", 1), ask], { ...run, status: "approval_required" }).rows[0];
    expect(waiting?.kind === "activity" && waiting.tools[0]?.unanswered).toBeUndefined();
  });

  it("gives a step the agent was stopped from a row of its own, and says a person's own refusal as theirs", () => {
    const blocked = { ...event("b", 3, "failed"), data: { ...event("b", 3, "failed").data, details: { blocked: "It deletes outside the folder." } } };
    const rows = turnTranscript([], [event("a", 1), event("b", 2), blocked, event("b", 4, "failed"), event("c", 5)], run).rows;
    expect(rows.map((row) => row.kind === "activity" && row.tools.map((tool) => [tool.id, toolObservationState(tool, run)]))).toEqual([[["a", "Running"]], [["b", "Blocked"]], [["c", "Running"]]]);
    const mine = turnTranscript([], [blocked, note("n", 4, "approval.resolved", { toolCallId: "b", decision: "denied", action: "Allow Bash?" })], run).rows;
    expect(mine.map((row) => row.kind === "activity" && toolObservationState(row.tools[0]!, run))).toEqual(["Denied"]);
  });

  it("keeps a refusal as a row when its tool is not listed, with the command and not the question", () => {
    const denied = note("n", 2, "approval.resolved", { toolCallId: "elsewhere", decision: "denied", action: "Allow Bash?", target: "git push" });
    const unnamed = note("m", 3, "approval.resolved", { decision: "denied", action: "Allow Bash?", target: "Target not reported by the agent" });
    expect(turnTranscript([], [event("a", 1), denied, unnamed], run).rows.slice(1)).toMatchObject([
      { note: { outcome: "denied", subject: "Bash", detail: "git push" } }, { note: { outcome: "denied", subject: "Bash" } }]);
  });

  it("names a tool by what it was given", () => {
    expect(toolLabel({ title: "Bash", details: { input: "\npnpm test\n--watch" } })).toBe("pnpm test");
    expect(toolLabel({ title: "Bash" })).toBe("Bash");
    expect(toolLabel({ title: "Bash", details: { input: "git status --short", purpose: "Check for uncommitted work" } })).toBe("Check for uncommitted work");
    expect(toolLabel({ title: "Bash", details: { input: 'cd "/work/my app" && pnpm test' } })).toBe("pnpm test");
    expect(toolLabel({ title: "Bash", details: { input: "cd /work/app" } })).toBe("cd /work/app");
    const edit = { title: "Edit", details: { locations: ["/work/app/src/router.ts"] } };
    expect((["running", "completed", "failed"] as const).map((status) => toolLabel({ ...edit, status }))).toEqual(["Editing router.ts", "Edited router.ts", "Edit router.ts"]);
    expect(toolLabel({ title: "fileChange", status: "completed", details: { changes: [{ path: "a.ts", added: 1, removed: 0 }, { path: "b.ts", added: 2, removed: 1 }] } })).toBe("Edited 2 files");
    expect(toolLabel({ title: "mcp__issue_tracker__create_issue" })).toBe("issue tracker: create issue");
    expect(toolLabel({ title: "WebFetch", details: { input: "https://example.com/docs" } })).toBe("Fetch https://example.com/docs");
    expect(toolLabel({ title: "Read", details: { locations: ["/work/app/src/router.ts"] } })).toBe("Read router.ts");
    expect(toolLabel({ title: "Edit src/a.ts", details: { locations: ["src/a.ts"] } })).toBe("Edit src/a.ts");
    expect([toolKindFrom(undefined, "WebFetch", false), toolKindFrom(undefined, "WebSearch", false)]).toEqual(["fetch", "search"]);
  });

  it("says once what was declined for the person, and why the agent waits only until it goes on", () => {
    const says = (index: number, message: string, data = {}) => note("n", index, "notice", data, message);
    const events = [says(1, "tracker asked you to open a page."), says(2, "Claude is busy.", { waiting: true }), says(3, "tracker asked you to open a page.")];
    expect(turnTranscript([], events, run).rows).toMatchObject([{ kind: "note", note: { kind: "notice", text: "tracker asked you to open a page." } }]);
    expect(waitingNotice(run, events)).toBe("Claude is busy.");
    expect(waitingNotice(run, [...events, says(4, "", { waiting: false })])).toBeUndefined();
    expect(waitingNotice({ id: "another" }, events)).toBeUndefined();
  });

  it("shows a compaction once, running until it reports its end", () => {
    const start = note("c", 1, "compaction", { streamKind: "compaction", phase: "start" });
    const end = note("c", 2, "compaction", { streamKind: "compaction", phase: "end" });
    expect(turnTranscript([], [start], run).rows).toMatchObject([{ kind: "note", note: { kind: "compaction", active: true, automatic: true } }]);
    expect(turnTranscript([], [start, end], run).rows).toMatchObject([{ kind: "note", note: { kind: "compaction", active: false } }]);
  });

  it("replaces a tool's output whole, so an old tail never follows a new head", () => {
    const first = { ...event("a", 1), data: { toolCallId: "a", details: { output: "head", outputTail: "old end", omittedLines: 9 } } };
    const second = { ...event("a", 2, "completed"), data: { toolCallId: "a", status: "completed", rawOutput: "short" } };
    expect(turnTranscript([], [first, second], run).rows).toMatchObject([{ tools: [{ details: { output: "short", outputTail: undefined, omittedLines: undefined } }] }]);
  });
});
