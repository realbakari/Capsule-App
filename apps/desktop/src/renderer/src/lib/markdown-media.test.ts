import { describe, expect, it } from "vitest";
import { htmlPreviewDocument, mockupTheme } from "./markdown-media";

describe("a mockup's page", () => {
  it("has no network, no scripts and no connection hints", () => {
    const page = htmlPreviewDocument('<!doctype html><link rel="preconnect" href="https://example.test"><p>Hi</p>', false);
    expect(page).toContain("default-src 'none'");
    expect(page).toContain("script-src 'none'");
    expect(page).not.toContain("example.test");
    expect(page).toContain("<p>Hi</p>");
  });

  it("keeps links in a still page from going anywhere", () => {
    const html = `<a class="x" href="https://example.test/a">One</a><a href=index.html>Two</a><p title="href=1">Three</p>`;
    expect(htmlPreviewDocument(html, false)).toContain('<a class="x">One</a><a>Two</a><p title="href=1">Three</p>');
    expect(htmlPreviewDocument(html, true)).toContain(html);
  });

  it("takes the reader's colours only when it asks for them", () => {
    const token = (name: string) => `#1${name.length}`;
    expect(mockupTheme("<p style='color:#000'>Hi</p>", true, token)).toBe("");
    const themed = mockupTheme("<p style='color:var(--muted)'>Hi</p>", true, token);
    expect(themed).toContain("color-scheme:dark");
    expect(themed).toContain("--background:#14");
    expect(mockupTheme("var(--muted)", true, () => "red}</style><script>")).not.toContain("<script>");
  });
});
