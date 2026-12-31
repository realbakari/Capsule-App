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
/** Beyond this the changed stretch is shown as replaced whole instead of being compared line by line. */
const MAX_COMPARED = 160_000;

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
  const lines = [
    ...from.slice(Math.max(0, start - CONTEXT), start).map((line) => ` ${line}`),
    ...compare(old, next),
    ...from.slice(from.length - end, from.length - end + CONTEXT).map((line) => ` ${line}`),
  ];
  const first = Math.max(0, start - CONTEXT);
  return changeFromHunks(path, [{ oldStart: from.length ? first + 1 : 0, newStart: to.length ? first + 1 : 0, lines }],
    before === "" && after !== "" ? "added" : undefined);
}

function compare(old: string[], next: string[]): string[] {
  if (old.length * next.length > MAX_COMPARED) return [...old.map((line) => `-${line}`), ...next.map((line) => `+${line}`)];
  const width = next.length + 1;
  const common = new Uint16Array((old.length + 1) * width);
  for (let i = old.length - 1; i >= 0; i--) for (let j = next.length - 1; j >= 0; j--) {
    common[i * width + j] = old[i] === next[j] ? common[(i + 1) * width + j + 1]! + 1 : Math.max(common[(i + 1) * width + j]!, common[i * width + j + 1]!);
  }
  const lines: string[] = [];
  let i = 0;
  let j = 0;
  while (i < old.length || j < next.length) {
    if (i < old.length && j < next.length && old[i] === next[j]) { lines.push(` ${old[i]}`); i++; j++; }
    else if (i < old.length && (j >= next.length || common[(i + 1) * width + j]! >= common[i * width + j + 1]!)) lines.push(`-${old[i++]}`);
    else lines.push(`+${next[j++]}`);
  }
  return lines;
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
