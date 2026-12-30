import { useEffect, useState } from "react";
import { foldText, type SearchResults } from "@capsule/shared";
import { formatUserError } from "./errors";

/** Shorter queries match too much text to be worth a search. */
export const MESSAGE_SEARCH_MIN = 2;
const DEBOUNCE_MS = 150;

interface Asked { needle: string; within: string }

/** Whether results of one search may stand in for the next: the same projects, and one of the two still being typed out. */
export function keepsHits(last: Asked, next: Asked): boolean {
  const [from, to] = [foldText(last.needle), foldText(next.needle)];
  return last.within === next.within && (from.startsWith(to) || to.startsWith(from));
}

/**
 * Searches message text as the person types, a beat after they pause. While
 * one word is being typed the last results stay on screen until the next ones
 * arrive, so a list being read does not blink empty on every keystroke;
 * `pending` says newer ones are on the way. Results of an unrelated search go
 * at once, or Enter would open one of them.
 */
export function useMessageSearch(api: { search: (query: string, projectIds?: readonly string[], archived?: boolean) => Promise<SearchResults> }, query: string, enabled: boolean, { projectIds, archived }: { projectIds?: readonly string[]; archived?: boolean } = {}) {
  const needle = query.trim();
  const within = projectIds?.join("\n") ?? "";
  const active = enabled && needle.length >= MESSAGE_SEARCH_MIN;
  const [result, setResult] = useState<Asked & { hits?: SearchResults; error?: string }>();
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!active) return;
    let current = true;
    const timer = setTimeout(() => {
      api.search(needle, within ? within.split("\n") : undefined, archived).then(
        (hits) => { if (current) setResult({ needle, within, hits }); },
        (error: unknown) => { if (current) setResult({ needle, within, error: formatUserError(error) }); },
      );
    }, DEBOUNCE_MS);
    return () => { current = false; clearTimeout(timer); };
    // A project filter is part of the question, so changing it asks again.
  }, [api, active, needle, within, archived, attempt]);
  const settled = result?.needle === needle && result.within === within;
  return {
    active,
    messages: active && result && keepsHits(result, { needle, within }) ? result.hits?.messages ?? [] : [],
    error: active && settled ? result.error : undefined,
    pending: active && !settled,
    retry: () => setAttempt((value) => value + 1),
  };
}
