import { formatUserError } from "../../lib/errors";
import { useEffect, useRef, useState } from "react";
import type { ContentHit, ContentSearchResult } from "@capsule/shared";
import { searchProjectContents } from "../../lib/bridge";
import { useWorkspace } from "../../lib/workspace";
import { SearchDialog } from "./SearchDialog";
import "./content-search.css";

const NOTHING: ContentSearchResult = { hits: [], more: {}, tooLarge: 0, cut: false };

/** Every place the search text appears in a line, as label indices. */
export function matchIndices(text: string, query: string, matchCase = false): number[] {
  const fold = (value: string) => matchCase ? value : value.toLowerCase();
  const needle = fold(query.trim()), line = fold(text);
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

const counted = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

export function ContentSearch() {
  const { contentSearch, setContentSearch, projectId, sessionId, project, session, openFile } = useWorkspace();
  const [query, setQuery] = useState("");
  const folder = session?.workingDirectory ?? project?.workingDirectory;
  const [{ hits, more, tooLarge, cut }, setFound] = useState(NOTHING);
  const [matchCase, setMatchCase] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string>();
  const [retry, setRetry] = useState(0);
  const searchQueue = useRef(Promise.resolve());

  useEffect(() => {
    setError(undefined);
    if (!contentSearch) setQuery("");
    if (!contentSearch || !projectId || !folder || query.trim().length < 2) {
      setFound(NOTHING);
      setLoading(false);
      return;
    }
    const timer = window.setTimeout(() => {
      // Finish the active read, then run only the newest queued query. Typing
      // must not start a second full scan for every debounce interval.
      searchQueue.current = searchQueue.current.then(async () => {
        if (!current) return;
        try {
          const rows = await searchProjectContents(projectId, query, sessionId, matchCase);
          if (current) setFound(rows);
        } catch (error) { if (current) setError(formatUserError(error)); }
        finally { if (current) setLoading(false); }
      });
    }, 120);
    let current = true;
    setLoading(true);
    setFound(NOTHING);
    return () => { current = false; window.clearTimeout(timer); };
  }, [contentSearch, projectId, sessionId, folder, query, matchCase, retry]);

  if (!contentSearch) return null;
  const empty = !projectId || !folder ? "Open a folder to search its files."
    : query.trim().length < 2 ? "Type at least two characters to search." : tooLarge ? `No matches. ${counted(tooLarge, "file was", "files were")} too large to search.` : "No matches";
  const inFile = new Map<string, number>();
  for (const hit of hits) inFile.set(hit.path, (inFile.get(hit.path) ?? 0) + 1);
  const total = [...inFile.keys()].reduce((sum, path) => sum + (more[path] ?? 0), hits.length);
  const summary = `${cut ? `First ${hits.length} matches` : `${counted(total, "match", "matches")} in ${counted(inFile.size, "file", "files")}`}${tooLarge ? ` · ${counted(tooLarge, "large file", "large files")} not searched` : ""}`;
  return <SearchDialog className="content-search" title="Search in files" placeholder="Search in files…" query={query}
    onQueryChange={setQuery} onClose={() => setContentSearch(false)}
    status={loading ? "Searching…" : undefined} empty={empty} summary={summary}
    tools={<button type="button" className="search-dialog-toggle" aria-pressed={matchCase} aria-label="Match case" title="Match case" onClick={() => setMatchCase((on) => !on)}>Aa</button>}
    error={error} onRetry={() => setRetry((value) => value + 1)}
    items={groupByFile(hits).map((hit) => {
      const location = `${hit.path}:${hit.line}`;
      return {
        id: location, label: hit.text, matches: matchIndices(hit.text, query, matchCase), meta: String(hit.line),
        group: more[hit.path] ? `${hit.path} (first ${inFile.get(hit.path)} of ${inFile.get(hit.path)! + more[hit.path]!})` : hit.path,
        name: `${hit.path}, line ${hit.line}: ${hit.text}`,
        onSelect: () => openFile(location),
      };
    })} />;
}
