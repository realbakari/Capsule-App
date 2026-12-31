import { describe, expect, it } from "vitest";
import { CHANNEL_DOORBELL, ownToolQuestion, readChannelAnswer } from "./own-tools.js";
import { readToolStep, toolLabel } from "./tool-step.js";
import { summarizeToolRun } from "./tool-run-summary.js";

const step = (data: Record<string, unknown>) => readToolStep(data, { id: "call", type: "tool", timestamp: "2026-01-01T00:00:00.000Z" });

describe("a step with one of Capsule's own tools", () => {
  it("says what it does, however the agent writes its name", () => {
    for (const title of ["mcp__capsule-browser__browser_click", "browser_click", "capsule-browser: browser_click", "capsule-browser/browser_click", "browser_click (capsule-browser MCP Server)"]) {
      expect(["in_progress", "completed", "failed"].map((status) => toolLabel(step({ title, status })))).toEqual(["Clicking in the page", "Clicked in the page", "Click in the page"]);
    }
    expect(toolLabel(step({ title: "mcp__capsule-team__post_message", status: "completed" }))).toBe("Posted on the team board");
  });

  it("names the page that was opened, without what follows a question mark", () => {
    const open = (rawInput?: unknown) => toolLabel(step({ title: "mcp__capsule-browser__browser_navigate", status: "completed", rawInput }));
    expect([open({ url: "https://www.example.com/docs/?token=abc" }), open({ url: "http://localhost:3000/" }), open()]).toEqual(["Opened example.com/docs", "Opened localhost:3000", "Opened a page"]);
  });

  it("counts browser steps as such, and leaves other servers' tools their names", () => {
    expect(summarizeToolRun([step({ title: "browser_click", status: "completed" }), step({ title: "mcp__capsule-browser__browser_snapshot", status: "completed" })])).toBe("Took 2 steps in the browser");
    expect(toolLabel(step({ title: "mcp__tracker__browser_click", status: "completed" }))).toBe("tracker: browser click");
    expect(toolLabel(step({ title: "read_guide", status: "completed" }))).toBe("Read a guide");
    expect(toolLabel(step({ title: "remember", status: "completed" }))).toBe("remember");
  });

  it("asks about one in plain words", () => {
    expect(["browser_type", "browser_navigate"].map((tool) => ownToolQuestion({ server: "capsule-browser", tool }))).toEqual(["Allow typing in the page?", "Allow opening a page?"]);
    expect([ownToolQuestion({ server: "tracker", tool: "browser_type" }), ownToolQuestion(undefined)]).toEqual([undefined, undefined]);
  });

  it("says a channel tool in plain words, however the agent writes and sorts it", () => {
    for (const data of [{ title: "MCP Tool channel_members", kind: "execute" }, { title: "channel_members", kind: "other" }, { title: "mcp__capsule-channel__channel_members" }]) {
      const read = step({ ...data, status: "completed" });
      expect([toolLabel(read), read.kind, read.command]).toEqual(["Checked who is in the channel", "channel", false]);
      expect(summarizeToolRun([read, read])).toBe("Used the channel 2 times");
    }
    expect(toolLabel(step({ title: "MCP Tool remember", status: "completed" }))).toBe("MCP Tool remember");
  });

  it("reads what a channel tool gave back as people and messages, whole ones only when it was cut", () => {
    const messages = '[{"number":4,"from":"@mira","text":"Is the \\"export\\" fixed?\\nSee {a}.","at":"2026-01-01T00:00:00Z","task":{"state":"open"}},{"number":5,"thread":4,"from":"The person","text":"Yes."}';
    expect(readChannelAnswer("channel_members", 'You are @codex in #launch.\n\n[{"name":"mira","agent":"claude","project":"Shop","state":"idle"},{"name":"codex","state":"working"}]'))
      .toEqual({ me: "codex", people: [{ name: "mira", agent: "claude", project: "Shop", state: "idle" }, { name: "codex", state: "working" }], cut: false });
    const whole = readChannelAnswer("MCP Tool channel_read", `2 in this thread.\n\n${messages}]`);
    expect(whole).toMatchObject({ lines: [{ number: 4, from: "mira", text: 'Is the "export" fixed?\nSee {a}.', task: "open" }, { number: 5, thread: 4, from: "The person" }], cut: false });
    expect(readChannelAnswer("channel_read", `3 in this thread.\n\n${messages},{"number":6,"from":"@co`)).toEqual({ ...whole, cut: true });
    expect(readChannelAnswer("channel_read", `3 in this thread.\n\n…the start."},${messages.slice(1)}]`)).toEqual({ ...whole, cut: true });
    expect(readChannelAnswer("channel_tasks", 'Open tasks first.\n\n[{"number":7,"from":"@mira","state":"done","text":"Fix it","result":"Fixed."}]')?.lines).toMatchObject([{ task: "done", result: "Fixed." }]);
    expect(readChannelAnswer("channel_read", "Nothing new.\n\n[]")).toEqual({ lines: [], cut: false });
    expect(readChannelAnswer("channel_post", `Posted as message 7. @mira will get a turn. ${CHANNEL_DOORBELL}`)).toEqual({ posted: { number: 7, said: "Posted as message 7. @mira will get a turn." }, cut: false });
    // One that was refused, another server's tool, and what only looks like an answer.
    expect([["channel_post", "There is no message 9 in this channel."], ["mcp__tracker__list", `x\n${messages}]`], ["channel_read", 'x\n[{"number":4 oops}]']].map(([title, output]) => readChannelAnswer(title!, output))).toEqual([undefined, undefined, undefined]);
  });
});
