import { it, expect } from "vitest";
import { userGuides } from "./user-guides.mjs";

it("publishes the user guides with working destinations and section links", async () => {
  const guides = await userGuides();
  const pages = new Map(guides.map(guide => [guide.href, guide]));
  for (const guide of guides) {
    expect(guide.description, guide.href).toMatch(/^.{20,90}\.$/);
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
