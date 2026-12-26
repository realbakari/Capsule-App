import { useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import type { DiffFile } from "@capsule/shared";
import { FileTypeIcon } from "../shell/FileTypeIcon";
import { CheckIcon, SearchIcon, XIcon } from "../shell/icons";

const BATCH = 40;

/** The original block index includes earlier pages and duplicate paths. */
export function ReviewFileFinder({ files, isViewed, onSelect, onClose }: {
  files: { file: DiffFile; key: string }[];
  isViewed: (file: DiffFile) => boolean;
  onSelect: (index: number) => void;
  onClose: () => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const results = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState("");
  const [remaining, setRemaining] = useState(false);
  const [limit, setLimit] = useState(BATCH);
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const matches: number[] = [];
  files.forEach(({ file }, index) => {
    if (remaining && isViewed(file)) return;
    const path = file.path.toLowerCase();
    const previous = file.oldPath?.toLowerCase();
    if (words.every(word => path.includes(word) || previous?.includes(word))) matches.push(index);
  });
  useLayoutEffect(() => { input.current?.focus(); }, []);
  useLayoutEffect(() => {
    if (results.current) results.current.scrollTop = 0;
    setLimit(BATCH);
  }, [query, remaining]);

  function navigate(event: KeyboardEvent<HTMLDivElement>) {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      onClose();
      return;
    }
    if (event.target === input.current && event.key === "Enter") {
      event.preventDefault();
      if (matches[0] !== undefined) onSelect(matches[0]);
      return;
    }
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    const buttons = Array.from(results.current!.querySelectorAll<HTMLButtonElement>("button"));
    const at = buttons.indexOf(event.target as HTMLButtonElement);
    if (at < 0 && event.target !== input.current) return;
    event.preventDefault();
    const next = event.key === "ArrowDown" ? at + 1 : at - 1;
    if (next < 0) input.current?.focus();
    else buttons[next]?.focus();
  }

  return <div className="review-finder" onKeyDown={navigate}>
    <div className="review-finder-bar">
      <label>
        <SearchIcon size={15} />
        <input ref={input} type="search" aria-label="Find a file in this diff" placeholder="File or folder"
          value={query} onChange={event => setQuery(event.target.value)} />
      </label>
      <button type="button" className="pr-wrap-toggle" aria-pressed={remaining} onClick={() => setRemaining(!remaining)}>Unviewed</button>
      <button type="button" className="icon-btn" aria-label="Close file search" title="Close (Esc)" onClick={onClose}><XIcon size={14} /></button>
    </div>
    <div className="review-finder-results" ref={results}>
      <span role="status" className={matches.length ? "sr-only" : "review-finder-empty"}>
        {matches.length ? `${matches.length} matching ${matches.length === 1 ? "file" : "files"}` :
          remaining && !words.length ? "All files viewed." : "No matching files."}
      </span>
      {matches.slice(0, limit).map(index => {
        const { file, key } = files[index]!;
        const slash = file.path.lastIndexOf("/");
        const folder = file.path.slice(0, slash + 1);
        const moved = file.oldPath !== file.path ? file.oldPath : undefined;
        const path = moved ? `${moved} → ${file.path}` : file.path;
        return <button type="button" key={key} title={path} className="review-finder-item" onClick={() => onSelect(index)}>
          <FileTypeIcon name={file.path} />
          <span className="review-finder-path">
            <span className="truncate">{file.path.slice(slash + 1)}</span>
            {folder || moved ? <span className="truncate">{moved ? `${moved} → ` : ""}{folder || "./"}</span> : null}
          </span>
          {isViewed(file) ? <span className="review-finder-viewed"><CheckIcon size={14} /><span className="sr-only">Viewed</span></span> : null}
          <span className="review-diff-stat">{file.binary ? "Binary" : <>
            {file.additions ? <span className="review-diff-add">+{file.additions}</span> : null}{" "}
            {file.deletions ? <span className="review-diff-del">−{file.deletions}</span> : null}
          </>}</span>
        </button>;
      })}
      {matches.length > limit ? <button type="button" className="chip" onClick={() => setLimit(limit + BATCH)}>Show more ({matches.length - limit} left)</button> : null}
    </div>
  </div>;
}
