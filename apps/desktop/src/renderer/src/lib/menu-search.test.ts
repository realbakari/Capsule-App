import { expect, it } from "vitest";
import { matchesSearch } from "./menu-search";

it("finds what was typed whatever its case, accents, quotes or joins", () => {
  for (const [text, query] of [["Café menu", "cafe"], ["The project’s check", "project's"], ["fix/login-page", "Fix login"], ["Anything", " "]] as const) expect(matchesSearch(text, query), query).toBe(true);
  expect(matchesSearch("Café menu", "coffee")).toBe(false);
});
