import { describe, expect, it } from "vitest";
import { endsWithQuestion, isCheckCommand, suggestNextStep, turnFacts, type TurnFacts } from "./next-step";
import type { ToolObservation } from "./turn-timeline";

const facts = (extra: Partial<TurnFacts> = {}): TurnFacts => ({ reply: "Done.", unfinished: [], changedFiles: 0, ...extra });

describe("suggestNextStep", () => {
  it("says nothing without a clear next step", () => expect(suggestNextStep(facts())).toBeUndefined());
  it("never answers the agent's question", () => {
    expect(suggestNextStep(facts({ reply: "I can do either.\n\nWhich do you want?", changedFiles: 3, unfinished: ["a"] }))).toBeUndefined();
  });
  it("puts unfinished steps first", () => {
    expect(suggestNextStep(facts({ unfinished: ["Write the docs"], changedFiles: 2 }))).toBe("Finish the last step: Write the docs");
    expect(suggestNextStep(facts({ unfinished: ["a", "b"] }))).toBe("Finish the 2 remaining steps");
  });
  it("names a last command that failed, cut to fit", () => {
    expect(suggestNextStep(facts({ lastCommand: { command: "npm test", failed: true } }))).toBe("Fix what made `npm test` fail, then run it again");
    expect(suggestNextStep(facts({ lastCommand: { command: "x".repeat(200), failed: true } }))!.length).toBeLessThan(100);
  });
  it("asks for a check only when none ran", () => {
    expect(suggestNextStep(facts({ changedFiles: 1 }))).toBe("Run the tests and fix anything that fails");
    expect(suggestNextStep(facts({ changedFiles: 1, checked: "passed" }))).toBe("Review these changes for mistakes and missed cases");
    expect(suggestNextStep(facts({ changedFiles: 1, checked: "failed" }))).toBe("Fix the failing check, then run it again");
  });
});

const tool = (extra: Partial<ToolObservation>): ToolObservation => ({ id: "t", timestamp: "", title: "Tool", command: false, kind: "other", status: "completed", ...extra });
describe("turnFacts", () => {
  it("reads the last command, the checks and the edits from what ran", () => {
    expect(turnFacts({ tasks: [{ id: "1", content: "Ship", status: "pending" }], tools: [
      tool({ kind: "edit" }), tool({ kind: "edit", status: "failed" }),
      tool({ command: true, title: "Terminal", details: { input: "npm test", exitCode: 1 } }),
      tool({ command: true, title: "Ran `npm start`" }),
    ] })).toEqual({ unfinished: ["Ship"], changedFiles: 1, checked: "failed", lastCommand: { command: "npm start", failed: false } });
  });
  it("does not call a search that found nothing a failure", () => {
    expect(turnFacts({ tasks: [], tools: [tool({ command: true, title: "rg oldName", details: { exitCode: 1 } })] }).lastCommand).toBeUndefined();
  });
  it("reads a command out of the shell it ran in", () => {
    const ran = (command: string) => turnFacts({ tasks: [], tools: [tool({ command: true, title: command, details: { input: command, exitCode: 1 } })] }).lastCommand;
    expect(ran("/bin/zsh -lc 'rg oldName src'")).toBeUndefined();
    expect(ran("/bin/zsh -lc 'pnpm build'")).toEqual({ command: "pnpm build", failed: true });
  });
});

it("reads a question past code and emphasis", () => {
  expect(endsWithQuestion("Should I go on?**")).toBe(true);
  expect(endsWithQuestion("Is it done? Yes.")).toBe(false);
  expect(endsWithQuestion("Done.\n```js\na ? b : c?\n```")).toBe(false);
});

it("knows a check from other commands", () => {
  expect(["pnpm test", "cargo clippy", "npx tsc --noEmit"].every(isCheckCommand)).toBe(true);
  expect(["git status", "ls latest", "cat contest.md"].some(isCheckCommand)).toBe(false);
});
