import type { MessageAttachment } from "@capsule/shared";

/** What a person has picked, typed or attached so far, by question. */
export interface QuestionDraft { picked: string[]; other: string; files?: MessageAttachment[] }
export interface QuestionProgress { index: number; drafts: Record<string, QuestionDraft> }

/* Kept in memory for as long as the request waits, so looking at another
   conversation loses nothing. A secret answer is never written anywhere. */
const kept = new Map<string, QuestionProgress>();

export const questionProgress = (id: string): QuestionProgress => kept.get(id) ?? { index: 0, drafts: {} };
export const keepQuestionProgress = (id: string, progress: QuestionProgress): void => { kept.set(id, progress); };
export const dropQuestionProgress = (id: string): void => { kept.delete(id); };

/** Forgets requests that ended without an answer from here. */
export function pruneQuestionProgress(waiting: Iterable<string>): void {
  const ids = new Set(waiting);
  for (const id of kept.keys()) if (!ids.has(id)) kept.delete(id);
}
