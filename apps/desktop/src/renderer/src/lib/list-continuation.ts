/*
 * A new line inside a list keeps the list going, the way an editor does. On an
 * item with nothing in it, the new line ends the list instead.
 */
export interface LineEdit { start: number; end: number; text: string }

const ITEM = /^(\s*)(?:([-*+])|(\d{1,4})([.)]))(\s+)(\[[ xX]\]\s+)?/;

export function continueList(value: string, start: number, end = start): LineEdit | undefined {
  const lineStart = value.lastIndexOf("\n", start - 1) + 1;
  const line = value.slice(lineStart, start);
  const match = ITEM.exec(line);
  if (!match) return undefined;
  // Inside a fence a dash is code, not a list.
  if ((value.slice(0, lineStart).match(/^\s*(?:```|~~~)/gm)?.length ?? 0) % 2) return undefined;
  const lineEnd = value.indexOf("\n", start);
  const rest = value.slice(end, lineEnd < 0 ? undefined : Math.max(end, lineEnd));
  if (!line.slice(match[0].length).trim() && !rest.trim()) return { start: lineStart, end, text: "" };
  const [, indent = "", bullet, number, mark, gap = " ", task] = match;
  return { start, end, text: `\n${indent}${bullet ?? `${Number(number) + 1}${mark}`}${gap}${task ? "[ ] " : ""}` };
}
