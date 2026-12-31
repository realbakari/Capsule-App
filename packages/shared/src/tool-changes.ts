import { isDisplayPath, record } from "./values.js";

/** What one step did to one file, as the agent reported it. */
export interface ToolFileChange {
  path: string;
  /** Lines added and removed, counted before anything was shortened. */
  added: number;
  removed: number;
  status?: "added" | "deleted";
  /** Unified hunks without file headers, in pieces: a saved event keeps at most 2 KB of any one string. */
  patch?: string[];
  /** The patch holds only the start of the change. */
  cut?: boolean;
}

const PIECE = 2000;
/** Shared by every file of one step, so a saved event keeps room for the rest of its facts. */
const PATCH_BUDGET = 5600;
const MAX_FILES = 12;
const CONTEXT = 3;
/** Beyond this many changed lines the stretch is shown as replaced whole, since the search costs their square. */
const MAX_EDITS = 1500;

const linesOf = (text: string) => text === "" ? [] : text.replace(/\n$/u, "").split("\n");

/** The change between two versions of a file, for agents that send the texts rather than a patch. */
export function changeBetween(path: string, before: string, after: string): ToolFileChange {
  const from = linesOf(before);
  const to = linesOf(after);
  let start = 0;
  while (start < from.length && start < to.length && from[start] === to[start]) start++;
  let end = 0;
  while (end < from.length - start && end < to.length - start && from[from.length - 1 - end] === to[to.length - 1 - end]) end++;
  const old = from.slice(start, from.length - end);
  const next = to.slice(start, to.length - end);
  const first = Math.max(0, start - CONTEXT);
  const lines = [
    ...from.slice(first, start).map((line) => ` ${line}`),
    ...compare(old, next),
    ...from.slice(from.length - end, from.length - end + CONTEXT).map((line) => ` ${line}`),
  ];
  return changeFromHunks(path, hunksOf(lines, from.length ? first + 1 : 0, to.length ? first + 1 : 0), before === "" && after !== "" ? "added" : undefined);
}

/** The changed lines with a few around them: a new hunk wherever more than twice that many are the same. */
function hunksOf(lines: string[], oldStart: number, newStart: number): Array<{ oldStart: number; newStart: number; lines: string[] }> {
  const hunks: Array<{ oldStart: number; newStart: number; lines: string[] }> = [];
  let kept = 0, last = -Infinity;
  for (const [index, line] of lines.entries()) {
    if (line.startsWith(" ")) continue;
    const from = Math.max(kept, index - CONTEXT);
    if (index - last > 2 * CONTEXT) {
      const before = lines.slice(0, from);
      if (hunks.length) hunks.at(-1)!.lines.push(...lines.slice(kept, last + CONTEXT + 1));
      hunks.push({ oldStart: oldStart + before.filter((item) => !item.startsWith("+")).length, newStart: newStart + before.filter((item) => !item.startsWith("-")).length, lines: [] });
      kept = from;
    }
    last = index;
  }
  hunks.at(-1)?.lines.push(...lines.slice(kept, last + CONTEXT + 1));
  return hunks;
}

/** The fewest lines to take out and put in, by Myers' search: its cost follows the size of the change, not of the file. */
function compare(old: string[], next: string[]): string[] {
  // For each diagonal (lines of `old` minus lines of `next`), how far into `old` this many edits reach.
  const reach = new Int32Array(2 * MAX_EDITS + 3), middle = MAX_EDITS + 1;
  const steps: Int32Array[] = [];
  const fromInsert = (at: Int32Array, center: number, k: number, edits: number) => k === -edits || (k !== edits && at[center + k - 1]! < at[center + k + 1]!);
  for (let edits = 0; edits <= MAX_EDITS; edits++) {
    steps.push(reach.slice(middle - edits - 1, middle + edits + 2));
    for (let k = -edits; k <= edits; k += 2) {
      let i = fromInsert(reach, middle, k, edits) ? reach[middle + k + 1]! : reach[middle + k - 1]! + 1;
      while (i < old.length && i - k < next.length && old[i] === next[i - k]) i++;
      reach[middle + k] = i;
      if (i >= old.length && i - k >= next.length) return retrace(edits);
    }
  }
  return [...old.map((line) => `-${line}`), ...next.map((line) => `+${line}`)];

  function retrace(total: number): string[] {
    const lines: string[] = [];
    let i = old.length, j = next.length;
    for (let edits = total; edits > 0; edits--) {
      const at = steps[edits]!, k = i - j, insert = fromInsert(at, edits + 1, k, edits);
      const i0 = at[edits + 1 + k + (insert ? 1 : -1)]!, j0 = i0 - k - (insert ? 1 : -1);
      while (i > i0 && j > j0) { lines.push(` ${old[--i]}`); j--; }
      lines.push(insert ? `+${next[j0]}` : `-${old[i0]}`);
      i = i0; j = j0;
    }
    while (i > 0) lines.push(` ${old[--i]}`);
    return lines.reverse();
  }
}

