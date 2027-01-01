import { displayPrefs } from "../../lib/display-prefs";
import { Fragment, memo, useLayoutEffect, useMemo, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from "react";
import { changedWords, modeChangeText, splitRows, type DiffFile, type DiffHunk, type DiffLine } from "@capsule/shared";
import { highlight, markRanges } from "../../lib/highlight";
import { DIFF_PAGE_ROWS, DiffPager } from "./DiffPager";
import { FileTypeIcon } from "./FileTypeIcon";
import { hunkPlace, hunkSection } from "./hunk-place";
import { hiddenLines, UNCHANGED_STEP, withUnchanged } from "../../lib/unchanged-lines";
import { ChevronDownIcon, ChevronUpIcon } from "./icons";
import "./diff-hunk.css";
import "./file-diff-viewed.css";

export function dirOf(path: string): string {
  const cut = path.lastIndexOf("/");
  return cut < 0 ? "" : path.slice(0, cut + 1);
}

export function nameOf(path: string): string {
  const cut = path.lastIndexOf("/");
  return cut < 0 ? path : path.slice(cut + 1);
}

// Memoize by text/path: collapsing a sibling or drafting a note should not
// tokenize the whole patch again. The highlighter emits React text, not HTML.
const DiffText = memo(function DiffText({ text, filePath, was, became }: {
  text: string;
  filePath: string;
  /** The line this one replaced, or the line that replaced it: the words that differ are marked. */
  was?: string;
  became?: string;
}) {
  const code = highlight(text || " ", filePath.split(".").pop());
  const words = was !== undefined ? changedWords(was, text).after : became !== undefined ? changedWords(text, became).before : [];
  return <>{words.length ? markRanges(code, words, "diff-word") : code}</>;
});

/** The other half of each edited line, as the side-by-side view pairs them. */
type LinePairs = ReadonlyMap<DiffLine, DiffLine>;

function LineText({ line, pairs, filePath }: { line: DiffLine; pairs: LinePairs; filePath: string }) {
  const other = pairs.get(line)?.text;
  return <>
    {line.kind === "context" ? <span className="diff-marker" aria-hidden> </span>
      : <span className="diff-marker" role="img" aria-label={line.kind === "add" ? "Added" : "Removed"}>{line.kind === "add" ? "+" : "−"}</span>}
    <DiffText text={line.text} filePath={filePath} was={line.kind === "add" ? other : undefined} became={line.kind === "del" ? other : undefined} />
    {line.noNewline ? <span className="diff-no-newline">No newline at end of file</span> : null}
  </>;
}

const STATUS_LABEL: Record<DiffFile["status"], string> = {
  added: "Added",
  deleted: "Deleted",
  renamed: "Renamed",
  modified: "Modified",
};

/**
 * Per-hunk controls for a diff that can act on its hunks. The heading row
 * becomes focusable so the keyboard can move between hunks and act on one.
 */
export interface HunkSlot {
  /** Controls drawn at the end of the heading of hunk `index` of the file. */
  render: (index: number) => ReactNode;
  /** The accessible name of the heading, such as "Hunk 2 of 5". */
  label: (index: number) => string;
}

/** What a diff draws under one of its lines, such as a review note; nothing for most lines. */
export type LineNote = (line: number, side: "left" | "right") => ReactNode;

/** Tab stops once per hunk; the arrow keys then move from line to line, so a long diff is not a thousand stops. */
function moveNoteButton(event: KeyboardEvent<HTMLButtonElement>) {
  const step = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
  if (!step || event.metaKey || event.ctrlKey || event.altKey) return;
  const buttons = Array.from(event.currentTarget.closest("[data-review-file], .file-diff")?.querySelectorAll<HTMLButtonElement>(".diff-gutter-add-btn") ?? []);
  event.preventDefault();
  event.stopPropagation();
  buttons[buttons.indexOf(event.currentTarget) + step]?.focus();
}

function NoteButton({ line, tabStop, onAdd }: { line: number; tabStop: boolean; onAdd: (extend: boolean) => void }) {
  return (
    <button
      type="button"
      className="diff-gutter-add-btn"
      tabIndex={tabStop ? 0 : -1}
      onKeyDown={moveNoteButton}
      aria-label={`Add review note on line ${line}`}
      onClick={(e) => {
        e.stopPropagation();
        onAdd(e.shiftKey);
      }}
      title="Add review note. ⇧-click stretches an open one to this line."
    >
      +
    </button>
  );
}

/** A diff that starts at the top of its file needs no heading to say so; one with controls always has them somewhere to sit. */
const hasHeading = (hunk: DiffHunk, slot?: HunkSlot) => Boolean(slot) || Math.max(hunk.oldStart, hunk.newStart) > 1;

/** Lines of the file the patch leaves out, a few at a time. */
function MoreLines({ hidden, below, onShow }: { hidden: number | "some"; below?: boolean; onShow: () => void }) {
  const label = hidden === "some" || hidden > UNCHANGED_STEP ? `Show ${UNCHANGED_STEP} more lines` : hidden === 1 ? "Show the line" : `Show the ${hidden} lines`;
  return <button type="button" className="icon-btn diff-more" aria-label={`${label} ${below ? "below" : "above"}`} title={`${label} ${below ? "below" : "above"}`} onClick={onShow}>
    {below ? <ChevronDownIcon size={13} /> : <ChevronUpIcon size={13} />}
  </button>;
}

function HunkHeading({ hunk, index, slot, more }: { hunk: DiffHunk; index: number; slot?: HunkSlot; more?: ReactNode }) {
  const section = hunkSection(hunk);
  // The line range stays whole; only the section after it gives way.
  const place = <>
    {more}
    <span className="diff-hunk-place" title={hunk.header}>
      <span className="diff-hunk-range">{hunkPlace(hunk) || hunk.header}</span>
      {section ? <code className="diff-hunk-section">{section}</code> : null}
    </span>
  </>;
  if (!slot) return <div className="diff-hunk-head">{place}</div>;
  return (
    <div className="diff-hunk-head" data-hunk={index} tabIndex={0} role="group" aria-label={slot.label(index)}>
      {place}
      {slot.render(index)}
    </div>
  );
}

function UnifiedHunk({
  hunk,
  index,
  slot,
  filePath,
  onAddComment,
  lineNote,
  found,
  pairs,
  more,
  extra,
}: {
  hunk: DiffHunk;
  index: number;
  slot?: HunkSlot;
  more?: ReactNode;
  extra?: ReadonlySet<DiffLine>;
  found?: DiffLine;
  pairs: LinePairs;
  filePath: string;
  onAddComment?: (filePath: string, line: number, side: "left" | "right", extend: boolean) => void;
  lineNote?: LineNote;
}) {
  return (
    <>
      {hasHeading(hunk, slot) ? <div className="diff-row diff-row--hunk"><HunkHeading hunk={hunk} index={index} slot={slot} more={more} /></div> : null}
      {hunk.lines.map((line, index) => {
        const lineNum = line.newLine ?? line.oldLine;
        const note = lineNum && lineNote ? lineNote(lineNum, line.kind === "del" ? "left" : "right") : null;
        return (
          <Fragment key={`${index}-${line.text.slice(0, 16)}`}>
          <div className={`diff-row diff-row--${line.kind}`}>
            <span className="diff-gutter">
              <span className="diff-gutter-num">{line.oldLine ?? ""}</span>
            </span>
            <span className="diff-gutter">
              <span className="diff-gutter-num">{line.newLine ?? ""}</span>
              {lineNum && onAddComment && !extra?.has(line) ? (
                <NoteButton line={lineNum} tabStop={index === 0} onAdd={(extend) => onAddComment(filePath, lineNum, line.kind === "del" ? "left" : "right", extend)} />
              ) : null}
            </span>
            <code className="diff-text" data-found={line === found ? "" : undefined}>
              <LineText line={line} pairs={pairs} filePath={filePath} />
            </code>
          </div>
          {note ? <div className="diff-line-note">{note}</div> : null}
          </Fragment>
        );
      })}
    </>
  );
}

function SplitCell({
  line,
  side,
  first = false,
  filePath,
  onAddComment,
  found,
  pairs,
}: {
  found?: DiffLine;
  pairs: LinePairs;
  line?: DiffLine;
  side: "left" | "right";
  /** Holds the hunk's one Tab stop. */
  first?: boolean;
  filePath: string;
  onAddComment?: (filePath: string, line: number, side: "left" | "right", extend: boolean) => void;
}) {
  const tone = line ? `diff-half--${line.kind}` : "diff-half--empty";
  const edge = side === "left" ? "diff-cell--edge" : "";
  const lineNum = side === "left" ? line?.oldLine : line?.newLine;
  // An unchanged line is in both columns, but it is still there: it is the new file's line, not a removed one.
  const target = line?.kind === "context" && line.newLine ? { line: line.newLine, side: "right" as const } : { line: lineNum, side };

  return (
    <>
      <span className={`diff-gutter ${tone}`}>
        <span className="diff-gutter-num">
          {line ? (lineNum ?? "") : ""}
        </span>
        {line && target.line && onAddComment ? (
          <NoteButton line={target.line} tabStop={first} onAdd={(extend) => onAddComment(filePath, target.line!, target.side, extend)} />
        ) : null}
      </span>
      <code className={`diff-text ${tone} ${edge}`} data-side={side} data-found={line && line === found ? "" : undefined}>{line ? <LineText line={line} pairs={pairs} filePath={filePath} /> : " "}</code>
    </>
  );
}

function SplitHunk({
  hunk,
  index,
  slot,
  rows,
  filePath,
  onAddComment,
  lineNote,
  found,
  pairs,
  more,
  extra,
}: {
  found?: DiffLine;
  pairs: LinePairs;
  more?: ReactNode;
  extra?: ReadonlySet<DiffLine>;
  hunk: DiffHunk;
  index: number;
  slot?: HunkSlot;
  rows: ReturnType<typeof splitRows>;
  filePath: string;
  onAddComment?: (filePath: string, line: number, side: "left" | "right", extend: boolean) => void;
  lineNote?: LineNote;
}) {
  return (
    <>
      {hasHeading(hunk, slot) ? <div className="diff-split-row diff-split-row--hunk"><HunkHeading hunk={hunk} index={index} slot={slot} more={more} /></div> : null}
      {rows.map((row, index) => {
        const left = row.left?.oldLine && lineNote ? lineNote(row.left.oldLine, "left") : null;
        const right = row.right?.newLine && lineNote ? lineNote(row.right.newLine, "right") : null;
        return (
          <Fragment key={index}>
            <div className="diff-split-row">
              <SplitCell
                line={row.left}
                side="left"
                found={found}
                pairs={pairs}
                first={index === 0 && Boolean(row.left)}
                filePath={filePath}
                onAddComment={extra?.has((row.right ?? row.left)!) ? undefined : onAddComment}
              />
              <SplitCell
                line={row.right}
                side="right"
                found={found}
                pairs={pairs}
                first={index === 0 && !row.left}
                filePath={filePath}
                onAddComment={extra?.has((row.right ?? row.left)!) ? undefined : onAddComment}
              />
            </div>
            {left ? <div className="diff-line-note">{left}</div> : null}
            {right ? <div className="diff-line-note">{right}</div> : null}
          </Fragment>
        );
      })}
    </>
  );
}

/** One line, and which step of the find asked for it. */
export interface FoundLine { line: DiffLine; step: number }

function FileDiffBody({ file, split, wrap, hunkSlot, onAddComment, lineNote, found, readWhole }: {
  readWhole?: () => Promise<DiffFile | undefined>;
  found?: FoundLine;
  file: DiffFile; split: boolean; wrap: boolean; hunkSlot?: HunkSlot;
  onAddComment?: (filePath: string, line: number, side: "left" | "right", extend: boolean) => void;
  lineNote?: LineNote;
}) {
  /* Kept while the file's changes stay as they were, so a refresh that brings the same ones leaves the lines open. */
  const [opened, setOpened] = useState<{ of: string; lines: DiffLine[]; asked: ReadonlyMap<number, number> }>();
  const shown = useMemo(() => {
    if (opened && opened.of === JSON.stringify(file.hunks)) return withUnchanged(file.hunks, opened.lines, opened.asked);
    return { hunks: file.hunks, hidden: readWhole ? hiddenLines(file.hunks) : [], extra: undefined };
    // Whether it can be read matters, not the function, which is new each time.
  }, [file, opened, !readWhole]);
  const showMore = async (index: number) => {
    const of = JSON.stringify(file.hunks);
    const kept = opened?.of === of ? opened : undefined;
    const lines = kept?.lines ?? (await readWhole?.())?.hunks[0]?.lines;
    if (lines) setOpened({ of, lines, asked: new Map(kept?.asked).set(index, (kept?.asked.get(index) ?? 0) + UNCHANGED_STEP) });
  };
  const more = (index: number, below = false) => shown.hidden[index] ? <MoreLines hidden={shown.hidden[index]!} below={below} onShow={() => void showMore(index)} /> : undefined;
  const prepared = useMemo(() => {
    let count = 0;
    const pairs = new Map<DiffLine, DiffLine>();
    const hunks = shown.hunks.map((hunk, index) => {
      const rows = splitRows(hunk);
      for (const { left, right } of rows) if (left && right && left !== right) pairs.set(left, right).set(right, left);
      const start = count;
      count += split ? rows.length : hunk.lines.length;
      return { hunk, index, rows, start, end: count };
    });
    return { hunks, count, pairs };
  }, [shown, split]);
  // Kept through a refresh, which brings a new object for the same file. The two layouts have different rows.
  const [asked, setAsked] = useState({ split, page: 0 });
  const pages = Math.ceil(prepared.count / DIFF_PAGE_ROWS);
  const page = asked.split === split ? Math.min(asked.page, Math.max(0, pages - 1)) : 0;
  // Once per step of a find, so a refresh does not pull the reader back to the match.
  useLayoutEffect(() => {
    if (!found) return;
    for (const { hunk, rows, start } of prepared.hunks) {
      const at = split ? rows.findIndex((row) => row.left === found.line || row.right === found.line) : hunk.lines.indexOf(found.line);
      if (at >= 0) setAsked({ split, page: Math.floor((start + at) / DIFF_PAGE_ROWS) });
    }
  }, [found?.step]);
  // A drag that starts in one column copies only that column.
  const holdColumn = (event: MouseEvent<HTMLDivElement>) => {
    if (split) event.currentTarget.dataset.selecting = (event.target as Element).closest<HTMLElement>("[data-side]")?.dataset.side ?? "";
  };
  const start = page * DIFF_PAGE_ROWS;
  const end = start + DIFF_PAGE_ROWS;
  return <>
    <DiffPager page={page} pages={pages} label="Diff rows" onChange={(page) => setAsked({ split, page })} />
    <div className={`file-diff-body ${split ? "is-split" : "is-unified"} ${wrap ? "is-wrapped" : "is-scrollable"}`} onMouseDown={holdColumn} tabIndex={wrap ? undefined : 0} role={wrap ? undefined : "region"} aria-label={wrap ? undefined : `Scrollable diff for ${file.path}`}>
      {prepared.hunks.filter((item) => item.end > start && item.start < end).map((item) => {
        const from = Math.max(0, start - item.start);
        const to = Math.min(item.end, end) - item.start;
        // A hunk continued from the previous page keeps its heading, not its controls.
        const slot = from === 0 ? hunkSlot : undefined;
        return split
          ? <SplitHunk key={item.index} more={from === 0 ? more(item.index) : undefined} extra={shown.extra} hunk={item.hunk} index={item.index} slot={slot} rows={item.rows.slice(from, to)} pairs={prepared.pairs} found={found?.line} filePath={file.path} onAddComment={onAddComment} lineNote={lineNote} />
          : <UnifiedHunk key={item.index} more={from === 0 ? more(item.index) : undefined} extra={shown.extra} hunk={{ ...item.hunk, lines: item.hunk.lines.slice(from, to) }} index={item.index} slot={slot} pairs={prepared.pairs} found={found?.line} filePath={file.path} onAddComment={onAddComment} lineNote={lineNote} />;
      })}
      {end >= prepared.count && more(file.hunks.length, true) ? <div className="diff-row diff-row--hunk"><div className="diff-hunk-head">{more(file.hunks.length, true)}</div></div> : null}
    </div>
  </>;
}

/** One file of a patch. */
export function FileDiff({
  file,
  split,
  wrap = true,
  defaultOpen = displayPrefs().diffFileState === "expanded",
  expanded,
  onExpandedChange,
  onAddComment,
  lineNote,
  hunkSlot,
  tools,
  headerActions,
  viewed = false,
  onViewedChange,
  headless = false,
  found,
  readWhole,
}: {
  /** The same file's diff with every line in it. With it, each block can show more of what is around it. */
  readWhole?: () => Promise<DiffFile | undefined>;
  /** The line a find is on: its page opens and the line is marked. */
  found?: FoundLine;
  file: DiffFile;
  split: boolean;
  wrap?: boolean;
  defaultOpen?: boolean;
  expanded?: boolean;
  onExpandedChange?: (open: boolean) => void;
  onAddComment?: (filePath: string, line: number, side: "left" | "right", extend: boolean) => void;
  lineNote?: LineNote;
  hunkSlot?: HunkSlot;
  /** File-wide controls shown above the hunks while the file is open. */
  tools?: ReactNode;
  /** Small buttons beside the header, such as Copy path; they show while the header is hovered or focused. */
  headerActions?: ReactNode;
  viewed?: boolean;
  /** Shows a "Viewed" checkbox in the file's header row. */
  onViewedChange?: (viewed: boolean) => void;
  /** Only the lines, for a place that already names the file and its counts. */
  headless?: boolean;
}) {
  const [localOpen, setOpen] = useState(defaultOpen);
  const open = headless || (expanded ?? localOpen);
  const label = STATUS_LABEL[file.status];
  const head = (
      <button
        type="button"
        className="file-diff-head"
        aria-expanded={open}
        onClick={() => onExpandedChange ? onExpandedChange(!open) : setOpen(!open)}
      >
        <span className="file-diff-caret" aria-hidden>
          {open ? (
            <svg width="12" height="12" viewBox="0 0 16 16" fill="currentColor">
              <path d="M4.427 7.427l3.396 3.396a.25.25 0 00.354 0l3.396-3.396A.25.25 0 0011.396 7H4.604a.25.25 0 00-.177.427z" />
            </svg>
          ) : (
            <svg width="12" height="12" viewBox="0 0 16 16" fill="currentColor">
              <path d="M6.427 4.427l3.396 3.396a.25.25 0 010 .354l-3.396 3.396A.25.25 0 016 11.396V4.604a.25.25 0 01.427-.177z" />
            </svg>
          )}
        </span>
        <FileTypeIcon name={file.path} />
        <span className="mono file-diff-path" title={file.path}>
          {/* The marks keep "src/" reading left to right inside the rtl box that ellipsizes its start. */}
          {dirOf(file.path) ? <span className="file-diff-dir">{`‎${dirOf(file.path)}‎`}</span> : null}
          <span className="file-diff-name">{nameOf(file.path)}</span>
        </span>
        {file.oldPath && file.status === "renamed" ? (
          <span className="file-diff-from mono" title={file.oldPath}>
            from {file.oldPath}
          </span>
        ) : null}
        {file.status !== "modified" ? (
          <span className={`file-diff-status file-diff-status--${file.status}`}>{label}</span>
        ) : null}
        {file.modeChange ? <span className="file-diff-status file-diff-mode" title={modeChangeText(file.modeChange)}>{modeChangeText(file.modeChange)}</span> : null}
        {file.converted ? <span className="file-diff-status file-diff-status--binary" title="A UTF-16 file, converted to be read. Its blocks cannot be kept or rejected one by one.">UTF-16</span> : null}
        {file.binary ? <span className="file-diff-status file-diff-status--binary">Binary</span> : (
          <span className="pr-diff-stat">
            {file.additions ? <span className="file-diff-chip file-diff-chip--add">+{file.additions}</span> : null}
            {file.deletions ? <span className="file-diff-chip file-diff-chip--del">−{file.deletions}</span> : null}
          </span>
        )}
      </button>
  );
  return (
    <section className={`file-diff ${open ? "is-open" : ""}${viewed ? " is-viewed" : ""}`}>
      {headless ? null : onViewedChange || headerActions ? (
        <div className="file-diff-head-row">
          {head}
          {headerActions ? <span className="file-diff-head-actions">{headerActions}</span> : null}
          {onViewedChange ? <label className="file-diff-viewed" title={viewed ? "Mark as not viewed" : "Mark as viewed and fold"}>
            <input type="checkbox" checked={viewed} onChange={(event) => onViewedChange(event.target.checked)}
              aria-label={`Viewed ${file.path}`} />
            <span>Viewed</span>
          </label> : null}
        </div>
      ) : head}
      {open ? (
        file.binary ? (
          <p className="faint file-diff-binary">Binary file — no text to show.</p>
        ) : file.hunks.length === 0 ? (
          <p className="faint file-diff-binary">
            {file.status === "renamed" ? "Renamed with no changes to its contents." : file.modeChange ? `${modeChangeText(file.modeChange)}. Its contents did not change.` : file.status === "added" || file.status === "deleted" ? "The file is empty." : "No changes to show."}
          </p>
        ) : (
          <>
            {tools}
            <FileDiffBody file={file} split={split} wrap={wrap} hunkSlot={hunkSlot} onAddComment={onAddComment} lineNote={lineNote} found={found} readWhole={readWhole} />
          </>
        )
      ) : null}
    </section>
  );
}
