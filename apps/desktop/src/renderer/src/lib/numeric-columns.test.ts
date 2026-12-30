import { expect, it } from "vitest";
import MarkdownIt from "markdown-it";
import { alignNumbers, numericColumns } from "./numeric-columns";

it("finds columns of amounts, and leaves dates, versions and names alone", () => {
  expect([...numericColumns([
    ["app", "1,204", "2026-01-02", "1.2.3", "$4.50", "12 ms"],
    ["cli", "—", "2026-01-03", "1.2.4", "-$1", "8 ms"],
    ["web", "88", "2026-01-04", "2.0.0", "$10", "240 ms"],
  ])]).toEqual([1, 4, 5]);
  expect(numericColumns([["7"]]).size).toBe(0);
});

it("aligns the heading with its amounts, and keeps a side the author chose", () => {
  const md = new MarkdownIt();
  alignNumbers(md);
  const html = md.render("| Name | Runs | Left |\n| --- | --- | :-- |\n| a | 10 | 1 |\n| b | 9 | 2 |\n");
  expect(html).toContain('<th style="text-align:right">Runs</th>');
  expect(html).toContain('<td style="text-align:right">9</td>');
  expect(html).toContain('<td style="text-align:left">2</td>');
  expect(html).toContain("<td>a</td>");
});
