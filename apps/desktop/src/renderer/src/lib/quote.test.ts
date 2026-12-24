import { describe, expect, it } from "vitest";
import { insertBlock } from "./terminal-selection";
import { quoteMarkdown, wholeWords } from "./quote";

describe("quoting a reply", () => {
  it("quotes every line and keeps paragraph breaks", () => {
    expect(quoteMarkdown("Use SQLite.\n\nIt is one file.\n\n")).toBe("> Use SQLite.\n>\n> It is one file.");
  });

  it("goes into the draft as its own paragraph at the caret", () => {
    expect(insertBlock("Why?", 0, quoteMarkdown("Use SQLite.")).draft.startsWith("> Use SQLite.\n")).toBe(true);
  });

  it("completes a word the selection cut, and adds nothing at a word's edge", () => {
    expect(wholeWords("Compare the wee", "kly average with t", "he median.")).toBe("weekly average with the");
    expect(wholeWords("Compare the ", "weekly average", ". See")).toBe("weekly average");
    expect(wholeWords("one", " two ", "three")).toBe(" two ");
  });
});
