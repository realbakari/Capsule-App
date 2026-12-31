import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import {
  allHunks,
  DIFF_SCOPES,
  hunkActions,
  hunkStage,
  reverseHunkApply,
  OPEN_IN_DEFAULT_APP,
  parseUnifiedDiff,
  type DiffFile,
  type DiffPlace,
  type DiffScope,
  type HunkAction,
  type OmittedDiffFile,
  type ReviewFileDiffs,
  designNotes,
  diffPlace,
  inDiff as diffShows,
} from "@capsule/shared";
import { displayPrefs } from "../../lib/display-prefs";
import { useKeptState } from "../../lib/kept-state";
import { formatUserError } from "../../lib/errors";
import { clearReviewComments, clearReviewDrafts, reviewCommentsBlock, sameLine, startReviewDraft, useReviewComments, useReviewDrafts } from "../../lib/review-comments";
import { hidesTests, isLockFile, isTestPath, rememberHideTests, rememberIgnoreWhitespace, useReviewChoices, type ReviewSelection } from "../../lib/review-scope";
import { findSummary } from "../../lib/browser-find";
import { findOffsets, findRanges, paintMatches, usePaneFind } from "../../lib/pane-find";
import { useToasts } from "../../lib/toasts";
import { useWorkspace } from "../../lib/workspace";
import { DIFF_PAGE_FILES, MoreFiles } from "../shell/DiffPager";
import { FileDiff } from "../shell/FileDiff";
import { FindBar } from "../shell/FindBar";
import { fileRowAbsolutePath } from "../shell/file-row-actions";
import { ChevronsDownUpIcon, ChevronsUpDownIcon, CopyIcon, ExternalLinkIcon, PencilIcon, RefreshIcon, SearchIcon } from "../shell/icons";
import { copyText } from "../share/copy-text";
import { DesignNotes } from "./DesignNotes";
import { ReviewFileFinder } from "./ReviewFileFinder";
import { ReviewViewMenu } from "./ReviewViewMenu";
import { DraftNote, NotesTray, OmittedFiles, SavedNote } from "./ReviewNotes";
import { turnNote } from "../../lib/turn-outcomes";
import { diffBlockKeys } from "../shell/PagedFileDiffs";
import { HunkTools, type HunkProgress } from "./HunkTools";
import { useViewedFiles } from "./useViewedFiles";

interface Reading {
  files: DiffFile[];
  staged: Map<string, DiffFile>;
  unstaged: Map<string, DiffFile>;
  /** Shown instead of the empty message, such as why a turn has no diff. */
  note?: string;
  /** Changed files the read listed without a patch. */
  omitted?: OmittedDiffFile[];
}

const EMPTY: Record<DiffScope, string> = {
  uncommitted: "No uncommitted changes.",
  staged: "Nothing is staged.",
  unstaged: "No unstaged changes.",
  turn: "This turn changed no files.",
  branch: "No changes on this branch yet.",
  commit: "This commit changed no files.",
};

const NO_FOLDS: ReadonlyMap<string, boolean> = new Map();

const KEYS: Partial<Record<string, HunkAction>> = { k: "keep", x: "reject", u: "unstage" };

/* Side by side needs room for two columns of code; below this the side panel shows one. */
const SPLIT_MIN_WIDTH = 640;

/** The Settings default applies where it fits; a choice made in Review holds for that conversation until Capsule quits. */
function reviewSplit(override: boolean | undefined, preferSplit: boolean, width: number): boolean {
  return override ?? (preferSplit && width >= SPLIT_MIN_WIDTH);
}

function byPath(text: string): Map<string, DiffFile> {
  return new Map(parseUnifiedDiff(text).map((file) => [file.path, file]));
}

/** Where the file first changed: the new line, the one a removal left behind, or the last line when the end was removed. */
function firstChange(file: DiffFile): number | undefined {
  const lines = file.hunks[0]?.lines ?? [];
  return (lines.slice(lines.findIndex((line) => line.kind !== "context")).find((line) => line.newLine) ?? lines.findLast((line) => line.newLine))?.newLine;
}

type Api = ReturnType<typeof useWorkspace>["api"];

