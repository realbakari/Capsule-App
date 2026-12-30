import { expect, it } from "vitest";
import { asDraft, joinDrafts, outgoing, ownWords, quotePart, readQuotes, splitQuotes } from "./quotes.js";

it("quotes every line and keeps paragraph breaks", () => {
  expect(quotePart("Use SQLite.\r\n\r\nIt is one file.\n\n")).toBe("> Use SQLite.\n>\n> It is one file.\n\n");
});

it("reads parts and their comments back, and leaves the message as it was", () => {
  const head = quotePart("Use SQLite.\n\nIt is one file.") + quotePart("Round last", "Round first");
  const message = `${head}Do both.\n\n> not at the head\n\n`;
  expect(splitQuotes(message)).toMatchObject({ head, text: "Do both.\n\n> not at the head\n\n", quotes: [{ text: "Use SQLite.\n\nIt is one file." }, { text: "Round last", comment: "Round first" }] });
  expect(splitQuotes(message).quotes.map((quote) => quote.raw).join("")).toBe(head);
});

it("does not take a line still being typed for a quote, and reads one that ends a sent message", () => {
  expect(splitQuotes("> half a thought").quotes).toEqual([]);
  expect(readQuotes("> Round last\n\nComment: Round first")).toMatchObject({ text: "", quotes: [{ text: "Round last", comment: "Round first" }] });
  expect(readQuotes("Nothing quoted\n")).toEqual({ quotes: [], text: "Nothing quoted\n" });
});

it("names a message by what the person wrote", () => {
  expect(ownWords(`${quotePart("Round last")}Why not first?`)).toBe("Why not first?");
  expect(ownWords(quotePart("Round last", "Round first").trim())).toBe("Round first");
  expect(ownWords("> as I wrote it")).toBe("as I wrote it");
});

it("puts a command ahead of what was quoted, where it still runs", () => {
  expect(outgoing(`${quotePart("Round last")}/review src `)).toBe("/review src\n\n> Round last");
  expect(outgoing(`${quotePart("Round last")}Why? `)).toBe("> Round last\n\nWhy?");
  expect(outgoing(" /review src ")).toBe("/review src");
});

it("brings a sent message back as the draft it was", () => {
  for (const draft of [quotePart("Round last", "Round first"), quotePart("Round last"), `${quotePart("Round last")}/review src`, "Nothing quoted"]) {
    expect(asDraft(outgoing(draft))).toBe(draft);
  }
  expect(readQuotes("/review src\n\n> Round last\n\nand more").quotes).toEqual([]);
});

it("joins drafts with every quote above the words, once", () => {
  const first = quotePart("Round last"), second = quotePart("Use SQLite", "Why?");
  expect(joinDrafts(`${first}Do both `, second)).toBe(`${first}${second}Do both `);
  expect(joinDrafts(`${first}Do both`, first)).toBe(`${first}Do both`);
  expect(joinDrafts(quotePart("One\nRound last"), first)).toBe(quotePart("One\nRound last") + first);
  expect(joinDrafts(`${first}Do both`, `${second}And this`)).toBe(`${first}${second}Do both\n\nAnd this`);
  expect(joinDrafts("", "And this")).toBe("And this");
});
