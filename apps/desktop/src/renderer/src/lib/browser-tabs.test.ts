import { expect, it } from "vitest";
import { TabNavigations } from "./browser-tabs";

it("keeps B's address when the reader moves on to C before B has loaded", () => {
  const pages = new TabNavigations();
  pages.request("b", "https://b.test/");
  pages.request("c", "https://c.test/");
  pages.started("https://b.test/", "c");
  expect(pages.committed("c")).toBe("b");
  expect(pages.owner("c")).toBe("b");
  pages.started("https://c.test/", "c");
  // C has begun, but B's page is still the one that can report a title.
  expect(pages.owner("c")).toBe("b");
  expect(pages.committed("c")).toBe("c");
});

it("gives a navigation nobody asked for, and a page it saw nothing about, to the front tab", () => {
  const pages = new TabNavigations();
  expect(pages.committed("a")).toBe("a");
  pages.started("https://link.test/", "a");
  expect(pages.committed("a")).toBe("a");
  pages.request("b", "https://b.test/");
  pages.reset();
  pages.started("https://b.test/", "a");
  expect(pages.committed("a")).toBe("a");
});
