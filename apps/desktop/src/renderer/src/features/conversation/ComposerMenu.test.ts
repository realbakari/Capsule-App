import { describe, expect, it } from "vitest";
import { detectTrigger, matchesSpaced, spacedMention } from "./ComposerMenu";

describe("detectTrigger", () => {
  it("opens slash commands at the start of a line", () => {
    expect(detectTrigger("/pl", 3)).toEqual({ kind: "slash", query: "pl", start: 0 });
    expect(detectTrigger("see /pl", 7)).toBeUndefined();
  });

  it("opens file and skill mentions after whitespace", () => {
    expect(detectTrigger("look @src", 9)).toEqual({ kind: "file", query: "src", start: 5 });
    expect(detectTrigger("use $review", 11)).toEqual({ kind: "skill", query: "review", start: 4 });
  });

  it("opens file mentions after an opening bracket or quote, not inside a word", () => {
    expect(detectTrigger("see (@src", 9)).toEqual({ kind: "file", query: "src", start: 5 });
    expect(detectTrigger("edit \"@app", 10)).toEqual({ kind: "file", query: "app", start: 6 });
    expect(detectTrigger("[@lib", 5)).toEqual({ kind: "file", query: "lib", start: 1 });
    for (const mark of ["\u201c", "\u2018"]) {
      expect(detectTrigger(`edit ${mark}@app`, 10), mark).toEqual({ kind: "file", query: "app", start: 6 });
      expect(spacedMention(`edit ${mark}@Release no`, 17), mark).toEqual({ kind: "file", query: "Release no", start: 6 });
    }
    expect(detectTrigger("mail me@host", 12)).toBeUndefined();
    expect(detectTrigger("it\u2019@s", 5)).toBeUndefined();
  });

  it("leaves a pasted path alone, wherever the caret is in it", () => {
    const path = "/Users/me/app.log";
    expect(detectTrigger(path, path.length)).toBeUndefined();
    expect(detectTrigger(path, 3)).toBeUndefined();
    expect(detectTrigger(`look\n${path}`, 8)).toBeUndefined();
    expect(detectTrigger("/", 1)).toEqual({ kind: "slash", query: "", start: 0 });
  });

  it("reads an amount of money as money, not a skill", () => {
    for (const amount of ["$5", "$10k", "$1,200.50", "$.50", "($5)"]) expect(detectTrigger(`costs ${amount}`, 6 + amount.length)).toBeUndefined();
    for (const price of ["$3/$15", "$3/1M", "$10-$20", "$10–20k", "$5/mo", "$3/$15/month", "$5/mo.", "$1.50/MTok", "$10+"])
      for (let end = 2; end <= price.length; end += 1) expect(detectTrigger(`at ${price}`, 3 + end), price.slice(0, end)).toBeUndefined();
    expect(detectTrigger("use $3d-model", 13)).toEqual({ kind: "skill", query: "3d-model", start: 4 });
    expect(detectTrigger("use $5-whys", 11)).toEqual({ kind: "skill", query: "5-whys", start: 4 });
  });
});

describe("a file name with spaces after @", () => {
  const files = [{ path: "docs/Release notes.md" }, { path: "README.md" }];
  it("is one name while it is being typed", () => {
    expect(spacedMention("see @Release no", 15)).toEqual({ kind: "file", query: "Release no", start: 4 });
    expect(spacedMention("see @Release ", 13)).toEqual({ kind: "file", query: "Release ", start: 4 });
  });
  it("ends at a new line, another mention, a command or a very long run of words", () => {
    for (const text of ["@Release\nnotes", "@one two @", "mail me@host now", "@ alone", `@one ${"word ".repeat(30)}`]) expect(spacedMention(text, text.length)).toBeUndefined();
    expect(spacedMention("@Release", 8)).toBeUndefined();
  });
  it("matches only files that carry the words as typed", () => {
    expect(files.filter((file) => matchesSpaced(file.path, "release no"))).toEqual([files[0]]);
    expect(files.filter((file) => matchesSpaced(file.path, "README please check"))).toEqual([]);
    expect(files.filter((file) => matchesSpaced(file.path, "README "))).toEqual([]);
  });
  it("finds a path written from the folder or the root", () => {
    for (const lead of ["./", "../", "/", "../../", "./../"]) expect(files.filter((file) => matchesSpaced(file.path, `${lead}docs/Release n`)), lead).toEqual([files[0]]);
    expect(files.filter((file) => matchesSpaced(file.path, "/ "))).toEqual([]);
  });
});
