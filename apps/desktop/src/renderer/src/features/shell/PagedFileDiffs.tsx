import { useMemo, useRef } from "react";
import type { DiffFile } from "@capsule/shared";
import { FileDiff, type HunkSlot, type LineNote } from "./FileDiff";
import { DIFF_PAGE_FILES, DIFF_PAGE_ROWS, MoreFiles } from "./DiffPager";
import { useKeptState } from "../../lib/kept-state";
import type { ViewedMarks } from "../review/useViewedFiles";

const NO_FOLDS: ReadonlyMap<string, boolean> = new Map();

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

export function PagedFileDiffs({ files, split, wrap = true, onAddComment, lineNote, hunkSlot, viewed, keep }: {
  files: DiffFile[]; split: boolean; wrap?: boolean;
  onAddComment?: (file: DiffFile, line: number, side: "left" | "right") => void;
  /** Notes to show under a file's lines. */
  lineNote?: (file: DiffFile) => LineNote;
  /** Per-hunk controls for one file, when the caller can act on its hunks. */
  hunkSlot?: (file: DiffFile) => HunkSlot | undefined;
  /** Per-file "Viewed" marks; a viewed file starts folded. */
  viewed?: ViewedMarks;
  /** Names the diff, so its folds and length are still there after the panel has shown something else. */
  keep?: string;
}) {
  const blocks = useMemo(() => {
    const keys = diffBlockKeys(files);
    return files.map((file, index) => ({ file, key: keys[index]! }));
  }, [files]);
  // A refresh brings new objects for the same files, so how far it was read and the folds are kept by name.
  const [shown, changeShown] = useKeptState(keep && `diff-shown:${keep}`, DIFF_PAGE_FILES);
  const [folds, changeFolds] = useKeptState(keep && `diff-folds:${keep}`, NO_FOLDS);
  const started = useRef(new Map<string, boolean>());
  const opensAtFirst = useMemo(() => {
    let budget = DIFF_PAGE_ROWS * 4;
    blocks.forEach(({ file, key }, index) => {
      const size = file.hunks.reduce((sum, hunk) => sum + hunk.lines.length, 0);
      const open = started.current.get(key) ?? (index < DIFF_PAGE_FILES && !viewed?.isViewed(file) && size <= budget);
      if (open) budget -= size;
      started.current.set(key, open);
    });
    return new Map(started.current);
  }, [blocks, viewed]);
  const isOpen = (key: string) => folds.get(key) ?? opensAtFirst.get(key) ?? false;
  const allOpen = blocks.every(({ key }) => isOpen(key));
  const viewedCount = viewed ? files.filter((file) => viewed.isViewed(file)).length : 0;
  const expand = (keys: string[], open: boolean) => changeFolds((previous) => new Map([...previous, ...keys.map((key) => [key, open] as const)]));
  return <div className="pr-file-diffs">
    {/* One file folds from its own header, so it needs no controls for the list. */}
    {files.length > 1 || viewed ? <div className="diff-list-controls">
      {viewed ? <span className="diff-viewed-count" role="status">{viewedCount} of {files.length} viewed</span> : null}
      {files.length > 1 ? <button type="button" className="chip" onClick={() => expand(blocks.map(({ key }) => key), !allOpen)}>
        {allOpen ? "Collapse all" : "Expand all"}
      </button> : null}
    </div> : null}
    {blocks.slice(0, shown).map(({ file, key }) => <FileDiff key={key} file={file} split={split} wrap={wrap}
      expanded={isOpen(key)} onExpandedChange={(open) => expand([key], open)} onAddComment={onAddComment ? (_path, line, side) => onAddComment(file, line, side) : undefined} lineNote={lineNote?.(file)} hunkSlot={hunkSlot?.(file)}
      viewed={viewed?.isViewed(file)}
      onViewedChange={viewed ? (next) => { viewed.mark(file, next); expand([key], !next); } : undefined} />)}
    <MoreFiles shown={shown} total={files.length} onMore={(next) => changeShown(() => next)} />
  </div>;
}
