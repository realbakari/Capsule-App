import { expect, it } from "vitest";
import { itemTitle, nativeToolDetails, proposedChanges, toolTitle } from "./tool-details.js";

it("keeps command input and bounded, literal output", () => {
  expect(nativeToolDetails({ type: "commandExecution", command: "printf '<div>'", aggregatedOutput: "\u001b[31m<div>" }))
    .toEqual({ input: "printf '<div>'", output: "<div>" });
  expect(nativeToolDetails({ type: "commandExecution", aggregatedOutput: "x".repeat(3000) }))
    .toEqual({ output: "x".repeat(2048), truncated: true });
  expect(nativeToolDetails({ type: "commandExecution", command: "false", aggregatedOutput: "", exitCode: 1 }))
    .toEqual({ input: "false", output: "", exitCode: 1 });
});

it("shows file changes and textual tool results without dumping image payloads", () => {
  expect(nativeToolDetails({ type: "fileChange", changes: [
    { path: "src/app.ts", kind: { type: "update" }, diff: "@@ -1,1 +1,2 @@\n one\n+hello\n" }, { path: "src/new.ts", kind: { type: "add" }, diff: "hello\nthere\n" }, { path: "src/old.ts", kind: { type: "delete" }, diff: "bye\n" }] }))
    .toEqual({ locations: ["src/app.ts", "src/new.ts", "src/old.ts"], changes: [
      { path: "src/app.ts", added: 1, removed: 0, patch: ["@@ -1,1 +1,2 @@\n one\n+hello"] },
      { path: "src/new.ts", added: 2, removed: 0, status: "added", patch: ["@@ -0,0 +1,2 @@\n+hello\n+there"] },
      { path: "src/old.ts", added: 0, removed: 1, status: "deleted", patch: ["@@ -1,1 +0,0 @@\n-bye"] },
    ] });
  expect(nativeToolDetails({ type: "mcpToolCall", result: { content: [
    { type: "image", data: "private-binary" }, { type: "text", text: "Found two rows" },
  ] } })).toEqual({ output: "Found two rows" });
  expect(nativeToolDetails({ type: "mcpToolCall", result: { content: [] }, error: { message: "Connection refused" } })).toEqual({ output: "Connection refused" });
  expect(nativeToolDetails({ type: "mcpToolCall", result: { content: Array.from({ length: 40 }, () => ({ type: "text", text: "one" })) } }))
    .toEqual({ output: Array.from({ length: 32 }, () => "one").join("\n"), truncated: true });
});

it("names a step for a person, whatever Codex calls it", () => {
  expect(toolTitle({ server: "codex_apps", tool: "mail.search_messages" })).toBe("mail: search messages");
  expect(toolTitle({ server: "files", tool: "read.me" })).toBe("read.me");
  expect(toolTitle({ type: "webSearch" })).toBeUndefined();
  expect(itemTitle({ type: "enteredReviewMode" })).toBe("Entered review mode");
  // The window has its own word for this one.
  expect(itemTitle({ type: "fileChange" })).toBeUndefined();
});

it("says what a hosted service did instead of its stock answer", () => {
  const result = { content: [{ type: "text", text: "Action completed." }], structuredContent: { structuredContent: { message: "Automation created." } } };
  expect(nativeToolDetails({ type: "mcpToolCall", result })).toEqual({ output: "Automation created." });
  expect(nativeToolDetails({ type: "mcpToolCall", result: { ...result, structuredContent: null } })).toEqual({ output: "Action completed." });
});

it("shows what a request would change as lines, and never leaves out what it cannot read", () => {
  const add = { path: "a.ts", kind: { type: "add" }, diff: "one\n" };
  const update = { path: "b.ts", kind: { type: "update" }, diff: "@@ -1,2 +1,2 @@\n same\n-old\n+new\n@@ -9 +9 @@\n-x\n+y" };
  expect(proposedChanges([add])).toBe("+one");
  expect(proposedChanges([add, update])).toBe("a.ts\n+one\n\nb.ts\n same\n-old\n+new\n…\n-x\n+y");
  const move = { path: "c.ts", kind: { type: "update", move_path: "d.ts" }, diff: "" };
  expect(proposedChanges([move])).toBe(JSON.stringify([move]));
});
