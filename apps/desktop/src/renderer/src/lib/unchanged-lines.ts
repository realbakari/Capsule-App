import type { DiffHunk, DiffLine } from "@capsule/shared";

/** Lines brought in at a time. */
export const UNCHANGED_STEP = 20;
/** What Git shows around a change, so fewer than this after the last one means the file ends there. */
const CONTEXT = 3;

/** Lines left out above each hunk, then below the last: there the patch says only that there may be some. */
export function hiddenLines(hunks: readonly DiffHunk[]): Array<number | "some"> {
  const above = hunks.map(({ lines: [first] }, index) => first?.kind === "context" ? first.newLine! - 1 - (hunks[index - 1]?.lines.findLast((line) => line.newLine)?.newLine ?? 0) : 0);
  const end = hunks.at(-1)?.lines.slice(-CONTEXT) ?? [];
  return [...above, end.length === CONTEXT && end.every((line) => line.kind === "context" && !line.noNewline) ? "some" : 0];
}

/**
 * The hunks with `asked` more lines above each and below the last, taken from
 * the same file's diff read with every line. The added ones are in `extra`.
 */
export function withUnchanged(hunks: readonly DiffHunk[], whole: readonly DiffLine[], asked: ReadonlyMap<number, number>): { hunks: DiffHunk[]; extra: ReadonlySet<DiffLine>; hidden: number[] } {
  const extra = new Set<DiffLine>();
  const hidden: number[] = [];
  const take = (index: number, lines: readonly DiffLine[], end: "above" | "below") => {
    const count = Math.min(lines.length, asked.get(index) ?? 0);
    const shown = end === "above" ? lines.slice(lines.length - count) : lines.slice(0, count);
    for (const line of shown) extra.add(line);
    hidden.push(lines.length - count);
    return shown;
  };
  let from = 0;
  const grown = hunks.map((hunk, index) => {
    const [first] = hunk.lines;
    const at = whole.findIndex((line) => line.oldLine === first?.oldLine && line.newLine === first?.newLine);
    const above = take(index, whole.slice(from, at), "above");
    from = at + hunk.lines.length;
    // Git's heading names what is above the hunk it printed, which may now be on screen.
    return { ...hunk, ...(above.length ? { header: "" } : {}), lines: [...above, ...hunk.lines] };
  });
  grown.at(-1)?.lines.push(...take(hunks.length, whole.slice(from), "below"));
  return { hunks: grown, extra, hidden };
}
