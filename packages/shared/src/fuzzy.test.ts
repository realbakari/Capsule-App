import { describe, expect, it } from "vitest";
import { editDistance, fuzzyScore, nearMiss } from "./fuzzy.js";

describe("fuzzyScore", () => {
  it("matches a subsequence in order and rejects anything else", () => {
    expect(fuzzyScore("ncv", "New conversation")).toBeDefined();
    expect(fuzzyScore("vcn", "New conversation")).toBeUndefined();
    expect(fuzzyScore("xyz", "New conversation")).toBeUndefined();
    expect(fuzzyScore("a much longer query", "short")).toBeUndefined();
  });

  it("needs the first character on a word start", () => {
    expect(fuzzyScore("rst", "Pin conversation")).toBeUndefined();
    expect(fuzzyScore("ogin", "Fix login")).toBeUndefined();
    expect(fuzzyScore("lgn", "Fix login")?.positions).toEqual([4, 6, 8]);
  });

  it("ignores case and whitespace in the query", () => {
    expect(fuzzyScore("NEW CONV", "New conversation")?.positions).toEqual([0, 1, 2, 4, 5, 6, 7]);
  });

  it("highlights word starts rather than the leftmost letters", () => {
    expect(fuzzyScore("nc", "New conversation")?.positions).toEqual([0, 4]);
    expect(fuzzyScore("gtf", "Go to file")?.positions).toEqual([0, 3, 6]);
    expect(fuzzyScore("ct", "Copy path to clipboard")?.positions).toEqual([0, 10]);
  });

  it("treats camelCase and path separators as word starts", () => {
    expect(fuzzyScore("ts", "threadState.ts")?.positions).toEqual([0, 6]);
    expect(fuzzyScore("rv", "src/review/view.tsx")?.positions).toEqual([4, 11]);
  });

  it("an empty query matches everything with no highlight", () => {
    expect(fuzzyScore("  ", "Anything")).toEqual({ score: 0, positions: [] });
  });
});

describe("near misses", () => {
  it("counts a swapped, missing, extra or wrong letter, including in a half-typed word", () => {
    expect(editDistance("convresation", "conversation")).toBe(1);
    expect(nearMiss("setings", "Open settings")).toBe(true);
    expect(nearMiss("convrs", "New conversation")).toBe(true);
    expect(nearMiss("teme", "Dark theme")).toBe(true);
  });

  it("asks short words to be exact and refuses far misses", () => {
    expect(nearMiss("thm", "Dark theme")).toBe(false);
    expect(nearMiss("banana", "Dark theme")).toBe(false);
  });
});

it("finds a curly apostrophe by a straight one, and the other way round", () => {
  expect(fuzzyScore("don't", "Don’t ask again")?.positions).toEqual([0, 1, 2, 3, 4]);
  expect(fuzzyScore("don’t", "Don't ask again")).toBeDefined();
});

it("keeps positions on the text when a letter's small form is longer", () => {
  expect(fuzzyScore("ist", "İstanbul")?.positions).toEqual([0, 1, 2]);
  expect(fuzzyScore("İst", "İstanbul")?.positions).toEqual([0, 1, 2]);
  expect(fuzzyScore("p", "İstanbul plan")?.positions).toEqual([9]);
});
