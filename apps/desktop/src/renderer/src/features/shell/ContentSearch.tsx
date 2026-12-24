import { useEffect, useRef, useState } from "react";
import type { ContentHit } from "@capsule/shared";
import { searchProjectContents } from "../../lib/bridge";
import { useWorkspace } from "../../lib/workspace";
import { SearchDialog } from "./SearchDialog";
import "./content-search.css";

/** As many matches as one search returns; a full list has probably been cut. */
const MATCH_LIMIT = 60;

/** Every place the search text appears in a line, as label indices. */
export function matchIndices(text: string, query: string): number[] {
  const needle = query.trim().toLowerCase(), line = text.toLowerCase();
  // A few letters change length when lowered; their places would not line up.
  if (!needle || line.length !== text.length) return [];
  const indices: number[] = [];
  for (let at = line.indexOf(needle); at >= 0; at = line.indexOf(needle, at + needle.length)) {
    for (let index = at; index < at + needle.length; index++) indices.push(index);
  }
  return indices;
}

/** Hits gathered under their file, files in the order they were found. */
export function groupByFile(hits: readonly ContentHit[]): ContentHit[] {
  const files = new Map<string, ContentHit[]>();
  for (const hit of hits) files.set(hit.path, [...(files.get(hit.path) ?? []), hit]);
  return [...files.values()].flat();
}

export function ContentSearch() {
  const { contentSearch, setContentSearch, projectId, sessionId, project, session, openFile } = useWorkspace();
  const [query, setQuery] = useState("");
  const folder = session?.workingDirectory ?? project?.workingDirectory;
  const [hits, setHits] = useState<ContentHit[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string>();
  const [retry, setRetry] = useState(0);
  const searchQueue = useRef(Promise.resolve());

  useEffect(() => {
    setError(undefined);
    if (!contentSearch) setQuery("");
    if (!contentSearch || !projectId || !folder || query.trim().length < 2) {
      setHits([]);
      setLoading(false);
      return;
    }
    const timer = window.setTimeout(() => {
      // Finish the active read, then run only the newest queued query. Typing
      // must not start a second full scan for every debounce interval.
      searchQueue.current = searchQueue.current.then(async () => {
        if (!current) return;
        try {
          const rows = await searchProjectContents(projectId, query, sessionId);
          if (current) setHits(rows);
        } catch (error) { if (current) setError(error instanceof Error ? error.message : String(error)); }
        finally { if (current) setLoading(false); }
      });
    }, 120);
    let current = true;
    setLoading(true);
    setHits([]);
    return () => { current = false; window.clearTimeout(timer); };
  }, [contentSearch, projectId, sessionId, folder, query, retry]);

  if (!contentSearch) return null;
  const empty = !projectId || !folder ? "Open a folder to search its files."
    : query.trim().length < 2 ? "Type at least two characters to search." : "No matches";
  const files = new Set(hits.map((hit) => hit.path)).size;
  const summary = hits.length >= MATCH_LIMIT ? `First ${MATCH_LIMIT} matches`
    : `${hits.length} ${hits.length === 1 ? "match" : "matches"} in ${files} ${files === 1 ? "file" : "files"}`;
  return <SearchDialog className="content-search" title="Search in files" placeholder="Search in files…" query={query}
    onQueryChange={setQuery} onClose={() => setContentSearch(false)}
    status={loading ? "Searching…" : undefined} empty={empty} summary={summary}
    error={error} onRetry={() => setRetry((value) => value + 1)}
    items={groupByFile(hits).map((hit) => {
      const location = `${hit.path}:${hit.line}`;
      return {
        id: location, label: hit.text, matches: matchIndices(hit.text, query), meta: String(hit.line), group: hit.path,
        name: `${hit.path}, line ${hit.line}: ${hit.text}`,
        onSelect: () => openFile(location),
      };
    })} />;
}
