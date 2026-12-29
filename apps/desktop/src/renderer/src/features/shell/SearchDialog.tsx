import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { formatUserError } from "../../lib/errors";
import { captureOpener, returnFocus } from "../../lib/focus-return";
import { enterModal } from "../../lib/modal-focus";
import { isMac, keysText } from "../../lib/keybindings";
import { highlightRuns } from "../../lib/palette";
import { ArrowLeftIcon, ChevronRightIcon, SearchIcon, XIcon } from "./icons";

export interface SearchDialogItem {
  id: string;
  label: string;
  detail?: string;
  group: string;
  icon?: ReactNode;
  shortcut?: string;
  /** Quiet right-hand context, such as how long ago a thread moved. */
  meta?: string;
  disabledReason?: string;
  /** Label indices to highlight as matching the query. */
  matches?: readonly number[];
  /** Selecting it changes what the dialog shows rather than closing it. */
  keepOpen?: boolean;
  /** The row's full name, for its tooltip and a screen reader, when the label leaves something out. */
  name?: string;
  onSelect: () => unknown;
  /** The dialog's second action on this row: Command or Control with Return or a click. */
  onAlternate?: () => unknown;
}

/** The dialogs with a shortcut of their own, by title. Pressed again, it closes the dialog. */
const TOGGLES: Partial<Record<string, string>> = { "Search files": "search-files", "Search in files": "search-in-files" };

