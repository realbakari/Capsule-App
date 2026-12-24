import { expect, it } from "vitest";
import { pastesAsText } from "./paste-kind";

it("pastes the words when a document adds a picture of them", () => {
  expect(pastesAsText("Name\tTotal\nTea\t4")).toBe(true);
  expect(pastesAsText("One cell")).toBe(true);
});

it("still attaches a copied image that brings only its address or name", () => {
  for (const text of ["", "  ", "https://example.test/a.png", "file:///tmp/a.png", "Screenshot 2026-12-23.png"]) expect(pastesAsText(text)).toBe(false);
});
