import { it, expect } from "vitest";
import { userGuides } from "./user-guides.mjs";

it("publishes the user guides with working destinations and section links", async () => {
  const guides = await userGuides();
  const pages = new Map(guides.map(guide => [guide.href, guide]));
  for (const guide of guides) {
    expect(guide.description, guide.href).toMatch(/^.{20,90}\.$/);
    expect(guide.result.description, guide.href).toMatch(/^.{90,160}\.$/);
    expect(guide.search.some(section => section.text.length > 0)).toBe(true);
    for (const [, href] of guide.html.matchAll(/href="([^"]+)"/g)) {
      if (/^https?:|^mailto:|^\/privacy$|^\/#download$/.test(href)) continue;
      const [slug, id] = href.split("#");
      const target = pages.get(slug || guide.href);
      expect(target, guide.href + " links to " + href).toBeDefined();
      if (id) expect(target.html.includes('id="' + id + '"'), href).toBe(true);
    }
  }
});

it("draws a guide's own parts, and copies it as plain Markdown", async () => {
  const guides = await userGuides(), all = guides.map((guide) => guide.html).join("\n");
  // Whatever is not understood would show as its own source.
  expect(all).not.toMatch(/\[!(?:NOTE|TIP|WARNING)\]|&lt;!--|title=&quot;/u);
  const asking = guides.find((guide) => guide.href === "/docs/asking");
  expect(asking.html).toMatch(/class="guide-ask"[^>]*data-title="Vague"/u);
  expect(guides.flatMap((guide) => guide.parts).filter((part) => part.figure).length).toBeGreaterThan(10);
  for (const guide of guides) {
    expect(guide.markdown, guide.href).toMatch(/^# .+/u);
    expect(guide.markdown, guide.href).not.toMatch(/<!-- figure|\]\((?:\.\/)?[\w-]+\.md/u);
  }
});
