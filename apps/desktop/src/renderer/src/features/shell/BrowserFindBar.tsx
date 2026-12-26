import { useEffect, useState } from "react";
import type { WebviewTag } from "electron";
import { findSummary } from "../../lib/browser-find";
import { FindBar } from "./FindBar";

type FoundInPage = Event & { result: { requestId: number; activeMatchOrdinal: number; matches: number; finalUpdate: boolean } };

/**
 * Find on the page in the browser pane. Enter goes to the next match, ⇧Enter
 * to the previous; Escape closes and clears the highlight.
 */
export function BrowserFindBar({ view, onClose }: { view: WebviewTag | null; onClose: () => void }) {
  const [query, setQuery] = useState("");
  const [result, setResult] = useState<{ activeMatchOrdinal: number; matches: number }>();

  useEffect(() => {
    if (!view) return;
    const found = (event: Event) => {
      const { activeMatchOrdinal, matches } = (event as FoundInPage).result;
      setResult({ activeMatchOrdinal, matches });
    };
    view.addEventListener("found-in-page", found);
    return () => {
      view.removeEventListener("found-in-page", found);
      try { view.stopFindInPage("clearSelection"); } catch { /* The page may already be gone. */ }
    };
  }, [view]);

  const search = (text: string, forward = true, findNext = false) => {
    if (!view) return;
    if (!text.trim()) { view.stopFindInPage("clearSelection"); setResult(undefined); return; }
    view.findInPage(text, { forward, findNext });
  };

  return <FindBar label="Find on page" query={query} summary={findSummary(result, query)}
    onQuery={(text) => { setQuery(text); search(text); }} onStep={(delta) => search(query, delta > 0, true)} onClose={onClose} />;
}