/** A change given as hunks of marked lines, the shape a structured patch has. */
export function changeFromHunks(path: string, hunks: readonly unknown[], status?: ToolFileChange["status"]): ToolFileChange {
  let added = 0;
  let removed = 0;
  const text: string[] = [];
  for (const value of hunks) {
    const hunk = record(value);
    const lines = Array.isArray(hunk.lines) ? hunk.lines.filter((line): line is string => typeof line === "string") : [];
    const plus = lines.filter((line) => line.startsWith("+")).length;
    const minus = lines.filter((line) => line.startsWith("-")).length;
    const context = lines.filter((line) => line.startsWith(" ") || line === "").length;
    added += plus;
    removed += minus;
    text.push(`@@ -${Number(hunk.oldStart) || 0},${context + minus} +${Number(hunk.newStart) || 0},${context + plus} @@`, ...lines);
  }
  return { path, added, removed, ...(status ? { status } : {}), ...(added + removed ? { patch: [text.join("\n")] } : {}) };
}

/** A change given as unified diff text, with or without its file headers. */
export function changeFromPatch(path: string, patch: string, status?: ToolFileChange["status"]): ToolFileChange {
  const start = patch.search(/^@@ /mu);
  if (start < 0) return { path, added: 0, removed: 0, ...(status ? { status } : {}) };
  const body = patch.slice(start).replace(/\n$/u, "");
  const lines = body.split("\n");
  return {
    path, added: lines.filter((line) => line.startsWith("+")).length, removed: lines.filter((line) => line.startsWith("-")).length,
    ...(status ? { status } : {}), patch: [body],
  };
}

/** Changes as a request shows them: each line after "+", "-" or a space, and the file's name where there are several. */
export function changesAsText(changes: readonly ToolFileChange[]): string {
  return changes.map(({ path, patch }) => [
    changes.length > 1 ? path : "",
    // Where the lines are is not known before the change is made, only that some are left out between two parts.
    patch?.join("").replace(/^@@[^\n]*\n/u, "").replace(/^@@.*$/gmu, "…"),
  ].filter(Boolean).join("\n")).filter(Boolean).join("\n\n");
}

/** Check and bound what a step reports, whether it comes from an agent or from a saved event. */
export function readToolChanges(value: unknown, clean: (text: string) => string): { changes: ToolFileChange[]; more: boolean } | undefined {
  if (!Array.isArray(value)) return undefined;
  let left = PATCH_BUDGET;
  const changes = value.slice(0, MAX_FILES).flatMap((item): ToolFileChange[] => {
    const { path, added, removed, status, patch, cut } = record(item);
    if (!isDisplayPath(path)) return [];
    const count = (number: unknown) => typeof number === "number" && Number.isInteger(number) && number >= 0 ? number : 0;
    const whole = Array.isArray(patch) ? patch.filter((piece): piece is string => typeof piece === "string").join("") : "";
    const change: ToolFileChange = { path, added: count(added), removed: count(removed) };
    if (status === "added" || status === "deleted") change.status = status;
    const long = whole.length > left;
    let kept = clean(whole.slice(0, left));
    // Whole lines only, so a shortened line is never shown as the change that was made.
    if (long) kept = kept.slice(0, Math.max(0, kept.lastIndexOf("\n")));
    left -= kept.length;
    if (kept) change.patch = Array.from({ length: Math.ceil(kept.length / PIECE) }, (_, index) => kept.slice(index * PIECE, (index + 1) * PIECE));
    if (cut === true || long) change.cut = true;
    return [change];
  });
  return changes.length ? { changes, more: value.length > MAX_FILES } : undefined;
}

/** Lines added and removed across steps, or nothing when no step reported any. */
export function changedLines(steps: readonly { status?: string; details?: { changes?: readonly ToolFileChange[] } }[]): { added: number; removed: number } | undefined {
  let added = 0;
  let removed = 0;
  // A refused or failed edit changed nothing.
  for (const step of steps) if (step.status !== "failed" && step.status !== "denied") for (const change of step.details?.changes ?? []) { added += change.added; removed += change.removed; }
  return added + removed ? { added, removed } : undefined;
}
