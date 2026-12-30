import { describe, expect, it } from "vitest";

import { applyAppearance, applyStoredTheme } from "./appearance";

/*
 * These touch the document, which the node environment does not have. A
 * stand-in is enough: the behaviour under test is which attributes end up on
 * the root element.
 */
function stubDocument() {
  const root = { dataset: {} as Record<string, string>, style: {} as Record<string, string> };
  (globalThis as { document?: unknown }).document = { documentElement: root };
  (globalThis as { window?: unknown }).window = {
    matchMedia: () => ({ matches: true, addEventListener: () => {} }),
    localStorage: undefined,
  };
  (globalThis as { localStorage?: unknown }).localStorage = {
    getItem: () => null,
    setItem: () => {},
  };
  return root;
}

describe("the theme", () => {
  it("follows the chosen one once settings arrive", () => {
    const root = stubDocument();
    applyStoredTheme();
    expect(root.dataset.theme).toBe("system");
    applyAppearance({ appearanceTheme: "light" } as never);
    expect(root.dataset.theme).toBe("light");
  });
});
