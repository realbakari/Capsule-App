import { expect, it } from "vitest";
import { cellsToHtml, cellsToMarkdown } from "./table-text";

const cells = [["Name", "Note"], ["a,b", 'say "hi"'], ["x|y"]];
it("writes plain cells a spreadsheet can take, with markup in them kept as text", () => {
  expect(cellsToHtml([["Name"], ["<b> & c"]])).toBe("<table><tr><th>Name</th></tr><tr><td>&lt;b&gt; &amp; c</td></tr></table>");
});
it("escapes pipes and fills short rows in Markdown", () => {
  expect(cellsToMarkdown(cells)).toBe('| Name | Note |\n| --- | --- |\n| a,b | say "hi" |\n| x\\|y |  |');
  expect(cellsToMarkdown([])).toBe("");
});
