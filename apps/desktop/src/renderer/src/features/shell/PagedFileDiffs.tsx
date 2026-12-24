import { useMemo, useState } from "react";
import type { DiffFile } from "@capsule/shared";
import { FileDiff, type HunkSlot, type LineNote } from "./FileDiff";
import { DIFF_PAGE_FILES, DIFF_PAGE_ROWS, DiffPager } from "./DiffPager";
import type { ViewedMarks } from "../review/useViewedFiles";

/** A file-to-symlink change contains separate delete/add blocks at one path. */
export function diffBlockKeys(files: readonly DiffFile[]): string[] {
  const occurrences = new Map<string, number>();
  return files.map((file) => {
    const identity = JSON.stringify([file.oldPath, file.path, file.status]);
    const occurrence = occurrences.get(identity) ?? 0;
    occurrences.set(identity, occurrence + 1);
    return JSON.stringify([identity, occurrence]);
  });
}

export function PagedFileDiffs({ files, split, wrap = true, onAddComment, lineNote, hunkSlot, viewed }: {
  files: DiffFile[]; split: boolean; wrap?: boolean;
  onAddComment?: (file: DiffFile, line: number, side: "left" | "right") => void;
  /** Notes to show under a file's lines. */
  lineNote?: (file: DiffFile) => LineNote;
  /** Per-hunk controls for one file, when the caller can act on its hunks. */
  hunkSlot?: (file: DiffFile) => HunkSlot | undefined;
  /** Per-file "Viewed" marks; a viewed file starts folded. */
  viewed?: ViewedMarks;
}) {
  const blocks = useMemo(() => {
    const keys = diffBlockKeys(files);
    return files.map((file, index) => ({ file, key: keys[index]! }));
  }, [files]);
  const initial = useMemo(() => {
    let budget = DIFF_PAGE_ROWS * 4;
    const expanded = new Set<string>();
    for (const { file, key } of blocks.slice(0, DIFF_PAGE_FILES)) {
      if (viewed?.isViewed(file)) continue;
      const size = file.hunks.reduce((sum, hunk) => sum + hunk.lines.length, 0);
      if (size <= budget) { expanded.add(key); budget -= size; }
    }
    return { files, page: 0, expanded };
  }, [files, blocks, viewed]);
  const [stored, setStored] = useState(initial);
  const state = stored.files === files ? stored : initial;
  const visible = blocks.slice(state.page * DIFF_PAGE_FILES, (state.page + 1) * DIFF_PAGE_FILES);
  const allOpen = visible.every(({ key }) => state.expanded.has(key));
  const viewedCount = viewed ? files.filter((file) => viewed.isViewed(file)).length : 0;
  const expand = (paths: string[], open: boolean) => {
    setStored((previous) => {
      const current = previous.files === files ? previous : initial;
      const expanded = new Set(current.expanded);
      for (const path of paths) { if (open) expanded.add(path); else expanded.delete(path); }
      return { ...current, expanded };
    });
  };
  return <div className="pr-file-diffs">
    <div className="diff-list-controls">
      <DiffPager page={state.page} pages={Math.ceil(files.length / DIFF_PAGE_FILES)} label="Files" onChange={(page) => setStored({ ...state, page })} />
      {viewed ? <span className="diff-viewed-count" role="status">{viewedCount} of {files.length} viewed</span> : null}
      <button type="button" className="chip" onClick={() => expand(visible.map(({ key }) => key), !allOpen)}>
        {allOpen ? "Collapse" : "Expand"} {files.length > DIFF_PAGE_FILES ? "page" : "all"}
      </button>
    </div>
    {visible.map(({ file, key }) => <FileDiff key={key} file={file} split={split} wrap={wrap}
      expanded={state.expanded.has(key)} onExpandedChange={(open) => expand([key], open)} onAddComment={onAddComment ? (_path, line, side) => onAddComment(file, line, side) : undefined} lineNote={lineNote?.(file)} hunkSlot={hunkSlot?.(file)}
      viewed={viewed?.isViewed(file)}
      onViewedChange={viewed ? (next) => { viewed.mark(file, next); expand([key], !next); } : undefined} />)}
  </div>;
}
