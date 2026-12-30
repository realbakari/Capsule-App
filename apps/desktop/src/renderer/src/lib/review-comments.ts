import { useSyncExternalStore } from "react";
import type { DiffPlace } from "@capsule/shared";
import { KeptMap } from "./kept-map";

/**
 * Notes a reader leaves on diff lines in Review, held per thread until they
 * go to the composer as one block. `side` says which version the line number
 * counts in: "left" is the old file, "right" the new one.
 */
export interface ReviewComment {
  id: string;
  path: string;
  line: number;
  /** The first line, when the note covers several and ends at `line`. */
  from?: number;
  side: "left" | "right";
  /** What the line read when the note was written; a number alone drifts with every edit and scope. */
  lineText: string;
  text: string;
  /** Changes to a saved note that have not been saved. */
  editing?: string;
}

/** Whether two notes, or a note and a diff line, mean the same line. */
export function sameLine(a: DiffPlace, b: DiffPlace): boolean {
  return a.path === b.path && a.line === b.line && a.side === b.side && a.lineText === b.lineText;
}

const isNotes = (value: unknown): value is readonly ReviewComment[] => Array.isArray(value) && value.every((note: Partial<ReviewComment> | null) =>
  typeof note?.id === "string" && typeof note.path === "string" && typeof note.line === "number" && (note.side === "left" || note.side === "right")
  && typeof note.lineText === "string" && typeof note.text === "string");
/* Per thread, kept across a reload: a note is a draft, and drafts are not lost. */
const threads = new KeptMap<readonly ReviewComment[]>("capsule.reviewNotes", 80, isNotes);
const listeners = new Set<() => void>();
const NONE: readonly ReviewComment[] = [];
/* Notes being written. They live here, not in the editor, which unmounts when its file folds or its page turns. */
const drafts = new KeptMap<readonly ReviewComment[]>("capsule.reviewNoteDrafts", 80, isNotes);
/* Starts past any note kept from an earlier window. */
let sequence = Date.now();

function put(store: KeptMap<readonly ReviewComment[]>, thread: string, next: readonly ReviewComment[]): void {
  store.set(thread, next.length ? next : undefined);
  for (const listener of listeners) listener();
}

function set(thread: string, next: readonly ReviewComment[]): void {
  put(threads, thread, next);
}

export function reviewComments(thread: string): readonly ReviewComment[] {
  return threads.get(thread) ?? NONE;
}

export function addReviewComment(thread: string, comment: Omit<ReviewComment, "id">): void {
  sequence += 1;
  set(thread, [...reviewComments(thread), { ...comment, id: `note-${sequence}` }]);
}

export function editReviewComment(thread: string, id: string, text: string): void {
  set(thread, reviewComments(thread).map((comment) => comment.id === id ? { ...comment, text, editing: undefined } : comment));
}

/** Keep what has been typed over a saved note; undefined goes back to it as saved. */
export function draftReviewEdit(thread: string, id: string, editing: string | undefined): void {
  set(thread, reviewComments(thread).map((comment) => comment.id === id ? { ...comment, editing } : comment));
}

export function reviewDrafts(thread: string): readonly ReviewComment[] {
  return drafts.get(thread) ?? NONE;
}

/** Start a note on a line, or return to the one already begun there. To extend is to stretch the last one begun in that file to the line. */
export function startReviewDraft(thread: string, line: DiffPlace, extend = false): void {
  const last = extend ? reviewDrafts(thread).findLast((draft) => draft.path === line.path && draft.side === line.side) : undefined;
  if (last) {
    const from = Math.min(last.from ?? last.line, line.line);
    const end = line.line > last.line ? line : last;
    put(drafts, thread, reviewDrafts(thread).map((draft) => draft === last ? { ...draft, line: end.line, lineText: end.lineText, from: from < end.line ? from : undefined } : draft));
    return;
  }
  if (reviewDrafts(thread).some((draft) => sameLine(draft, line))) return;
  sequence += 1;
  put(drafts, thread, [...reviewDrafts(thread), { ...line, text: "", id: `draft-${sequence}` }]);
}

export function typeReviewDraft(thread: string, id: string, text: string): void {
  put(drafts, thread, reviewDrafts(thread).map((draft) => draft.id === id ? { ...draft, text } : draft));
}

export function dropReviewDraft(thread: string, id: string): void {
  put(drafts, thread, reviewDrafts(thread).filter((draft) => draft.id !== id));
}

export function clearReviewDrafts(thread: string): void {
  put(drafts, thread, NONE);
}

export function saveReviewDraft(thread: string, id: string, text: string): void {
  const draft = reviewDrafts(thread).find((item) => item.id === id);
  if (!draft) return;
  dropReviewDraft(thread, id);
  addReviewComment(thread, { path: draft.path, line: draft.line, from: draft.from, side: draft.side, lineText: draft.lineText, text });
}

export function removeReviewComment(thread: string, id: string): void {
  set(thread, reviewComments(thread).filter((comment) => comment.id !== id));
}

export function clearReviewComments(thread: string): void {
  set(thread, NONE);
}

export function useReviewComments(thread: string): readonly ReviewComment[] {
  return useSyncExternalStore((listener) => { listeners.add(listener); return () => listeners.delete(listener); }, () => reviewComments(thread), () => reviewComments(thread));
}

export function useReviewDrafts(thread: string): readonly ReviewComment[] {
  return useSyncExternalStore((listener) => { listeners.add(listener); return () => listeners.delete(listener); }, () => reviewDrafts(thread), () => reviewDrafts(thread));
}

function where(comment: ReviewComment): string {
  return comment.from ? `${comment.path}:${comment.from}-${comment.line}${comment.side === "left" ? " (removed lines)" : ""}`
    : `${comment.path}:${comment.line}${comment.side === "left" ? " (removed line)" : ""}`;
}

const QUOTE_CHARS = 80;

/**
 * The block the composer receives: one line per note, in file and line order.
 * A note whose line is not in the diff on screen quotes it, since its number
 * may point at something else by now.
 */
export function reviewCommentsBlock(comments: readonly ReviewComment[], inDiff: (comment: ReviewComment) => boolean = () => true): string {
  const ordered = [...comments].sort((a, b) => a.path.localeCompare(b.path) || a.line - b.line);
  const lines = ordered.map((comment) => {
    const [first = "", ...rest] = (comment.editing?.trim() || comment.text).trim().split("\n");
    const line = comment.lineText.trim();
    const quote = inDiff(comment) || !line ? "" : ` ("${line.length > QUOTE_CHARS ? `${line.slice(0, QUOTE_CHARS - 1)}…` : line}")`;
    return [`- ${where(comment)}${quote} — ${first}`, ...rest.map((line) => `  ${line}`)].join("\n");
  });
  return ["Review comments:", ...lines].join("\n");
}
