import { useEffect, useRef, useState } from "react";
import type { ContentHit } from "@capsule/shared";
import { searchProjectContents } from "../../lib/bridge";
import { useWorkspace } from "../../lib/workspace";
import { FileIcon } from "./icons";
import { SearchDialog } from "./SearchDialog";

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
  return <SearchDialog title="Search in files" placeholder="Search in files…" query={query}
    onQueryChange={setQuery} onClose={() => setContentSearch(false)}
    status={loading ? "Searching…" : undefined} empty={empty}
    error={error} onRetry={() => setRetry((value) => value + 1)}
    items={hits.map((hit) => {
      const location = `${hit.path}:${hit.line}`;
      return {
        id: location, label: location, detail: hit.text, group: "Matches", icon: <FileIcon size={15} />,
        onSelect: () => openFile(location),
      };
    })} />;
}
