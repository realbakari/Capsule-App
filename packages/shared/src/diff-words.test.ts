import { describe, expect, it } from "vitest";
import { changedWords } from "./diff-words.js";

const read = (text: string, ranges: { start: number; end: number }[]) => ranges.map(({ start, end }) => text.slice(start, end));
const compare = (before: string, after: string) => {
  const words = changedWords(before, after);
  return { before: read(before, words.before), after: read(after, words.after) };
};

describe("changedWords", () => {
  it("names only the words that differ, on each side", () => {
    expect(compare("const tax = subtotal * 0.2;", "const tax = total * 0.2;")).toEqual({ before: ["subtotal"], after: ["total"] });
    expect(compare("sum + item.price, 0", "sum + item.price * item.quantity, 0")).toEqual({ before: [], after: ["* item.quantity"] });
  });

  it("keeps words whole and joins neighbours into one stretch", () => {
    expect(compare("return reduce(items, start)", "return reducer(items, start)")).toEqual({ before: ["reduce"], after: ["reducer"] });
    expect(compare("the old long name stays here", "the brand new name stays here")).toEqual({ before: ["old long"], after: ["brand new"] });
    expect(compare("const tax = subtotal * 0.2;", "const tax = subtotal * rates.standard;")).toEqual({ before: ["0.2"], after: ["rates.standard"] });
  });

  it("says nothing about lines that share too little to compare, or are the same", () => {
    expect(compare("import { round } from './round';", "return subtotal + tax;")).toEqual({ before: [], after: [] });
    expect(compare("same", "same")).toEqual({ before: [], after: [] });
    expect(compare("", "added")).toEqual({ before: [], after: [] });
  });

  it("shows an indent that changed", () => {
    expect(compare("  return total;", "    return total;")).toEqual({ before: ["  "], after: ["    "] });
  });

  it("counts letters outside ASCII as words", () => {
    expect(compare("title = 'Größe'", "title = 'Länge'")).toEqual({ before: ["Größe"], after: ["Länge"] });
  });

  it("stays quick on a very long line, and still marks the part that moved", () => {
    const words = Array.from({ length: 4000 }, (_, index) => `w${index}`);
    const before = words.join(" "), after = [...words.slice(0, 2000), "new", ...words.slice(2001)].join(" ");
    const started = performance.now();
    expect(compare(before, after)).toEqual({ before: ["w2000"], after: ["new"] });
    const shuffled = [...words.slice(0, 3000), ...words.slice(3000).reverse()].join(" ");
    expect(compare(before, shuffled).after).toHaveLength(1);
    expect(performance.now() - started).toBeLessThan(500);
  });
});
