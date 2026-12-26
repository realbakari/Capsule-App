import { describe, expect, it } from "vitest";
import { findTerm, foldText, matchesTerms, searchTerms } from "./search-text.js";

describe("search text", () => {
  it("finds words in any order, whatever their case and accents", () => {
    expect(matchesTerms("Fix login redirect", searchTerms("redirect fix"))).toBe(true);
    expect(matchesTerms("Fix login redirect", searchTerms("redirect logout"))).toBe(false);
    expect(matchesTerms("À l'École", searchTerms("école"))).toBe(true);
    expect(matchesTerms("Cafe\u0301 menu", searchTerms("CAFÉ"))).toBe(true);
    // Not an accent: these are different letters.
    expect(matchesTerms("がく", searchTerms("かく"))).toBe(false);
  });

  it("keeps a quoted phrase together, even before its closing quote", () => {
    expect(searchTerms('"login redirect" fix')).toEqual(["login redirect", "fix"]);
    expect(matchesTerms("redirect after login", searchTerms('"login redirect"'))).toBe(false);
    expect(matchesTerms("The login redirect", searchTerms("“login redi"))).toBe(true);
    expect(searchTerms('  "" ')).toEqual([]);
  });

  it("points at the match in the original text", () => {
    const at = (text: string, term: string) => { const found = findTerm(text, foldText(term))!; return text.slice(found.start, found.end); };
    expect(at("Visite de l'École demain", "ecole")).toBe("École");
    expect(at("Ouvrir le cafe\u0301 demain", "café")).toBe("cafe\u0301");
    expect(at("a cafe\u0301 and a door", "door")).toBe("door");
    expect(findTerm("nothing here", "door")).toBeUndefined();
  });
});
