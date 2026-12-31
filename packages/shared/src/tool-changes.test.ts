import { expect, it } from "vitest";
import { changeBetween, changedLines, changeFromHunks, changeFromPatch } from "./tool-changes.js";
import { readToolActivityDetails } from "./tool-activity.js";
import { compactRunEvent } from "./run-events.js";
import { parseUnifiedDiff } from "./diff.js";

const read = (change: { patch?: string[] }) => parseUnifiedDiff(`diff --git a/f b/f\n${(change.patch ?? []).join("")}`)[0]!;

it("compares two versions of a file into hunks the diff viewer reads", () => {
  const before = ["one", "two", "three", "four", "five", "six", "seven", "eight"].join("\n") + "\n";
  const change = changeBetween("a.ts", before, before.replace("five", "5").replace("six\n", "six\nsix and a half\n"));
  expect([change.added, change.removed]).toEqual([2, 1]);
  const file = read(change);
  expect([file.additions, file.deletions, file.hunks[0]?.oldStart]).toEqual([2, 1, 2]);
  expect(file.hunks[0]?.lines.map((line) => line.kind[0] + line.text)).toEqual(["ctwo", "cthree", "cfour", "dfive", "a5", "csix", "asix and a half", "cseven", "ceight"]);
  expect(changeBetween("new.ts", "", "a\nb\n")).toMatchObject({ added: 2, removed: 0, status: "added" });
  expect(changeBetween("same.ts", "a\n", "a\n")).toEqual({ path: "same.ts", added: 0, removed: 0 });
  expect(changeBetween("big.ts", "x\n".repeat(900), "y\n".repeat(800))).toMatchObject({ added: 800, removed: 900 });
});

it("counts a patch, whether it comes as text or as hunks", () => {
  expect(changeFromPatch("a.ts", "--- a/a.ts\n+++ b/a.ts\n@@ -1,2 +1,2 @@\n-old\n+new\n same\n")).toEqual({ path: "a.ts", added: 1, removed: 1, patch: ["@@ -1,2 +1,2 @@\n-old\n+new\n same"] });
  expect(changeFromPatch("moved.ts", "")).toEqual({ path: "moved.ts", added: 0, removed: 0 });
  expect(read(changeFromHunks("a.ts", [{ oldStart: 4, newStart: 4, lines: [" same", "+new"] }])).hunks[0]?.lines[1]).toMatchObject({ kind: "add", newLine: 5 });
});

it("keeps a long change's true counts and only whole lines of it, through saving and reading back", () => {
  const long = changeBetween("long.ts", "", Array.from({ length: 700 }, (_, index) => `export const value${index} = ${index};`).join("\n"));
  const details = readToolActivityDetails({ changes: [long, { path: "b.ts", added: 1, removed: 0, patch: ["@@ -0,0 +1,1 @@\n+one"] }] });
  expect(details.changes?.[0]).toMatchObject({ added: 700, cut: true });
  const last = read(details.changes![0]!).hunks[0]!.lines.at(-1)!;
  expect(last.text).toMatch(/^export const value\d+ = \d+;$/u);
  const saved = compactRunEvent({ id: "e", runId: "r", type: "tool", message: "Edit", timestamp: "2026-11-17T00:00:00Z", data: { toolCallId: "t", details } });
  expect(readToolActivityDetails(saved.data)).toEqual(details);
  expect(readToolActivityDetails({ changes: [{ path: "bad\u202epath", added: 1, removed: 0 }] }).changes).toBeUndefined();
});

it("reads the before and after text an agent on the protocol sends", () => {
  const details = readToolActivityDetails({ content: [{ type: "diff", path: "/work/a.ts", oldText: "one\n", newText: "two\n" }] });
  expect(details.changes).toMatchObject([{ path: "/work/a.ts", added: 1, removed: 1 }]);
  expect(changedLines([{ details }, { details }, { status: "failed", details }])).toEqual({ added: 2, removed: 2 });
  expect(changedLines([{ details: {} }])).toBeUndefined();
});

it("counts a few changes far apart in a long file as those changes, in a place each", () => {
  const before = Array.from({ length: 7000 }, (_, index) => `line ${index}`);
  const after = before.flatMap((line, index) => index === 40 ? ["changed"] : index === 6900 ? [line, "added"] : [line]);
  const change = changeBetween("engine.ts", before.join("\n"), after.join("\n"));
  expect([change.added, change.removed]).toEqual([2, 1]);
  expect(read(change).hunks.map((hunk) => [hunk.oldStart, hunk.lines.length])).toEqual([[38, 8], [6899, 7]]);
});
