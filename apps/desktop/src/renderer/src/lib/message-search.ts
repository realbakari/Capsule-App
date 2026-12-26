import { useEffect, useState } from "react";
import type { SearchResults } from "@capsule/shared";
import { formatUserError } from "./errors";

/** Shorter queries match too much text to be worth a search. */
export const MESSAGE_SEARCH_MIN = 2;
const DEBOUNCE_MS = 150;

/**
 * Searches message text as the person types, a beat after they pause. The
 * last results stay on screen until the next ones arrive, so a list being
 * read does not blink empty on every keystroke; `pending` says newer ones
 * are on the way.
 */
export function useMessageSearch(api: { search: (query: string, projectIds?: readonly string[]) => Promise<SearchResults> }, query: string, enabled: boolean, projectIds?: readonly string[]) {
  const needle = query.trim();
  const within = projectIds?.join("\n") ?? "";
  // A project filter is part of the question, so changing it asks again.
  const asked = `${within}\n\n${needle}`;
  const active = enabled && needle.length >= MESSAGE_SEARCH_MIN;
  const [result, setResult] = useState<{ query: string; hits?: SearchResults; error?: string }>();
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!active) return;
    let current = true;
    const timer = setTimeout(() => {
      api.search(needle, within ? within.split("\n") : undefined).then(
        (hits) => { if (current) setResult({ query: asked, hits }); },
        (error: unknown) => { if (current) setResult({ query: asked, error: formatUserError(error) }); },
      );
    }, DEBOUNCE_MS);
    return () => { current = false; clearTimeout(timer); };
  }, [api, active, asked, attempt]);
  const settled = result?.query === asked;
  return {
    active,
    messages: active ? result?.hits?.messages ?? [] : [],
    error: active && settled ? result.error : undefined,
    pending: active && !settled,
    retry: () => setAttempt((value) => value + 1),
  };
}
