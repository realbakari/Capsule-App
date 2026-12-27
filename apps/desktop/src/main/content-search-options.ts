import type { ContentSearchOptions } from "@capsule/shared";

/** What a window or paired device asked a search in files for, held to its bounds. */
export function readContentSearch(input: unknown): ContentSearchOptions {
  if (!input || typeof input !== "object") return {};
  const { matchCase, wholeWord, pattern, limit, whole } = input as Record<string, unknown>;
  return {
    matchCase: matchCase === true, wholeWord: wholeWord === true, pattern: pattern === true,
    ...(typeof limit === "number" && Number.isFinite(limit) ? { limit: Math.min(1_000, Math.max(1, Math.trunc(limit))) } : {}),
    ...(Array.isArray(whole) ? { whole: whole.filter((file): file is string => typeof file === "string").slice(0, 50) } : {}),
  };
}
