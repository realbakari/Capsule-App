/** A list item, or a line that belongs to whatever came before the blank line. */
const CONTINUES = /^(?:\s|[-*+](?:\s|$)|\d{1,9}[.)](?:\s|$))/;
/** The start of a numbered item, on the line being written. */
const NUMBER = /^\d{1,9}$/;

/** What a line opens that a blank line does not close, as a test for the line that does. */
function opens(line: string): ((line: string) => boolean) | undefined {
  const text = line.trim();
  const fence = /^(`{3,}|~{3,})(.*)$/.exec(text);
  if (fence && !(fence[1]![0] === "`" && fence[2]!.includes("`"))) {
    const marker = fence[1]!;
    return (next) => new RegExp(`^\\${marker[0]}{${marker.length},}$`).test(next.trim());
  }
  if (text.startsWith("$$")) return /\$\$.*\$\$/.test(text) ? undefined : (next) => next.trimEnd().endsWith("$$");
  if (text.startsWith("<!--")) return text.includes("-->") ? undefined : (next) => next.includes("-->");
  const raw = /^<(pre|script|style|textarea)\b/i.exec(text)?.[1]?.toLowerCase();
  if (raw) return text.toLowerCase().includes(`</${raw}>`) ? undefined : (next) => next.toLowerCase().includes(`</${raw}>`);
  return undefined;
}

/**
 * Cuts Markdown that is still being written into blocks that no longer change
 * and one last block that may. It cuts only where a blank line surely ends
 * what came before, so each part reads the same alone as it does in the whole.
 */
export function markdownBlocks(text: string): string[] {
  return cut(text).blocks;
}

/** A line that so far only opens a list, a heading, a quote, a rule or a table. */
const ONLY_A_MARK = /^\s*(?:[-*+]|\d{1,9}[.)]|#{1,6}|>|[-*_=]{2,}|\|[\s:|-]*)\s*$/;

/**
 * The same, without the line being written while it could still read as
 * something else: a lone dash turns the sentence above it into a heading, and
 * a table's first row is plain text until its next one.
 */
export function streamingBlocks(text: string): string[] {
  const { blocks, open } = cut(text);
  if (open) return blocks;
  const lines = blocks.at(-1)!.split("\n");
  if (ONLY_A_MARK.test(lines.at(-1)!)) lines.pop();
  if (lines.at(-1)?.startsWith("|") && !lines.at(-2)?.startsWith("|")) lines.pop();
  return [...blocks.slice(0, -1), closeLast(lines.join("\n"))];
}

/** Ends what the last paragraph has begun, so its marks and a link's address never show and then vanish. */
function closeLast(text: string): string {
  const start = text.lastIndexOf("\n\n") + 1;
  const paragraph = text.slice(start);
  const plain = paragraph.replace(/(`+)[^`]+\1(?!`)/g, "").replace(/(?<![^\s(])\*\*(?=[^\s*])[^]*?[^\s*]\*\*(?!\*)/g, "");
  if (/(?<!`)`(?!`)[^`]+$/.test(plain)) return `${text}\``;
  if (/\]\([^()\s]*$/.test(plain)) return closeLast(text.replace(/!?\[([^[\]]*)\]\([^()\s]*$/, "$1"));
  return /(?<![^\s(])\*\*(?=[^\s*/])/.test(plain) ? `${text.replace(/\*$/, "").trimEnd()}**` : text.replace(/(?<![^\s(])(?:\*{1,2}|`)$/, "");
}

function cut(text: string): { blocks: string[]; open: boolean } {
  const lines = text.split("\n");
  const blocks: string[] = [];
  let start = 0;
  let closes: ((line: string) => boolean) | undefined;
  let blank = false;
  for (const [index, line] of lines.entries()) {
    if (closes) { if (closes(line)) closes = undefined; continue; }
    if (!line.trim()) { blank = true; continue; }
    if (blank && !CONTINUES.test(line) && !(index === lines.length - 1 && NUMBER.test(line))) {
      blocks.push(lines.slice(start, index).join("\n"));
      start = index;
    }
    blank = false;
    closes = opens(line);
  }
  blocks.push(lines.slice(start).join("\n"));
  return { blocks, open: Boolean(closes) };
}