async function readScope(api: Api, projectId: string, sessionId: string | undefined, selection: ReviewSelection, path: string | undefined, ignoreWhitespace: boolean): Promise<Reading & { base?: string }> {
  const none = { staged: new Map<string, DiffFile>(), unstaged: new Map<string, DiffFile>() };
  const options = { ignoreWhitespace };
  if (selection.kind === "turn") {
    if (!selection.runId) return { ...none, files: [], note: "No turn in this conversation has saved changes yet." };
    const result = await api.turnDiff(selection.runId, { relative: path, ignoreWhitespace });
    if (result.available === false) return { ...none, files: [], note: "This turn has no earlier saved snapshot to compare against, so its changes cannot be told apart from what came before it." };
    return { ...none, files: parseUnifiedDiff(result.patch), note: turnNote(result) };
  }
  if (selection.kind === "uncommitted") {
    const [shown, staged, unstaged] = await Promise.all([
      api.gitScopedDiff(projectId, "uncommitted", path, sessionId, options),
      api.gitScopedDiff(projectId, "staged", path, sessionId, options),
      api.gitScopedDiff(projectId, "unstaged", path, sessionId, options),
    ]);
    return { files: parseUnifiedDiff(shown.patch), staged: byPath(staged.patch), unstaged: byPath(unstaged.patch), omitted: shown.omitted };
  }
  if (selection.kind === "commit" && !selection.oid) return { ...none, files: [], note: "This branch has no commits of its own since it left its base." };
  const scoped = selection.kind === "branch" ? { ...options, base: selection.base } : selection.kind === "commit" ? { ...options, commit: selection.oid } : options;
  const result = await api.gitScopedDiff(projectId, selection.kind, path, sessionId, scoped);
  return { ...none, files: parseUnifiedDiff(result.patch), base: selection.kind === "branch" ? result.base : undefined, omitted: result.omitted };
}

/**
 * Review's diff: one scope of the checkout's changes or one saved turn, with
 * Keep, Reject and Unstage on each hunk where the scope allows them, and a
 * Viewed mark per file. Acting refreshes the diff in place; a refusal leaves
 * everything as it was and says why on the hunk.
 */
