import { useCallback, useSyncExternalStore } from "react";

/** A note on one line of a pull request's diff. */
export interface PullRequestLineNote {
  id: string;
  filePath: string;
  line: number;
  text: string;
  side: "left" | "right";
}

/** What someone has written about a pull request and not used yet. */
export interface PullRequestNotes {
  summary: string;
  staged: readonly PullRequestLineNote[];
  /** The line note still being typed. */
  pending?: Omit<PullRequestLineNote, "id">;
}

/* By pull request address, for this window's life, so closing the pull request or leaving Review loses nothing. */
const drafts = new Map<string, PullRequestNotes>();
const listeners = new Set<() => void>();
const NONE: PullRequestNotes = { summary: "", staged: [] };

export function pullRequestNotes(url: string): PullRequestNotes {
  return drafts.get(url) ?? NONE;
}

export function updatePullRequestNotes(url: string, change: Partial<PullRequestNotes>): void {
  const next = { ...pullRequestNotes(url), ...change };
  if (next.summary || next.staged.length || next.pending) drafts.set(url, next); else drafts.delete(url);
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function usePullRequestNotes(url: string) {
  const read = () => pullRequestNotes(url);
  const notes = useSyncExternalStore(subscribe, read, read);
  const update = useCallback((change: Partial<PullRequestNotes>) => updatePullRequestNotes(url, change), [url]);
  return [notes, update] as const;
}
