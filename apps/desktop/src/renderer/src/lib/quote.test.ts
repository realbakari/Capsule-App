import { describe, expect, it } from "vitest";
import { quoteLines, wholeWords } from "./quote";

describe("quoting a reply", () => {
  it("completes a word the selection cut, and adds nothing at a word's edge", () => {
    expect(wholeWords("Compare the wee", "kly average with t", "he median.")).toBe("weekly average with the");
    expect(wholeWords("Compare the ", "weekly average", ". See")).toBe("weekly average");
    expect(wholeWords("one", " two ", "three")).toBe(" two ");
  });
});

it("shows a quote's lines as plain words, with code indented and no table rule", () => {
  expect(quoteLines("**Totals**\n\n| Week | Sum |\n| --- | --- |\n| 1 | 40 |\n\n```js\n  return sum;\n```")).toEqual(["Totals", "", "| Week | Sum |", "| 1 | 40 |", "", "  return sum;"]);
});
