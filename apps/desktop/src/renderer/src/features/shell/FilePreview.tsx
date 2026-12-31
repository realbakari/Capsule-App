import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { lineRange, mediaMimeFromFilename, type FilePreview, type SharedSelection } from "@capsule/shared";
import { centerInFile, lineSpan, rangeForLine } from "../../lib/line-target";
import { showNativeContextMenu } from "../../lib/bridge";
import { findSummary } from "../../lib/browser-find";
import { findOffsets, findRanges, nearestRange, paintMatches, usePaneFind } from "../../lib/pane-find";
import { registerSelectionReader, selectionContext, touchSelectionSurface } from "../../lib/selection-share";
import { keptOffset } from "../../lib/kept-offset";
import { useKeptScroll } from "../../lib/kept-scroll";
import { FindBar } from "./FindBar";
import { EyeIcon, PencilIcon, ExternalLinkIcon } from "./icons";
import { HtmlPreviewDialog } from "../conversation/HtmlPreview";
import { MermaidBlock } from "../conversation/MermaidBlock";
import { frontmatterAsCode } from "../../lib/skill-markdown";
import { TablePreview } from "./TablePreview";
import { MarkdownBody } from "../conversation/MarkdownBody";
import type { LoadImage } from "../conversation/MarkdownImage";
import { documentFile, documentTarget } from "../../lib/document-links";
import { useWorkspace } from "../../lib/workspace";

/** Text files with a view besides their source, by the kind of view. */
const VIEWS = [
  { kind: "markdown", files: /\.(mdx?|markdown)$/i, name: "Markdown" },
  { kind: "diagram", files: /\.(mmd|mermaid)$/i, name: "diagram" },
  { kind: "table", files: /\.(csv|tsv)$/i, name: "table" },
] as const;

