import { expect, it } from "vitest";
import { cellText, cellsToHtml, cellsToMarkdown, type CellNode } from "./table-text";

const cells = [["Name", "Note"], ["a,b", 'say "hi"'], ["x|y"]];
it("writes plain cells a spreadsheet can take, with markup in them kept as text", () => {
  expect(cellsToHtml([["Name"], ["<b> & c"]])).toBe("<table><tr><th>Name</th></tr><tr><td>&lt;b&gt; &amp; c</td></tr></table>");
});
it("escapes pipes and fills short rows in Markdown", () => {
  expect(cellsToMarkdown(cells)).toBe('| Name | Note |\n| --- | --- |\n| a,b | say "hi" |\n| x\\|y |  |');
  expect(cellsToMarkdown([])).toBe("");
});

/** A rendered node, enough of one to read. */
const el = (name: string, attributes: Record<string, string>, ...children: Array<CellNode | string>): CellNode => ({
  nodeName: name.toUpperCase(), nodeValue: null, getAttribute: (key) => attributes[key] ?? null,
  childNodes: children.map((child) => typeof child === "string" ? { nodeName: "#text", nodeValue: child, childNodes: [] } : child),
});
const chip = (kind: string, path: string, name: string) => el("code", { class: "file-chip", title: path }, el("span", { "aria-hidden": "true" }, kind), el("span", {}, name));

it("copies a file as its whole path, without the badge drawn beside it", () => {
  const cell = el("td", {}, "See ", chip("TS", "src/lib/app.ts:4", "app.ts:4"), " first");
  expect(cellText(cell)).toBe("See src/lib/app.ts:4 first");
});
it("keeps lines in a cell apart", () => {
  const cell = el("td", {}, "one", el("br", {}), "two", el("br", {}));
  expect(cellText(cell)).toBe("one two");
  expect(cellText(cell, "markdown")).toBe("one<br>two");
});
it("keeps where a link goes in the Markdown form", () => {
  const cell = el("td", {}, el("a", { href: "https://example.com/a", title: "https://example.com/a" }, "the guide"));
  expect(cellText(cell)).toBe("the guide");
  expect(cellText(cell, "markdown")).toBe("[the guide](https://example.com/a)");
  expect(cellText(el("td", {}, el("a", { href: "https://example.com/" }, "https://example.com/")), "markdown")).toBe("https://example.com/");
});
