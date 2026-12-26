import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { MarkdownBody } from "./MarkdownBody";

describe("chat markdown", () => {
  it("limits optional text decorations to prose, leaving code and link labels intact", () => {
    const html = renderToStaticMarkup(createElement(MarkdownBody, {
      content: "Hello @Alex.\n\n`@Alex` [@Alex](https://example.test)\n\n```text\n@Alex\n```",
      renderText: (text: string) => createElement("mark", {}, text),
    }));
    expect(html).toContain("<mark>Hello @Alex.</mark>");
    expect(html).toContain("<code>@Alex</code>");
    expect(html).toContain('href="https://example.test/" title="https://example.test/">@Alex</a>');
    expect(html).not.toContain("<mark>@Alex</mark>");
  });
  it("keeps long unmatched markers literal and renders many emphasis spans without recursive tails", () => {
    const unmatched = "_identifier ".repeat(8000);
    const html = renderToStaticMarkup(createElement(MarkdownBody, { content: unmatched }));
    expect(html).toContain(unmatched.trim());
    expect(html).not.toContain("<em>");
    const matched = renderToStaticMarkup(createElement(MarkdownBody, { content: "*word* ".repeat(8000) }));
    expect(matched.match(/<em>/g)).toHaveLength(8000);
  });
  it("lets a link own activation even when its label is a file path", () => {
    const html = renderToStaticMarkup(createElement(MarkdownBody, {
      content: "[`src/main.ts`](https://example.test/source)", onOpenFile() {},
    }));
    expect(html).toContain('<a href="https://example.test/source" title="https://example.test/source">');
    expect(html).toContain('class="file-chip"');
    expect(html).not.toContain('role="button"');
  });
  it("turns a file path in backticks into a labelled chip", () => {
    const html = renderToStaticMarkup(createElement(MarkdownBody, {
      content: "See `github-stacks.ts` and `docs/user/projects-and-previews.md`.",
      onOpenFile() {},
    }));
    expect(html).toContain('class="file-chip file-mention"');
    expect(html).toContain(">TS</span>");
    expect(html).toContain("github-stacks.ts");
    expect(html).toContain(">MD</span>");
    expect(html).toContain("projects-and-previews.md");
  });

  it("keeps branch names, folders and owner/repo pairs as plain code", () => {
    const html = renderToStaticMarkup(createElement(MarkdownBody, {
      content: "Review `fix/claude-insight-fences`, write under `tmp/`, see `acme/widgets`.",
      onOpenFile() {},
    }));
    expect(html).toContain("<code>fix/claude-insight-fences</code>");
    expect(html).toContain("<code>tmp/</code>");
    expect(html).toContain("<code>acme/widgets</code>");
    expect(html).not.toContain("file-chip");
  });

  it("reads a line suffix and any extension inside a path, but not hosts, versions or product names", () => {
    const html = renderToStaticMarkup(createElement(MarkdownBody, {
      content: "Fix `src/parser.zig:42`, not `docs.rs/serde`, `v1.2.3`, `Node.js` or `README`.",
      onOpenFile() {},
    }));
    expect(html).toContain('title="src/parser.zig:42"');
    expect(html).toContain('parser.zig<span class="file-chip-line">:42</span>');
    expect(html).toContain("<code>docs.rs/serde</code>");
    expect(html).toContain("<code>v1.2.3</code>");
    expect(html).toContain("<code>Node.js</code>");
    expect(html).toContain("<code>README</code>");
  });

  it("keeps ordinary inline code, italics, and a bold-only line as a heading", () => {
    const html = renderToStaticMarkup(createElement(MarkdownBody, {
      content: "**What you get**\n\nA `3/16` badge and *optional* ~~old~~ text.",
    }));
    expect(html).toContain('class="md-h md-h-bold" dir="auto">What you get</h4>');
    expect(html).toContain("<code>3/16</code>");
    expect(html).not.toContain("file-chip");
    expect(html).toContain("<em>optional</em>");
    expect(html).toContain("<s>old</s>");
  });

  it("does not italicize snake_case identifiers or spaced asterisks", () => {
    const html = renderToStaticMarkup(createElement(MarkdownBody, {
      content: "some_variable_name and 2 * 3 * 4 and _italic_ here.",
    }));
    expect(html).toContain("some_variable_name");
    expect(html).not.toContain("<em>variable</em>");
    expect(html).toContain("2 * 3 * 4");
    expect(html).not.toContain("<em> 3 </em>");
    expect(html).toContain("<em>italic</em>");
  });

  it("renders numbered lists with a hanging number, not a run-on line", () => {
    const html = renderToStaticMarkup(createElement(MarkdownBody, {
      content: "1. First item\n2. Second item with `github-stacks.ts`\n3. Third",
    }));
    expect(html).toContain('<ol class="md-list" dir="auto" start="1">');
    expect(html.match(/<li>/g)).toHaveLength(3);
    expect(html).toContain("First item");
    expect(html).toContain("Third");
  });

  it("renders task lists without treating the box as prose", () => {
    const html = renderToStaticMarkup(createElement(MarkdownBody, {
      content: "- [x] Done item\n- [ ] Open item",
    }));
    expect(html).toContain('class="md-task is-done"');
    expect(html).toContain('class="md-task"');
    expect(html).toContain("Done item");
    expect(html).toContain("Open item");
    // Only for copying: neither drawn nor read out.
    const hidden = /<span aria-hidden="true" dir="ltr" style="font-size:0;white-space:pre">(\[[x ]\] )<\/span>/g;
    expect(Array.from(html.matchAll(hidden), (match) => match[1])).toEqual(["[x] ", "[ ] "]);
    expect(html.replace(hidden, "")).not.toMatch(/\[[x ]\]/);
  });
  it("starts each block on the side its words read from, and keeps code left to right", () => {
    const html = renderToStaticMarkup(createElement(MarkdownBody, {
      content: "Hello\n\n`a.ts` \u0645\u0631\u062d\u0628\u0627\n\n- \u0645\u0631\u062d\u0628\u0627\n\n- Two\n\n> \u05e9\u05dc\u05d5\u05dd\n\n```ts\nconst a = 1;\n```",
    }));
    expect(html).toContain('<p class="md-p" dir="auto">Hello</p>');
    expect(html).toContain('<p class="md-p" dir="rtl"><code');
    expect(html).toContain('<ul class="md-list" dir="rtl">');
    expect(html).toContain('<p class="md-p" dir="auto">Two</p>');
    expect(html).toContain('<blockquote class="md-quote" dir="rtl">');
    expect(html).toContain('<pre class="msg-code" dir="ltr"');
  });
});
