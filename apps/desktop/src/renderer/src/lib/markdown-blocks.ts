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
  return blocks;
}
