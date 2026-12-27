import { formatUserError } from "../../lib/errors";
import { useEffect, useRef, useState } from "react";
import type { ContentHit, ContentSearchOptions, ContentSearchResult } from "@capsule/shared";
import { searchProjectContents } from "../../lib/bridge";
import { useWorkspace } from "../../lib/workspace";
import { SearchDialog, type SearchDialogItem } from "./SearchDialog";
import "./content-search.css";

/** Matches listed at first, and added each time more are asked for. */
const PAGE = 60;
const MOST = 1_000;
type Ways = Required<Pick<ContentSearchOptions, "matchCase" | "wholeWord" | "pattern">>;
const WAYS: Array<{ key: keyof Ways; label: string; mark: string }> = [
  { key: "matchCase", label: "Match case", mark: "Aa" },
  { key: "wholeWord", label: "Whole word", mark: "W" },
  { key: "pattern", label: "Regular expression", mark: ".*" },
];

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
  const [{ hits, more, tooLarge, cut, problem }, setFound] = useState(NOTHING);
  const [ways, setWays] = useState<Ways>({ matchCase: false, wholeWord: false, pattern: false });
  const asked = JSON.stringify([contentSearch, projectId, sessionId, folder, query, ways]);
  /* What was asked for past the first page. It belongs to one search, and the next starts short again. */
  const [longer, setLonger] = useState<{ asked: string; limit: number; whole: string[] }>();
  const { limit, whole } = longer?.asked === asked ? longer : { limit: PAGE, whole: [] as string[] };
  const listed = useRef("");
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
          const rows = await searchProjectContents(projectId, query, sessionId, { ...ways, limit, whole });
          if (current) { listed.current = asked; setFound(rows); }
        } catch (error) { if (current) setError(formatUserError(error)); }
        finally { if (current) setLoading(false); }
      });
    }, listed.current === asked ? 0 : 120);
    let current = true;
    setLoading(true);
    // The same search, longer: what is listed stays until there is more to show.
    if (listed.current !== asked) setFound(NOTHING);
    return () => { current = false; window.clearTimeout(timer); };
  }, [asked, longer, retry]);

  if (!contentSearch) return null;
  const empty = !projectId || !folder ? "Open a folder to search its files."
    : query.trim().length < 2 ? "Type at least two characters to search." : tooLarge ? `No matches. ${counted(tooLarge, "file was", "files were")} too large to search.` : "No matches";
  const inFile = new Map<string, number>();
  for (const hit of hits) inFile.set(hit.path, (inFile.get(hit.path) ?? 0) + 1);
  const total = [...inFile.keys()].reduce((sum, path) => sum + (more[path] ?? 0), hits.length);
  const summary = `${cut ? `First ${hits.length} matches` : `${counted(total, "match", "matches")} in ${counted(inFile.size, "file", "files")}`}${tooLarge ? ` · ${counted(tooLarge, "large file", "large files")} not searched` : ""}`;
  const again = (patch: Partial<{ limit: number; whole: string[] }>) => setLonger({ asked, limit, whole, ...patch });
  const rows = groupByFile(hits).flatMap((hit, index, all): SearchDialogItem[] => {
    const location = `${hit.path}:${hit.line}`, left = more[hit.path];
    const group = left ? `${hit.path} (first ${inFile.get(hit.path)} of ${inFile.get(hit.path)! + left})` : hit.path;
    const row: SearchDialogItem = {
      id: location, label: hit.text, meta: String(hit.line), group,
      matches: (ways.pattern || ways.wholeWord) && hit.match ? Array.from({ length: hit.match.length }, (_, at) => hit.match!.start + at) : matchIndices(hit.text, query, ways.matchCase),
      name: `${hit.path}, line ${hit.line}: ${hit.text}`,
      onSelect: () => openFile(location),
    };
    if (!left || all[index + 1]?.path === hit.path || whole.includes(hit.path)) return [row];
    return [row, { id: `more:${hit.path}`, label: `Show ${left} more in this file`, name: `Show ${left} more matches in ${hit.path}`, group, keepOpen: true, onSelect: () => again({ whole: [...whole, hit.path] }) }];
  });
  if (cut && !problem && limit < MOST) rows.push({ id: "more", label: "Show more matches", group: "More", keepOpen: true, onSelect: () => again({ limit: Math.min(MOST, limit * 3) }) });
  return <SearchDialog className="content-search" title="Search in files" placeholder="Search in files…" query={query} keepsPlace
    onQueryChange={setQuery} onClose={() => setContentSearch(false)}
    status={loading ? "Searching…" : undefined} empty={empty} summary={summary}
    tools={WAYS.map(({ key, label, mark }) => <button key={key} type="button" className="search-dialog-toggle" aria-pressed={ways[key]} aria-label={label} title={label}
      onClick={() => setWays((on) => ({ ...on, [key]: !on[key] }))}>{mark}</button>)}
    error={error ?? problem} onRetry={error ? () => setRetry((value) => value + 1) : undefined} items={rows} />;
}
