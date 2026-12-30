import { expect, it } from "vitest";
import { parseUnifiedDiff } from "@capsule/shared";
import { hiddenLines, withUnchanged } from "./unchanged-lines";

const HEAD = "diff --git a/a b/a\n--- a/a\n+++ b/a\n";
const same = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, index) => ` line ${from + index}\n`).join("");
const patch = parseUnifiedDiff(`${HEAD}@@ -7,7 +7,7 @@\n${same(7, 9)}-line 10\n+TEN\n${same(11, 13)}@@ -27,7 +27,7 @@\n${same(27, 29)}-line 30\n+THIRTY\n${same(31, 33)}`)[0]!;
const whole = parseUnifiedDiff(`${HEAD}@@ -1,40 +1,40 @@\n${same(1, 9)}-line 10\n+TEN\n${same(11, 29)}-line 30\n+THIRTY\n${same(31, 40)}`)[0]!.hunks[0]!.lines;

it("counts what a patch leaves out, and says it may go on after the last block", () => {
  expect(hiddenLines(patch.hunks)).toEqual([6, 13, "some"]);
  expect(hiddenLines(parseUnifiedDiff(`${HEAD}@@ -1,2 +1,2 @@\n-a\n+b\n c\n`)[0]!.hunks)).toEqual([0, 0]);
});

it("brings in the nearest lines, above a block and below the last, and leaves the rest hidden", () => {
  const { hunks, extra, hidden } = withUnchanged(patch.hunks, whole, new Map([[0, 20], [1, 2], [2, 4]]));
  const numbers = hunks.map((hunk) => hunk.lines.flatMap((line) => line.newLine ?? []));
  expect(numbers[0]).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]);
  expect(numbers[1]).toEqual([25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37]);
  expect(hidden).toEqual([0, 11, 3]);
  expect(hunks[1]!.header).toBe("");
  expect(extra.size).toBe(12);
});
