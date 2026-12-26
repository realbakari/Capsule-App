import type { DiffHunk } from "@capsule/shared";

/** Where a hunk is, in words: the new file's lines, or the old file's when nothing of it is left. */
export function hunkPlace(hunk: DiffHunk): string {
  const kept = hunk.lines.flatMap((line) => line.newLine ? [line.newLine] : []);
  const lines = kept.length ? kept : hunk.lines.flatMap((line) => line.oldLine ? [line.oldLine] : []);
  const first = lines[0];
  const last = lines.at(-1);
  if (first === undefined || last === undefined) return "";
  return first === last ? `Line ${first}` : `Lines ${first}–${last}`;
}

/** What Git printed after the range, usually the function the hunk is in. */
export function hunkSection(hunk: DiffHunk): string {
  return hunk.header.replace(/^@@+ .*? @@+/, "").trim();
}