export function ReviewDiff({ projectId, sessionId, thread, selection, ignoreWhitespace, path, onShowAll, onShowFile, headerTools }: {
  projectId: string;
  sessionId?: string;
  /** Whose Viewed marks these are: the conversation, or the project without one. */
  thread: string;
  selection: ReviewSelection;
  ignoreWhitespace: boolean;
  /** One file, when chosen in the changed-files list; otherwise the whole scope. */
  path?: string;
  onShowAll: () => void;
  /** Read one file on its own, such as one left out of a large change. */
  onShowFile?: (path: string) => void;
  /** More buttons for a file's header, such as Stage and Discard. */
  headerTools?: (file: DiffFile) => ReactNode;
}) {
  const { api, openFile, git, fileRevision, reloadGit, gitApplyHunk, setConfirm, project, session, settings, setDraft, setNotice } = useWorkspace();
  const toasts = useToasts();
  useReviewChoices();
  const hideTests = hidesTests(thread);
  const comments = useReviewComments(thread);
  const drafts = useReviewDrafts(thread);
  const folder = session?.workingDirectory ?? project?.workingDirectory;
  const copyPath = (relative: string) => { copyText(relative).catch((error: unknown) => setNotice(formatUserError(error))); };
  // Git names files from the top of the repository, which can be above the project's folder.
  const prefix = git?.prefix ?? "";
  const absolute = (file: string) => folder && file.startsWith(prefix) ? fileRowAbsolutePath({ root: folder, path: file.slice(prefix.length) }) : undefined;
  const openInEditor = folder && api.isDesktop !== false ? (relative: string, line?: number) => {
    api.openInApp(settings?.openInFavorite ?? OPEN_IN_DEFAULT_APP, projectId, sessionId, absolute(relative) ?? relative, line)
      .catch((error: unknown) => setNotice(formatUserError(error)));
  } : undefined;
  const readWhole = async (relative: string) => {
    const options = { ignoreWhitespace, whole: true };
    try {
      const result = selection.kind === "turn" ? await api.turnDiff(selection.runId!, { ...options, relative })
        : await api.gitScopedDiff(projectId, selection.kind, relative, sessionId, { ...options, ...(selection.kind === "branch" ? { base: selection.base } : selection.kind === "commit" ? { commit: selection.oid } : {}) });
      return parseUnifiedDiff(result.patch)[0];
    } catch (error) { setNotice(formatUserError(error)); return undefined; }
  };
  const sendNotes = () => {
    const block = reviewCommentsBlock(comments, inDiff);
    setDraft((current) => current.trim() ? `${current.trimEnd()}\n\n${block}` : block);
    clearReviewComments(thread);
    requestAnimationFrame(() => document.querySelector<HTMLTextAreaElement>("textarea.composer-field")?.focus());
  };
  // Staging a file from the list, or an agent editing one, changes the status; read again.
  const changes = JSON.stringify(git?.files ?? []);
  const scope: DiffScope = selection.kind;
  const viewed = useViewedFiles(thread);
  const readOnly = api.isDesktop === false;
  const key = JSON.stringify([projectId, sessionId, selection, path, ignoreWhitespace]);
  const [reading, setReading] = useState<{ key: string; value?: Reading & { base?: string }; error?: string }>();
  const [reload, setReload] = useState(0);
  const [progress, setProgress] = useState<Record<string, HunkProgress>>({});
  const [folds, changeFolds] = useKeptState(`review-folds:${key}`, NO_FOLDS);
  const [reach, changeReach] = useKeptState(`review-shown:${key}`, DIFF_PAGE_FILES);
  const reachFile = (index: number) => changeReach((current) => Math.max(current, index + 1));
  const [finder, setFinder] = useState<string>();
  const finderButton = useRef<HTMLButtonElement>(null);
  /** A file to bring into view: its place in the list. */
  const [reveal, setReveal] = useState<{ at: number }>();
  const root = useRef<HTMLDivElement>(null);
  const refocus = useRef<{ path: string; index: number } | undefined>(undefined);
  const [layout, changeLayout] = useKeptState<boolean | undefined>(`review-split:${thread}`, undefined);
  const [wrap, changeWrap] = useKeptState(`review-wrap:${thread}`, true);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const node = root.current;
    if (!node) return;
    setWidth(node.clientWidth);
    const observer = new ResizeObserver(() => setWidth(node.clientWidth));
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  const split = reviewSplit(layout, displayPrefs().diffLayout === "split", width);

  useEffect(() => {
    let current = true;
    // A refresh after an action keeps the old reading on screen, so nothing
    // jumps; a new scope or file starts from a loading state.
    setReading((previous) => previous?.key === key ? previous : undefined);
    readScope(api, projectId, sessionId, selection, path, ignoreWhitespace).then(
      (value) => { if (current) { setReading({ key, value }); setProgress({}); } },
      // The diff already on screen stays, with the reason above it.
      (error) => { if (current) setReading((previous) => ({ key, value: previous?.key === key ? previous.value : undefined, error: formatUserError(error) })); },
    );
    return () => { current = false; };
    // `selection` and the rest are part of `key`.
  }, [api, key, reload, changes, fileRevision]);

  const current = reading?.key === key ? reading : undefined;
  const files = current?.value?.files;
  // While a read is under way nothing is known to have left the diff.
  const inDiff = (note: DiffPlace) => !files || diffShows(files, note);
  const totals = useMemo(() => (files ?? []).reduce((sum, file) => ({ additions: sum.additions + file.additions, deletions: sum.deletions + file.deletions }), { additions: 0, deletions: 0 }), [files]);
  const design = useMemo(() => settings?.builtInGuides ? designNotes(files ?? []) : [], [files, settings?.builtInGuides]);
  const blockKeys = useMemo(() => diffBlockKeys(files ?? []), [files]);

  useLayoutEffect(() => {
    const target = refocus.current;
    if (!target || !files || !root.current) return;
    refocus.current = undefined;
    const owner = Array.from(root.current.querySelectorAll<HTMLElement>("[data-review-file]")).find((element) => element.dataset.reviewFile === target.path);
    const heads = Array.from((owner ?? root.current).querySelectorAll<HTMLElement>("[data-hunk]"));
    (heads[Math.min(target.index, heads.length - 1)] ?? root.current.querySelector<HTMLElement>("[data-hunk]"))?.focus({ preventScroll: true });
  }, [files]);

  const diffsFor = (file: DiffFile): ReviewFileDiffs => ({
    shown: file,
    staged: current?.value?.staged.get(file.path),
    unstaged: current?.value?.unstaged.get(file.path),
  });

  function act(file: DiffFile, hunks: number[], action: HunkAction, slot: string) {
    const plan = hunkActions(scope, diffsFor(file), hunks)[action];
    if (!plan || readOnly) return;
    const run = async () => {
      setProgress((value) => ({ ...value, [slot]: { busy: action } }));
      try {
        await gitApplyHunk(plan);
        refocus.current = { path: file.path, index: hunks[0] ?? 0 };
        setReload((value) => value + 1);
        if (action === "reject") {
          toasts.show({
            key: `reject:${slot}`,
            title: `Rejected ${hunks.length === 1 ? "a change" : `${hunks.length} changes`} in ${file.path}`,
            action: { label: "Undo", undo: true, run: async () => {
              try {
                await gitApplyHunk(reverseHunkApply(plan));
                setReload((value) => value + 1);
              } catch (error) {
                setNotice(`Could not bring the change back to ${file.path}. ${formatUserError(error)}`);
              }
            } },
          });
        }
      } catch (error) {
        setProgress((value) => ({ ...value, [slot]: { error: formatUserError(error) } }));
      }
    };
    const whole = hunks.length === file.hunks.length;
    if (action === "reject" && (file.status === "added" || (whole && file.hunks.length > 1))) {
      setConfirm({
        title: file.status === "added" ? `Delete “${file.path}”?` : `Reject every change to “${file.path}”?`,
        detail: file.status === "added"
          ? "This new file is removed. Git has no copy of it, but Undo brings it back while the notice is on screen."
          : scope === "unstaged" ? "Only what is not staged is undone. Anything staged in this file stays as it is."
          : "The file goes back to how it stands in the last commit.",
        danger: true,
        confirmLabel: file.status === "added" ? "Delete file" : "Reject all",
        onConfirm: () => { setConfirm(undefined); void run(); },
      });
      return;
    }
    void run();
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.metaKey || event.ctrlKey || event.altKey || !root.current) return;
    const head = (event.target as HTMLElement).closest<HTMLElement>("[data-hunk]");
    if (!head) return;
    const heads = Array.from(root.current.querySelectorAll<HTMLElement>("[data-hunk]"));
    const at = heads.indexOf(head);
    const move = event.key === "j" || event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
    if (move) {
      event.preventDefault();
      heads[at + move]?.focus();
      heads[at + move]?.scrollIntoView({ block: "nearest" });
      return;
    }
    const action = KEYS[event.key.toLowerCase()];
    const owner = head.closest<HTMLElement>("[data-review-file]")?.dataset.reviewFile;
    const file = files?.find((item) => item.path === owner);
    if (!action || !file) return;
    event.preventDefault();
    const index = Number(head.dataset.hunk);
    act(file, [index], action, `${file.path}\0${index}`);
  }

  // A whitespace-blind diff is not the patch git would apply, so hunks act only on the full diff.
  const actsOnHunks = !readOnly && !ignoreWhitespace && (scope === "uncommitted" || scope === "staged" || scope === "unstaged");
  const everyFile = (files ?? []).map((file, index) => ({ file, key: blockKeys[index]! }));
  const tests = everyFile.filter(({ file }) => isTestPath(file.path)).length;
  const visible = hideTests && !path ? everyFile.filter(({ file }) => !isTestPath(file.path)) : everyFile;
  const omitted = current?.value?.omitted ?? [];
  // A file's own fold wins; otherwise a viewed file starts folded, and so does a lock file beside others.
  const isOpen = (file: DiffFile, block: string) => folds.get(block) ?? !(viewed.isViewed(file) || (visible.length > 1 && isLockFile(file.path)));
  const allOpen = visible.every(({ file, key: block }) => isOpen(file, block));
  const foldLabel = allOpen ? "Collapse all" : "Expand all";
  const fold = (block: string, open: boolean) => changeFolds((current) => new Map(current).set(block, open));
  /** Viewed folds a file by itself, so one that changes later, and is no longer viewed, opens again. */
  const markViewed = (file: DiffFile, block: string, next: boolean) => {
    viewed.mark(file, next);
    changeFolds((current) => { const rest = new Map(current); rest.delete(block); return rest; });
  };

  const [finding, closeFind] = usePaneFind(root);
  const [query, setQuery] = useState("");
  const [step, setStep] = useState({ at: 0, count: 0 });
  /** Every line holding the words, folded files and those further down included. */
  const linesWith = (text: string) => text.trim() ? visible.flatMap(({ file, key: block }, index) =>
    file.hunks.flatMap((hunk) => hunk.lines.filter((line) => findOffsets(line.text, text).length).map((line) => ({ line, block, index })))) : [];
  const found = finding ? linesWith(query) : [];
  const foundAt = found.length ? Math.min(step.at, found.length - 1) : -1;
  function goToMatch(at: number, matches = found) {
    const match = matches[at];
    setStep(({ count }) => ({ at: Math.max(0, at), count: count + 1 }));
    if (!match) return;
    reachFile(match.index);
    fold(match.block, true);
  }
  useEffect(() => {
    if (step.count) root.current?.querySelector("[data-found]")?.scrollIntoView({ block: "center" });
  }, [step]);
  useEffect(() => {
    const node = root.current;
    if (!finding || !query.trim() || !node) return;
    let clear = () => {};
    let frame = 0;
    const paint = () => {
      frame = 0;
      const ranges = Array.from(node.querySelectorAll(".diff-row:not(.diff-row--hunk) .diff-text, .diff-text[data-side]")).flatMap((line) => findRanges(line, query));
      const current = ranges.find((range) => range.startContainer.parentElement?.closest("[data-found]"));
      clear = paintMatches(ranges, current);
    };
    const later = () => { frame ||= requestAnimationFrame(paint); };
    later();
    // Files open, more of them load and refreshes arrive while find is open.
    const observer = new MutationObserver(later);
    observer.observe(node, { subtree: true, childList: true, attributes: true, attributeFilter: ["data-found"] });
    return () => { observer.disconnect(); cancelAnimationFrame(frame); clear(); };
  }, [finding, query]);

  function jumpToFile(index: number) {
    setReveal({ at: index });
    reachFile(index);
    fold(visible[index]!.key, true);
    setFinder(undefined);
  }
  useLayoutEffect(() => {
    if (!reveal) return;
    const button = root.current?.querySelectorAll<HTMLButtonElement>("[data-review-file] .file-diff-head")[reveal.at];
    button?.focus({ preventScroll: true });
    button?.scrollIntoView({ block: "start" });
  }, [reveal]);

  // With no change and nothing narrowing the view, the bar would hold one lone button.
  const nothing = Boolean(current?.value) && !files?.length && !omitted.length && !path && !ignoreWhitespace;
  return (
    <div className="panel-diff-section review-diff" ref={root} onKeyDown={onKeyDown}>
      <h4 className="sr-only">Diff</h4>
      {!nothing && <div className="review-diff-bar">
        {files?.length ? <>
          <span className="review-diff-stat" aria-label={`${files.length} ${files.length === 1 ? "file" : "files"}, ${totals.additions} added lines, ${totals.deletions} removed lines`}>
            {files.length} {files.length === 1 ? "file" : "files"} <span className="review-diff-add">+{totals.additions}</span> <span className="review-diff-del">−{totals.deletions}</span>
          </span>
          <span className="diff-viewed-count" role="status">{visible.filter(({ file }) => viewed.isViewed(file)).length} of {visible.length} viewed</span>
        </> : null}
        {path ? <button type="button" className="chip" onClick={onShowAll} title={`Showing ${path}`}>All files</button> : null}
        <span className="review-diff-tools">
          {visible.length > 1 ? (
            <button ref={finderButton} type="button" className="icon-btn" aria-label="Jump to file" title="Jump to file" aria-expanded={finder === key}
              onClick={() => setFinder(finder === key ? undefined : key)}>
              <SearchIcon size={14} />
            </button>
          ) : null}
          {visible.length > 0 ? (
            <button type="button" className="icon-btn" aria-label={foldLabel} title={foldLabel}
              onClick={() => changeFolds((current) => new Map([...current, ...visible.map(({ key: block }) => [block, !allOpen] as const)]))}>
              {allOpen ? <ChevronsDownUpIcon size={14} /> : <ChevronsUpDownIcon size={14} />}
            </button>
          ) : null}
          <button type="button" className="icon-btn" aria-label="Refresh diff" title="Refresh diff" onClick={() => void reloadGit()}><RefreshIcon size={14} /></button>
          {files?.length || ignoreWhitespace ? <ReviewViewMenu split={split} onSplit={(value) => changeLayout(() => value)} narrow={width < SPLIT_MIN_WIDTH} wrap={wrap} onWrap={(value) => changeWrap(() => value)}
            ignoreWhitespace={ignoreWhitespace} onIgnoreWhitespace={(value) => rememberIgnoreWhitespace(thread, value, settings?.diffIgnoreWhitespace ?? false)}
            tests={path ? 0 : tests} hideTests={hideTests} onHideTests={(value) => rememberHideTests(thread, value)} /> : null}
        </span>
      </div>}
      {finding ? <FindBar label="Find in changes" asked={finding} query={query} summary={findSummary({ activeMatchOrdinal: foundAt + 1, matches: found.length }, query)}
        onQuery={(text) => { setQuery(text); goToMatch(0, linesWith(text)); }}
        onStep={(delta) => goToMatch(found.length ? (foundAt + delta + found.length) % found.length : 0)}
        onClose={() => { closeFind(); root.current?.closest<HTMLElement>("[data-find-pane]")?.focus({ preventScroll: true }); }} /> : null}
      {current?.value?.base ? <p className="faint review-diff-note">Since this branch left {current.value.base}.</p> : null}
      {readOnly && (scope === "uncommitted" || scope === "staged" || scope === "unstaged") ? <p className="faint review-diff-note">Keep and Reject are available on the host.</p> : null}
      {!readOnly && ignoreWhitespace && (scope === "uncommitted" || scope === "staged" || scope === "unstaged") ? <p className="faint review-diff-note">Whitespace is hidden. Turn off Ignore whitespace under View to keep or reject hunks.</p> : null}
      {(comments.length > 0 || drafts.length > 0) && !readOnly ? <NotesTray thread={thread} comments={comments} drafts={drafts} inDiff={inDiff} onSend={sendNotes} onDiscard={() => { clearReviewComments(thread); clearReviewDrafts(thread); }} /> : null}
      {current?.error && current.value ? <p className="faint review-diff-note" role="alert">This diff may be out of date. {current.error}</p> : null}
      {!current ? (
        <div className="review-diff-loading" role="status" aria-label="Loading diff">
          {[52, 38, 64].map((size) => <span key={size} className="review-diff-skeleton" style={{ width: `${size}%` }} />)}
        </div>
      ) : current.error && !current.value ? (
        <div className="review-diff-error" role="alert">
          <p>{current.error}</p>
          <button type="button" className="chip" onClick={() => setReload((value) => value + 1)}>Try again</button>
        </div>
      ) : !files?.length ? (
        omitted.length ? <OmittedFiles omitted={omitted} path={path} onShow={onShowFile} onOpen={openInEditor} /> : (
          <div className="panel-empty" role="status"><p>{current.value?.note ?? (path ? `No ${DIFF_SCOPES.find((item) => item.id === scope)!.label.toLowerCase()} changes in ${path}.` : ignoreWhitespace ? "No changes besides whitespace." : EMPTY[scope])}</p>
            {nothing && <button type="button" className="chip" onClick={() => void reloadGit()}>Refresh</button>}</div>
        )
      ) : (
        <div className="review-diff-files">
          {current.value?.note ? <p className="faint review-diff-note">{current.value.note}</p> : null}
          <DesignNotes thread={thread} notes={design.filter((note) => !comments.some((comment) => sameLine(comment, note)))} readOnly={readOnly}
            onShow={(note) => { const at = visible.findIndex(({ file }) => file.path === note.path); if (at >= 0) jumpToFile(at); }} />
          {finder === key && visible.length > 1 ? (
            <ReviewFileFinder files={visible} isViewed={viewed.isViewed} onSelect={jumpToFile}
              onClose={() => { setFinder(undefined); finderButton.current?.focus(); }} />
          ) : null}
          {visible.slice(0, reach).map(({ file, key: block }) => {
            const diffs = diffsFor(file);
            const everything = allHunks(file);
            const fileActions = actsOnHunks ? Object.keys(hunkActions(scope, diffs, everything)) as HunkAction[] : [];
            const fileSlot = `${file.path}\0all`;
            return (
              <div key={`${key}\0${block}`} data-review-file={file.path}>
                <FileDiff
                  file={file}
                  split={split}
                  wrap={wrap}
                  found={found[foundAt]?.block === block ? { line: found[foundAt]!.line, step: step.count } : undefined}
                  expanded={isOpen(file, block)}
                  onExpandedChange={(open) => fold(block, open)}
                  readWhole={file.status === "modified" && !file.converted ? () => readWhole(file.path) : undefined}
                  viewed={viewed.isViewed(file)}
                  onViewedChange={(next) => markViewed(file, block, next)}
                  headerActions={<>
                    {headerTools?.(file)}
                    <button type="button" className="icon-btn" title="Copy path" aria-label={`Copy path of ${file.path}`} onClick={() => copyPath(file.path)}><CopyIcon size={13} /></button>
                    {openInEditor && file.status !== "deleted" && absolute(file.path) ? <button type="button" className="icon-btn" title="Edit in Files" aria-label={`Edit ${file.path} in Files`} onClick={() => openFile(`${absolute(file.path)}:${firstChange(file) ?? 1}`)}><PencilIcon size={13} /></button> : null}
                    {openInEditor && file.status !== "deleted" && absolute(file.path) ? <button type="button" className="icon-btn" title="Open in editor" aria-label={`Open ${file.path} in editor`} onClick={() => openInEditor(file.path, firstChange(file))}><ExternalLinkIcon size={13} /></button> : null}
                  </>}
                  onAddComment={readOnly ? undefined : (_path, line, side, extend) => { const target = diffPlace(file, line, side); if (target) startReviewDraft(thread, target, extend); }}
                  lineNote={(line, side) => {
                    if (readOnly || (!comments.length && !drafts.length)) return null;
                    const target = diffPlace(file, line, side);
                    // Side by side asks for an unchanged line once per column; it is one line, noted once.
                    if (!target || target.side !== side) return null;
                    const here = comments.filter((comment) => sameLine(comment, target));
                    const unfinished = drafts.filter((draft) => sameLine(draft, target));
                    if (!here.length && !unfinished.length) return null;
                    return <>
                      {here.map((comment) => <SavedNote key={comment.id} thread={thread} comment={comment} />)}
                      {unfinished.map((draft) => <DraftNote key={draft.id} thread={thread} draft={draft} />)}
                    </>;
                  }}
                  tools={fileActions.length > 0 && file.hunks.length !== 1 ? (
                    <div className="file-diff-tools">
                      <HunkTools actions={fileActions} scopeLabel="all" progress={progress[fileSlot]}
                        onAct={(action) => act(file, everything, action, fileSlot)} onRetry={() => setReload((value) => value + 1)} />
                    </div>
                  ) : undefined}
                  hunkSlot={actsOnHunks ? {
                    label: (index) => `Hunk ${index + 1} of ${file.hunks.length} in ${file.path}`,
                    render: (index) => {
                      const slot = `${file.path}\0${index}`;
                      return (
                        <HunkTools
                          actions={Object.keys(hunkActions(scope, diffs, [index])) as HunkAction[]}
                          stage={scope === "uncommitted" ? hunkStage(diffs, index) : undefined}
                          progress={progress[slot]}
                          onAct={(action) => act(file, [index], action, slot)}
                          onRetry={() => setReload((value) => value + 1)}
                        />
                      );
                    },
                  } : undefined}
                />
              </div>
            );
          })}
          {hideTests && !path && tests > 0 ? <p className="faint review-diff-note">{tests} test {tests === 1 ? "file" : "files"} hidden.</p> : null}
          <MoreFiles shown={reach} total={visible.length} onMore={(next) => changeReach(() => next)} />
          {omitted.length && reach >= visible.length ? <OmittedFiles omitted={omitted} path={path} onShow={onShowFile} onOpen={openInEditor} /> : null}
        </div>
      )}
    </div>
  );
}
