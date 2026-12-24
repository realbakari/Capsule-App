import { useCallback, useSyncExternalStore } from "react";
import { KeptMap } from "./kept-map";
import { removeReviewComment, reviewComments, type ReviewComment } from "./review-comments";

/*
 * What someone is writing about a pull request, by its address. Line notes are
 * ordinary review notes under a key of their own; this holds the summary.
 * Both outlive closing the pull request and restarting Capsule.
 */
const summaries = new KeptMap<string>("capsule.pullRequestReviews", 40, (value): value is string => typeof value === "string");
/* Reviews on their way to GitHub. Kept outside the view, so leaving and coming back cannot send one twice. */
const posting = new Set<string>();
const listeners = new Set<() => void>();
const changed = () => { for (const listener of listeners) listener(); };

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export const pullRequestNotesKey = (url: string) => `pr:${url}`;

export function usePullRequestReviewDraft(url: string) {
  const summary = useSyncExternalStore(subscribe, () => summaries.get(url) ?? "", () => "");
  const busy = useSyncExternalStore(subscribe, () => posting.has(url), () => false);
  const setSummary = useCallback((text: string) => { summaries.set(url, text || undefined); changed(); }, [url]);
  return { summary, setSummary, busy };
}

/** Runs one post at a time per pull request; undefined when one is already on its way. */
export async function whilePosting<T>(url: string, post: () => Promise<T>): Promise<T | undefined> {
  if (posting.has(url)) return undefined;
  posting.add(url);
  changed();
  try { return await post(); } finally { posting.delete(url); changed(); }
}

/** Forgets what was used, keeping anything written or changed since. */
export function clearUsedReview(url: string, used: { summary: string; notes: readonly ReviewComment[] }): void {
  const key = pullRequestNotesKey(url);
  const now = reviewComments(key);
  for (const note of used.notes) if (now.some((item) => item.id === note.id && item.text === note.text && item.editing === undefined)) removeReviewComment(key, note.id);
  if ((summaries.get(url) ?? "") === used.summary) { summaries.set(url, undefined); changed(); }
}
