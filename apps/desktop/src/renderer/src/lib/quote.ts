/** Selected reply text as a Markdown quote, one `>` per line, trailing blanks dropped. */
export function quoteMarkdown(text: string): string {
  const lines = text.replace(/\r\n?/g, "\n").replace(/\s+$/, "").split("\n");
  return lines.map((line) => (line.trim() ? `> ${line}` : ">")).join("\n");
}

const WORD_END = /[\p{L}\p{M}\p{N}_'’-]+$/u;
const WORD_START = /^[\p{L}\p{M}\p{N}_'’-]+/u;

/** The picked text with a word cut at either end made whole from the text around it. */
export function wholeWords(before: string, picked: string, after: string): string {
  const head = WORD_START.test(picked) ? WORD_END.exec(before)?.[0] ?? "" : "";
  const tail = WORD_END.test(picked) ? WORD_START.exec(after)?.[0] ?? "" : "";
  return head + picked + tail;
}