/** Shared keyboard, focus and result geometry for command and file discovery. */
export function SearchDialog({ title, placeholder, query, onQueryChange, items, status, error, onRetry, empty, onClose, selectLabel = "Open", alternateLabel, className, onBack, summary, keepsPlace, tools }: {
  title: string;
  placeholder: string;
  query: string;
  onQueryChange: (query: string) => void;
  items: SearchDialogItem[];
  status?: string;
  error?: string;
  onRetry?: () => void;
  empty: ReactNode;
  onClose: () => void;
  selectLabel?: string;
  /** What the second action does, for the footer. */
  alternateLabel?: string;
  className?: string;
  /** The way back from a nested page: a button in place of the search glyph, Escape, and Backspace in an empty field. */
  onBack?: () => void;
  /** What the list holds, at the end of the footer once nothing is pending. */
  summary?: string;
  /** A chosen row that turns into others leaves the choice where it stood, not back at the top. */
  keepsPlace?: boolean;
  /** Options for the search itself, beside its field. */
  tools?: ReactNode;
}) {
  const id = useId();
  const dialog = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const alive = useRef(false);
  const selecting = useRef(false);
  const close = useRef(onClose);
  close.current = onClose;
  const [selection, setSelection] = useState<{ query: string; id: string; at: number }>();
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string>();
  const selectedIndex = selection?.query === query ? items.findIndex((item) => item.id === selection.id) : -1;
  const index = selectedIndex >= 0 ? selectedIndex : !items.length ? -1 : keepsPlace && selection?.query === query ? Math.min(selection.at, items.length - 1) : 0;
  const activeId = index >= 0 ? `${id}-option-${index}` : undefined;
  const activeItem = items[index]?.id;

  useEffect(() => {
    alive.current = true;
    const node = dialog.current;
    const opener = captureOpener(node);
    input.current?.focus();
    return () => {
      alive.current = false;
      // Do not steal focus from a new dialog or a destination that focused itself.
      returnFocus(opener, node);
    };
  }, []);

  /* It handles its own keys, and takes the workspace's while it is open. */
  useEffect(() => enterModal({ close: () => close.current(), toggle: TOGGLES[title] }), [title]);

  useLayoutEffect(() => {
    const selected = activeId ? document.getElementById(activeId) : undefined;
    const list = dialog.current?.querySelector(".palette-list");
    if (!selected || !list) return;
    const reveal = () => selected.scrollIntoView({ block: "nearest" });
    reveal();
    // Zoom and window resizing can clip a selection even without a new query.
    const observer = new ResizeObserver(reveal);
    observer.observe(list);
    observer.observe(selected);
    return () => observer.disconnect();
    // Not `items`: callers rebuild it as the workspace updates, which must not undo a scroll.
  }, [activeId, activeItem, query]);

  async function select(item: SearchDialogItem, event?: { metaKey: boolean; ctrlKey: boolean }) {
    if (selecting.current || item.disabledReason) return;
    selecting.current = true;
    // One that was never moved to, such as the first, is still where the choice stands.
    setSelection({ query, id: item.id, at: items.indexOf(item) });
    setBusy(true);
    setActionError(undefined);
    try {
      await (item.onAlternate && event && (isMac() ? event.metaKey : event.ctrlKey) ? item.onAlternate() : item.onSelect());
      if (alive.current && !item.keepOpen) onClose();
    } catch (reason) {
      if (alive.current) setActionError(formatUserError(reason));
    } finally {
      selecting.current = false;
      if (alive.current) setBusy(false);
    }
  }

  return <div className="palette-backdrop" onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <div ref={dialog} className={`palette search-dialog${className ? ` ${className}` : ""}`} role="dialog" aria-modal="true" aria-label={title} data-keymap-context="palette"
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing || event.keyCode === 229) return;
        if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); if (onBack) { onBack(); input.current?.focus(); } else onClose(); }
        if (event.key !== "Tab") return;
        const controls = Array.from(dialog.current!.querySelectorAll<HTMLElement>('input:not(:disabled), button:not(:disabled):not([tabindex="-1"])'));
        const first = controls[0], last = controls.at(-1);
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
      }}>
      <div className="palette-search-row">
        {onBack
          ? <button type="button" className="search-dialog-back" aria-label="Back" onClick={() => { onBack(); input.current?.focus(); }}><ArrowLeftIcon size={16} /></button>
          : <SearchIcon size={16} />}
        <input ref={input} aria-label={title} role="combobox" aria-expanded="true" aria-autocomplete="list"
          aria-controls={`${id}-list`} aria-activedescendant={activeId} autoComplete="off" spellCheck={false}
          placeholder={placeholder} value={query} readOnly={busy}
          onChange={(event) => { setActionError(undefined); onQueryChange(event.target.value); }}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing || event.keyCode === 229) return;
            if (["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key) && !event.metaKey && !event.ctrlKey && !event.shiftKey) {
              event.preventDefault();
              if (!items.length) return;
              const next = event.key === "Home" ? 0 : event.key === "End" ? items.length - 1
                : Math.max(0, Math.min(items.length - 1, index + (event.key === "ArrowDown" ? 1 : -1)));
              setSelection({ query, id: items[next]!.id, at: next });
            }
            if (event.key === "Enter" && items[index]) {
              event.preventDefault();
              // Held down, it would also pick from the page the first press opened.
              if (!event.repeat) void select(items[index]!, event);
            }
            if (event.key === "Backspace" && !query && onBack) {
              event.preventDefault();
              // Held down to clear the text, it stops there: leaving the page takes another press.
              if (!event.repeat) onBack();
            }
          }} />
        {tools}
        <button type="button" className="search-dialog-close" aria-label={`Close ${title.toLowerCase()}`} onClick={onClose}><XIcon size={16} /></button>
      </div>
      {(error || actionError) && <div className="search-dialog-feedback" role="alert">
        <span>{actionError ?? error}</span>
        {error && onRetry && <button type="button" onClick={() => { input.current?.focus(); onRetry(); }}>Retry</button>}
      </div>}
      {/* With rows on screen the status waits in the footer, so the list does not shift while results arrive. */}
      {status && !items.length && <p className="search-dialog-status" role="status">{status}</p>}
      {items.length === 0 && !status && !error && <div className="palette-empty">{empty}</div>}
      <div className="palette-list" id={`${id}-list`} role="listbox" aria-label={`${title} results`} aria-busy={Boolean(status) || busy}>
        {items.map((item, itemIndex) => <div key={item.id} role="presentation">
          {(itemIndex === 0 || items[itemIndex - 1]?.group !== item.group) && <div className="search-dialog-section" role="presentation">{item.group}</div>}
          <button type="button" role="option" id={`${id}-option-${itemIndex}`} tabIndex={-1}
            aria-selected={index === itemIndex} aria-disabled={Boolean(item.disabledReason) || busy}
            className={`search-dialog-item${index === itemIndex ? " active" : ""}`}
            aria-label={item.name}
            title={item.disabledReason ?? (`${item.label}${item.detail ?? ""}`.length > 72 ? item.name ?? [item.label, item.detail].filter(Boolean).join(" — ") : undefined)}
            onPointerDown={(event) => event.preventDefault()}
            onPointerMove={(event) => {
              // Scrolling and resizing can move a row beneath a stationary
              // pointer. Only actual pointer movement should replace a choice
              // made with the keyboard; tapping still selects via onClick.
              if (event.pointerType === "touch" || (!event.movementX && !event.movementY)) return;
              setSelection({ query, id: item.id, at: itemIndex });
            }}
            onClick={(event) => void select(item, event)}>
            <span className="search-dialog-icon" aria-hidden>{item.icon}</span>
            <span className="search-dialog-copy"><span>{item.matches?.length ? highlightRuns(item.label, item.matches).map((run, runIndex) => run.match ? <mark key={runIndex}>{run.text}</mark> : run.text) : item.label}</span>{(item.disabledReason || item.detail) && <small>{item.disabledReason ?? item.detail}</small>}</span>
            {item.meta && <span className="search-dialog-meta">{item.meta}</span>}
            {item.shortcut && <kbd>{item.shortcut}</kbd>}
            {item.keepOpen && <ChevronRightIcon size={14} className="search-dialog-more" aria-hidden />}
          </button>
        </div>)}
      </div>
      <div className="palette-hints">
        <span aria-hidden><kbd>↑</kbd><kbd>↓</kbd> Navigate</span><span aria-hidden><kbd>Enter</kbd> {selectLabel}</span>{alternateLabel && <span aria-hidden><kbd>{keysText("cmd+enter")}</kbd> {alternateLabel}</span>}<span aria-hidden><kbd>Esc</kbd> {onBack ? "Back" : "Close"}</span>
        {status && items.length > 0 && <span className="search-dialog-pending" role="status">{status}</span>}
        {!status && summary && items.length > 0 && <span className="search-dialog-pending" role="status">{summary}</span>}
      </div>
    </div>
  </div>;
}
