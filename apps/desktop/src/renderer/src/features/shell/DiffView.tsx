import { useMemo, useState } from "react";
import { DIFF_PAGE_ROWS, DiffPager } from "./DiffPager";

export function DiffView({ text }: { text: string }) {
  const lines = useMemo(() => text.split(/\n/), [text]);
  const [asked, setPage] = useState(0);
  const pages = Math.ceil(lines.length / DIFF_PAGE_ROWS);
  // The text grows while an agent works; the reader stays on their page.
  const page = Math.min(asked, pages - 1);
  if (!text.trim()) return <div className="faint">No diff.</div>;
  return <>
    <DiffPager page={page} pages={pages} label="Diff lines" onChange={setPage} />
    <pre className="diff-view mono">
      {lines.slice(page * DIFF_PAGE_ROWS, (page + 1) * DIFF_PAGE_ROWS).map((line, index) => {
        const kind = line.startsWith("+++") || line.startsWith("---")
          ? "file"
          : line.startsWith("+")
            ? "add"
            : line.startsWith("-")
              ? "del"
              : line.startsWith("@@")
                ? "hunk"
                : "ctx";
        return (
          <div className={`diff-line ${kind}`} key={`${index}-${line.slice(0, 24)}`}>
            {line || " "}
          </div>
        );
      })}
    </pre>
  </>;
}
