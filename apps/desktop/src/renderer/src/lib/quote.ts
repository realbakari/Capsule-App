import { plainText } from "./spoken-text";

const WORD_END = /[\p{L}\p{M}\p{N}_'’-]+$/u;
const WORD_START = /^[\p{L}\p{M}\p{N}_'’-]+/u;

/** The picked text with a word cut at either end made whole from the text around it. */
export function wholeWords(before: string, picked: string, after: string): string {
  const head = WORD_START.test(picked) ? WORD_END.exec(before)?.[0] ?? "" : "";
  const tail = WORD_END.test(picked) ? WORD_START.exec(after)?.[0] ?? "" : "";
  return head + picked + tail;
}

const TABLE_RULE = /^[ \t]*\|?[ \t:|-]*-{3,}[ \t:|-]*$/;

/** A quoted part as its block shows it: plain words, line by line, with a table's rule left out. */
export function quoteLines(text: string): string[] {
  return plainText(text).split("\n").filter((line) => !TABLE_RULE.test(line));
}