export function FilePreviewView({
  doc,
  folder = "",
  line,
  editing,
  root,
  contents,
  saveState,
  onChange,
  onMention,
  onOpen,
  onEdit,
  onView,
  onReload,
  onOverwrite,
  onRetry,
  onCopy,
  openIn,
  onQuickLook,
}: {
  doc: FilePreview;
  /** Whose file it is. The same path in another conversation has its own reading position. */
  folder?: string;
  /** The folder on disk it was read from, for files the window streams itself. */
  root?: string;
  /** A line to bring into view and mark, from a `file:42` reference in the transcript. */
  line?: { line: number };
  editing: boolean;
  contents: string;
  saveState: "idle" | "pending" | "saving" | "saved" | "error" | "conflict";
  onChange: (value: string) => void;
  onMention: () => void;
  onOpen: () => void;
  onEdit: () => void;
  onView: () => void;
  onReload: () => void;
  onOverwrite: () => void;
  onRetry?: () => void;
  onCopy?: () => void;
  /** Opens the file in another app; absent where there is no machine to open it on. */
  openIn?: ReactNode;
  /** The system's own preview, for a file Capsule cannot show; absent where there is none. */
  onQuickLook?: () => void;
}) {
  const canEdit = doc.kind === "text" && !doc.truncated && Boolean(doc.revision);
  const { api, projectId, openFile, attachContext } = useWorkspace();
  // A paired device has no file here to stream, so it keeps the sentence.
  const shown = doc.kind === "binary" && Boolean(doc.revision && mediaMimeFromFilename(doc.path)) && api.isDesktop !== false;
  const code = useRef<HTMLElement>(null);
  const article = useRef<HTMLElement>(null);
  const whole = doc.kind === "text" && !doc.truncated;
  const drawn = whole ? VIEWS.find(({ files }) => files.test(doc.path)) : undefined;
  const markdown = drawn?.kind === "markdown";
  const [webPage, setWebPage] = useState<string>();
  // A new line request always lands in source, including a second jump in the same document.
  const [view, setView] = useState<{ path: string; line: typeof line; rendered: boolean }>();
  const rendered = Boolean(drawn) && !editing && (view?.path === doc.path && view.line === line ? view.rendered : !line);
  const area = useRef<HTMLTextAreaElement>(null);
  /* The palette takes focus when it opens, which clears a selection in the
     preview; the last one made here is kept until another replaces it. */
  const lastSelection = useRef<SharedSelection | undefined>(undefined);
  const text = editing ? contents : doc.contents ?? contents;
  const pane = useRef<HTMLDivElement>(null);
  const source = useRef<HTMLPreElement>(null);
  /* Counts the times a long file's text was replaced by its coloured text, which find's marks pointed into. */
  const [coloured, setColoured] = useState(0);
  /* A new loader for each document and version of it, so an image that changed is read again. */
  const loadImage = useMemo<LoadImage | undefined>(() => markdown && projectId && root ? async (path) => {
    const file = documentFile(path, doc.path, root);
    if (!file) throw new Error("It is outside this project folder.");
    const image = await api.previewFile(projectId, file, root);
    if (image.kind !== "image" || !image.dataUrl) throw new Error(image.detail ?? "Not an image Capsule can show.");
    return image.dataUrl;
  } : undefined, [api, projectId, root, markdown, doc.path, doc.revision]);
  /* The workspace makes this anew on every update; a long document must not be read again for that. */
  const open = useRef(openFile);
  open.current = openFile;
  /* The link goes with the page it is on, so the keyboard's place moves to the preview. */
  const openLinked = useMemo(() => root ? (path: string) => {
    pane.current?.focus({ preventScroll: true });
    open.current(documentTarget(path, doc.path, root), root);
  } : undefined, [root, doc.path]);
  const [finding, closeFind] = usePaneFind(pane, doc.kind === "text");
  const [query, setQuery] = useState("");
  const [step, setStep] = useState({ at: 0, count: 0 });
  const [matches, setMatches] = useState(0);
  const shownStep = useRef(0);
  const at = Math.min(step.at, Math.max(0, matches - 1));
  // Marks cannot be drawn inside a text field, so a find reads the draft beside it and puts the cursor on its match after.
  const writing = editing && !finding;
  useKeptScroll(rendered ? article : source, `${folder}\n${doc.path}\n${rendered ? "page" : "source"}`, Boolean(line), doc.kind === "text" && !writing && text !== "");
  const resume = useRef<number | undefined>(undefined);
  const goToMatch = (next: number) => setStep(({ count }) => ({ at: next, count: count + 1 }));
  const found = useRef<Range | undefined>(undefined);
  /* Stops the scroll to a match or a line that is still settling, once another begins or the file closes. */
  const centering = useRef<(() => void) | undefined>(undefined);
  useEffect(() => () => centering.current?.(), []);
  /* The draft's cursor, read while its field is still there: a find in a draft begins at it. */
  const draftCursor = useRef(0);
  if (writing || area.current) draftCursor.current = area.current?.selectionStart ?? 0;
  const startFind = (next: string) => {
    setQuery(next);
    const host = article.current ?? code.current;
    if (!host?.parentElement) { goToMatch(0); return; }
    if (editing && !found.current) goToMatch(Math.max(0, findOffsets(text, next).findIndex((offset) => offset >= draftCursor.current)));
    else goToMatch(nearestRange(findRanges(host, next), article.current ?? host.parentElement, found.current));
  };
  useEffect(() => {
    const host = article.current ?? code.current;
    if (!finding || !host) { found.current = undefined; return; }
    const ranges = findRanges(host, query);
    setMatches(ranges.length);
    const current = ranges[Math.min(step.at, ranges.length - 1)];
    found.current = current ?? found.current;
    if (shownStep.current !== step.count) {
      shownStep.current = step.count;
      centering.current?.();
      const place = current?.startContainer.parentElement, page = article.current ?? host.parentElement;
      if (place && page) centering.current = centerInFile(place, page);
    }
    return paintMatches(ranges, current);
  }, [finding, query, step, text, rendered, doc.path, coloured]);
  useLayoutEffect(() => {
    const field = area.current;
    if (!writing || !field || resume.current === undefined) return;
    field.setSelectionRange(resume.current, resume.current + query.length);
    resume.current = undefined;
    field.focus();
    // Only when writing starts; a new query must not move the cursor.
  }, [writing]);
  /* New text from the disk would send the cursor to the end; it stays with the text it was in. Read here, before the field changes. */
  const shownPath = useRef(doc.path);
  const cursor = useRef<{ text: string; start: number; end: number } | undefined>(undefined);
  if (area.current && area.current.value !== contents && shownPath.current === doc.path) {
    cursor.current = { text: area.current.value, start: area.current.selectionStart, end: area.current.selectionEnd };
  }
  useLayoutEffect(() => {
    const was = cursor.current;
    cursor.current = undefined;
    shownPath.current = doc.path;
    if (was) area.current?.setSelectionRange(keptOffset(was.text, contents, was.start), keptOffset(was.text, contents, was.end));
  }, [contents, doc.path]);
  const endFind = () => {
    if (editing) resume.current = findOffsets(text, query)[at] ?? 0;
    else pane.current?.focus({ preventScroll: true });
    closeFind();
  };
  const [band, setBand] = useState<{ top: number; height: number; for: object }>();
  const bandRef = useRef<HTMLSpanElement>(null);
  const scrolledFor = useRef<object | undefined>(undefined);

  /* The band is measured from the rendered line, so a wrapped line is marked whole. */
  useLayoutEffect(() => {
    const host = code.current;
    const pre = host?.parentElement;
    if (!line || writing || doc.kind !== "text" || !host || !pre) { setBand(undefined); return undefined; }
    const measure = () => {
      const range = rangeForLine(host, line.line);
      if (!range) { setBand(undefined); return; }
      const rects = Array.from(range.getClientRects());
      const box = rects.length ? { top: Math.min(...rects.map((rect) => rect.top)), bottom: Math.max(...rects.map((rect) => rect.bottom)) } : range.getBoundingClientRect();
      const frame = pre.getBoundingClientRect();
      const height = Math.max(box.bottom - box.top, parseFloat(getComputedStyle(pre).lineHeight) || 0);
      setBand({ top: box.top - frame.top + pre.scrollTop, height, for: line });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(pre);
    // Lines above it take their real height as they are drawn, which moves it.
    if (host.firstElementChild) observer.observe(host.firstElementChild);
    return () => observer.disconnect();
  }, [line, writing, rendered, doc.kind, doc.path, text]);

  /* Scrolled once per request, so reading on from the line is not pulled back to it. */
  useEffect(() => {
    // The band from the previous request is still drawn for one commit; wait for this one's.
    if (!band || !line || band.for !== line || scrolledFor.current === line) return;
    scrolledFor.current = line;
    centering.current?.();
    // To the line itself: the band was measured while the part around it still had a guessed height.
    const target = code.current?.querySelector("[data-target]") ?? bandRef.current;
    const page = code.current?.parentElement;
    if (target && page) centering.current = centerInFile(target, page);
  }, [band, line]);

  function readSelection(): SharedSelection | undefined {
    const at = (selected: string, start: number) => selected.trim()
      ? { origin: "file" as const, text: selected, path: doc.path, ...(doc.language ? { language: doc.language } : {}), ...lineRange(text, start, start + selected.length) }
      : undefined;
    if (editing && area.current) {
      const { selectionStart, selectionEnd } = area.current;
      return selectionEnd > selectionStart ? at(text.slice(selectionStart, selectionEnd), selectionStart) : undefined;
    }
    const selection = window.getSelection();
    const host = article.current ?? code.current;
    if (!selection || selection.isCollapsed || !host || !host.contains(selection.anchorNode) || !host.contains(selection.focusNode)) return undefined;
    // Formatting changes offsets, so a rendered selection must not claim source lines.
    if (article.current) {
      const selected = selection.toString();
      return selected.trim() ? { origin: "file", path: doc.path, text: selected } : undefined;
    }
    const range = selection.getRangeAt(0);
    const before = document.createRange();
    before.selectNodeContents(host);
    before.setEnd(range.startContainer, range.startOffset);
    return at(range.toString(), before.toString().length);
  }

  useEffect(() => {
    lastSelection.current = undefined;
    if (doc.kind !== "text" || api.isDesktop !== true) return;
    const remember = () => {
      const current = readSelection();
      if (current) lastSelection.current = current;
      else if (document.activeElement === area.current || (article.current ?? code.current)?.contains(window.getSelection()?.anchorNode ?? null)) lastSelection.current = undefined;
    };
    document.addEventListener("selectionchange", remember);
    const unregister = registerSelectionReader("file", () => readSelection() ?? lastSelection.current);
    return () => { document.removeEventListener("selectionchange", remember); unregister(); };
    // `readSelection` is new each render; these are what it reads.
  }, [doc.path, doc.kind, writing, rendered, text, api.isDesktop]);

  async function selectionMenu(event: { preventDefault(): void; clientX: number; clientY: number }) {
    const selection = readSelection();
    if (!selection || api.isDesktop !== true) return;
    event.preventDefault();
    const picked = await showNativeContextMenu([
      { id: "copy", label: "Copy" },
      { id: "send", label: "Send selection to conversation" },
    ], { x: event.clientX, y: event.clientY });
    if (picked === "copy") void navigator.clipboard.writeText(selection.text);
    if (picked === "send") void attachContext(selectionContext(selection));
  }

  return (
    <div className="file-preview" ref={pane} data-find-pane tabIndex={-1} onPointerDown={() => touchSelectionSurface("file")}>
      <div className="file-preview-bar">
        <span className="truncate mono" title={doc.path}>
          {doc.path}
        </span>
        {drawn && !editing ? (
          <div className="file-preview-mode" role="group" aria-label="View">
            <button type="button" aria-label={`Preview ${drawn.name}`} title={`Preview ${drawn.name}`} aria-pressed={rendered}
              onClick={() => setView({ path: doc.path, line, rendered: true })}>
              <EyeIcon />
            </button>
            <button type="button" aria-label={`Show ${drawn.name} source`} title={`Show ${drawn.name} source`} aria-pressed={!rendered}
              onClick={() => setView({ path: doc.path, line, rendered: false })}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m7 6-5 6 5 6m10-12 5 6-5 6M14 3l-4 18" /></svg>
            </button>
          </div>
        ) : <span className="meta">{doc.kind === "image" || shown ? doc.mime : doc.language || doc.kind}</span>}
        <button type="button" className="ghost file-action" title="Mention in composer" aria-label="Mention" onClick={onMention}>
          <span aria-hidden="true">@</span><span>Mention</span>
        </button>
        {/* Its list has the default app too, so one control opens the file. */}
        {openIn ?? <button type="button" className="ghost file-action" title="Open with default app" aria-label="Open" onClick={onOpen}>
          <ExternalLinkIcon size={16} /><span>Open</span>
        </button>}
        {whole && /\.html?$/i.test(doc.path) ? (
          <button type="button" className="ghost" title="Preview this page in an isolated frame" onClick={() => setWebPage(doc.path)}>Preview page</button>
        ) : null}
        {canEdit ? (
          editing ? (
            <button type="button" className="ghost" onClick={onView}>
              Preview
            </button>
          ) : (
            <button type="button" className="ghost file-action" title="Edit file" aria-label="Edit" onClick={onEdit}>
              <PencilIcon size={16} /><span>Edit</span>
            </button>
          )
        ) : null}
        {saveState !== "idle" ? (
          <span className={`save-state ${saveState}`}>
            {saveState === "saving"
              ? "Saving…"
              : saveState === "saved"
                ? "Saved"
                : saveState === "error"
                  ? "Save failed"
                  : saveState === "pending" ? "Unsaved" : ""}
          </span>
        ) : null}
      </div>
      {finding ? <FindBar label="Find in this file" asked={finding} query={query} summary={findSummary({ activeMatchOrdinal: at + 1, matches }, query)}
        onQuery={startFind} onStep={(delta) => goToMatch(matches ? (at + delta + matches) % matches : 0)} onClose={endFind} /> : null}
      {doc.detail && doc.kind === "text" ? <div className="faint file-editor-note">{doc.detail}</div> : null}
      {line && doc.kind === "text" && !lineSpan(text, line.line) ? (
        <div className="faint file-editor-note">
          {doc.truncated ? `Line ${line.line} is past the part shown here.` : `Line ${line.line} is past the end of this file.`}
        </div>
      ) : null}
      {(saveState === "conflict" || saveState === "error") ? (
        <div className="file-conflict">
          <span>{saveState === "conflict" ? "This file changed on disk since you opened it." : "The file could not be saved."} Your draft is retained until the app closes.</span>
          <span className="actions">
            <button className="chip" onClick={onReload}>
              Discard mine, reload
            </button>
            <button className="chip" onClick={onCopy}>Copy draft</button>
            {saveState === "error" && <button className="chip" onClick={onRetry}>Retry save</button>}
            {saveState === "conflict" && <button className="danger" onClick={onOverwrite}>
              Keep mine, overwrite
            </button>}
          </span>
        </div>
      ) : null}
      {doc.kind === "image" && doc.dataUrl ? (
        <ImagePreview key={doc.path} src={doc.dataUrl} name={doc.path} />
      ) : null}
      {doc.kind === "text" && writing ? (
        <textarea
          key={`${folder}\n${doc.path}`}
          ref={area}
          onContextMenu={(event) => void selectionMenu(event)}
          aria-label={`Edit ${doc.path}`}
          className="mono file-editor-area"
          spellCheck={false}
          value={contents}
          onChange={(event) => onChange(event.target.value)}
        />
      ) : null}
      {doc.kind === "text" && !writing && text === "" && !doc.truncated ? (
        <div className="panel-empty-file-state" role="status">
          <h3>This file is empty</h3>
          {canEdit && <button type="button" className="ghost" onClick={onEdit}>Start editing</button>}
        </div>
      ) : rendered ? (
        <article key={`${folder}\n${doc.path}`} className="file-markdown" ref={article} onContextMenu={(event) => void selectionMenu(event)}>
          {drawn?.kind === "table" ? <TablePreview text={text} tabs={/\.tsv$/i.test(doc.path)} />
            : drawn?.kind === "diagram" ? <div className="body"><MermaidBlock code={text} closed /></div>
            : <MarkdownBody content={frontmatterAsCode(text)} loadImage={loadImage} onOpenFile={openLinked} plainCode />}
        </article>
      ) : doc.kind === "text" && !writing ? (
        <pre key={`${folder}\n${doc.path}`} ref={source} className="mono file-preview-code" onContextMenu={(event) => void selectionMenu(event)}>
          {band && line ? <span ref={bandRef} className="file-preview-line" style={{ top: band.top, height: band.height }} data-line={line.line} aria-hidden /> : null}
          <code ref={code}><CodeLines text={text} language={doc.language} target={line?.line} onColoured={() => setColoured((count) => count + 1)} /></code>
        </pre>
      ) : null}
      {webPage === doc.path ? <HtmlPreviewDialog html={text} title={doc.path} onClose={() => setWebPage(undefined)} /> : null}
      {shown ? <MediaPreview doc={doc} folder={root} /> : null}
      {doc.kind === "binary" && !shown ? (
        <div className="panel-empty-file-state">
          <p>{doc.detail ?? "This file can’t be previewed here."}</p>
          {onQuickLook ? <button type="button" className="chip" onClick={onQuickLook}>Quick Look</button> : null}
        </div>
      ) : null}
    </div>
  );
}
import { CodeLines } from "./CodeLines";
import { MediaPreview } from "./MediaPreview";
import { ImagePreview } from "./ImagePreview";
