import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { MarkdownBody } from "../features/conversation/MarkdownBody";

const render = (content: string) => renderToStaticMarkup(createElement(MarkdownBody, { content }));

describe("rendered Markdown tables", () => {
  it("reads a table with outer pipes", () => {
    const html = render('| Path | Description |\n| --- | --- |\n| src/ | Source |');
    expect(html).toContain('<table class="md-table">');
    expect(html).toContain('<th>Path</th>');
    expect(html).toContain('<td>src/</td><td>Source</td>');
  });

  it("reads a table without outer pipes", () => {
    expect(render('Path | Description\n--- | ---\nsrc/ | Source')).toContain('<td>src/</td><td>Source</td>');
  });

  it("preserves column alignment", () => {
    const html = render('| Left | Center | Right |\n| :--- | :---: | ---: |\n| 1 | 2 | 3 |');
    for (const alignment of ['left', 'center', 'right']) expect(html).toContain(`style="text-align:${alignment}"`);
  });

  it("pads short rows", () => {
    expect(render('| a | b | c |\n| --- | --- | --- |\n| 1 |')).toContain('<td>1</td><td></td><td></td>');
  });
});
