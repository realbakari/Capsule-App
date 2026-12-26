import { describe, expect, it } from "vitest";

import { toHtml } from "./build-policy-pages.mjs";

describe("the policy pages' Markdown", () => {
  it("shows HTML as text rather than trusting it", () => {
    // These are our own files, but a converter that emits whatever it is handed
    // is one edit away from being a hole.
    expect(toHtml("<script>alert(1)</script>")).toBe("<p>&lt;script&gt;alert(1)&lt;/script&gt;</p>");
    expect(toHtml("a & b < c")).toBe("<p>a &amp; b &lt; c</p>");
  });

  it("puts each heading one level down", () => {
    expect(toHtml("## Privacy")).toBe("<h3>Privacy</h3>");
    expect(toHtml("###### Note")).toBe("<h6>Note</h6>");
  });

  it("joins wrapped lines, and keeps tables and code compact", () => {
    expect(toHtml("one\ntwo\n\nthree")).toBe("<p>one two</p>\n<p>three</p>");
    expect(toHtml("- one line\n  continues here\n- second")).toBe("<ul>\n<li>one line continues here</li>\n<li>second</li>\n</ul>");
    expect(toHtml("| A |\n|---|\n| 1 |\n\n```bash\na < b\n```")).toBe(
      "<table><thead><tr><th>A</th></tr></thead><tbody><tr><td>1</td></tr></tbody></table>\n<pre><code>a &lt; b</code></pre>",
    );
  });

  it("opens an external link in a new tab and points a repo link at GitHub", () => {
    expect(toHtml("[docs](https://example.com)")).toBe('<p><a href="https://example.com" target="_blank" rel="noreferrer">docs</a></p>');
    expect(toHtml("<https://example.com/x>")).toBe('<p><a href="https://example.com/x" target="_blank" rel="noreferrer">https://example.com/x</a></p>');
    expect(toHtml("[licence](LICENSE)")).toBe('<p><a href="https://github.com/realbakari/Capsule-App/blob/main/LICENSE">licence</a></p>');
  });

  it("does not linkify something that is not a URL", () => {
    expect(toHtml("[x](javascript:alert(1))")).toBe("<p>[x](javascript:alert(1))</p>");
  });
});
