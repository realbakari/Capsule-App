import { useMemo, useState } from "react";
import { DIFF_PAGE_ROWS, DiffPager } from "./DiffPager";

/** What each line is. A hunk says how long it is, so a removed "-- note" inside one is not a file heading. */
function lineKinds(lines: string[]): string[] {
  let before = 0, after = 0;
  return lines.map((line) => {
    if (line.startsWith("diff --git ")) { before = after = 0; return "ctx"; }
    if (line.startsWith("@@")) {
      const counts = /^@@ -\d+(?:,(\d+))? \+\d+(?:,(\d+))? @@/.exec(line);
      before = counts ? Number(counts[1] ?? 1) : 0;
      after = counts ? Number(counts[2] ?? 1) : 0;
      return "hunk";
    }
    const inHunk = before > 0 || after > 0;
    if (!inHunk && (line.startsWith("+++") || line.startsWith("---"))) return "file";
    if (line.startsWith("+")) { after--; return "add"; }
    if (line.startsWith("-")) { before--; return "del"; }
    if (inHunk && !line.startsWith("\\")) { before--; after--; }
    return "ctx";
  });
}

export function DiffView({ text }: { text: string }) {
  const lines = useMemo(() => text.split(/\n/), [text]);
  const kinds = useMemo(() => lineKinds(lines), [lines]);
  const [asked, setPage] = useState(0);
  const pages = Math.ceil(lines.length / DIFF_PAGE_ROWS);
  // The text grows while an agent works; the reader stays on their page.
  const page = Math.min(asked, pages - 1);
  if (!text.trim()) return <div className="faint">No diff.</div>;
  return <>
    <DiffPager page={page} pages={pages} label="Diff lines" onChange={setPage} />
    <pre className="diff-view mono">
      {lines.slice(page * DIFF_PAGE_ROWS, (page + 1) * DIFF_PAGE_ROWS).map((line, index) => {
        const kind = kinds[page * DIFF_PAGE_ROWS + index];
        return (
          <div className={`diff-line ${kind}`} key={`${index}-${line.slice(0, 24)}`}>
            {line || " "}
          </div>
        );
      })}
    </pre>
  </>;
}
