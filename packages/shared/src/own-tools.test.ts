import { describe, expect, it } from "vitest";
import { ownToolQuestion } from "./own-tools.js";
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
});
