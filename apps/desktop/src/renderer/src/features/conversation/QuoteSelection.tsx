import { useEffect, useRef, useState, type RefObject } from "react";
import { highlightRegistry } from "../../lib/pane-find";
import { keysText } from "../../lib/keybindings";
import { quoteMarkdown, wholeWords } from "../../lib/quote";
import { messageRange, writtenHtml, writtenText } from "../../lib/reply-selection";
import { insertBlock } from "../../lib/terminal-selection";
import { useWorkspace } from "../../lib/workspace";
import { copyText } from "../share/copy-text";
import { useAskOnTheSide } from "../side-chat/use-side-chat";
import "./quote-selection.css";

interface Picked { text: string; quote: string; range: Range; top: number; left: number }

const MARK = "capsule-comment";
/** How far over the text the toolbar sits, in pixels. */
const ABOVE = 40;

/** The selection, when it lies inside a single reply in this transcript. */
function readSelection(root: HTMLElement): Picked | undefined {
  const selection = document.getSelection();
  if (!selection || selection.isCollapsed || selection.rangeCount === 0) return undefined;
  const reply = (node: Node | null) => (node instanceof Element ? node : node?.parentElement)?.closest(".msg.assistant");
  const start = reply(selection.anchorNode);
  if (!start || start !== reply(selection.focusNode) || !root.contains(start)) return undefined;
  const text = selection.toString().trim();
  if (!text) return undefined;
  const range = selection.getRangeAt(0);
  const rect = range.getBoundingClientRect();
  /* A drag that stops inside a word is quoted with the whole word. Copy stays exact, and so does code. */
  const inCode = (node: Node) => Boolean(node.parentElement?.closest("pre, code"));
  const before = range.startContainer instanceof Text && !inCode(range.startContainer) ? range.startContainer.data.slice(0, range.startOffset) : "";
  const after = range.endContainer instanceof Text && !inCode(range.endContainer) ? range.endContainer.data.slice(range.endOffset) : "";
  const picked = selection.toString();
  const whole = range.cloneRange();
  const head = wholeWords(before, picked, "").length - picked.length, tail = wholeWords("", picked, after).length - picked.length;
  if (head) whole.setStart(range.startContainer, range.startOffset - head);
  if (tail) whole.setEnd(range.endContainer, range.endOffset + tail);
  return { text: writtenText(range)?.trim() || text, quote: writtenText(whole)?.trim() || wholeWords(before, picked, after).trim(), range: whole, top: rect.top, left: rect.left + rect.width / 2 };
}

/** Copying part of a message keeps what is drawn as something else: paths, list markers, fences, links and formulas. */
export function useWrittenCopy(scroller: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const root = scroller.current;
    if (!root) return undefined;
    const copy = (event: ClipboardEvent) => {
      if (event.defaultPrevented || !event.clipboardData || (event.target instanceof Element && event.target.closest("input, textarea"))) return;
      const range = messageRange(root);
      const text = range && writtenText(range);
      if (!range || !text) return;
      event.preventDefault();
      event.clipboardData.setData("text/plain", text);
      event.clipboardData.setData("text/html", writtenHtml(range));
    };
    root.addEventListener("copy", copy);
    return () => root.removeEventListener("copy", copy);
  }, [scroller]);
}

/** Puts a block of Markdown in the message at the caret, with the caret after it. */
export function insertIntoComposer(setDraft: (update: (current: string) => string) => void, block: string): void {
  const field = document.querySelector<HTMLTextAreaElement>("textarea.composer-field");
  let caret = 0;
  setDraft((current) => {
    const placed = field && field.value === current && (field.selectionEnd > 0 || document.activeElement === field);
    const next = insertBlock(current, placed ? field.selectionEnd : current.length, block);
    caret = next.caret;
    return next.draft;
  });
  requestAnimationFrame(() => requestAnimationFrame(() => {
    if (!field?.isConnected) return;
    field.focus();
    field.setSelectionRange(caret, caret);
  }));
}

/**
 * Select part of a reply to act on just that part: quote it, comment on it,
 * copy it, or ask about it beside this conversation or in one of its own. Only inside one reply: a
 * selection across turns is reading, not picking something out.
 */
export function QuoteSelection({ scroller }: { scroller: RefObject<HTMLDivElement | null> }) {
  const { setDraft, sendPrompt, createTask, setNotice } = useWorkspace();
  const askOnTheSide = useAskOnTheSide();
  const [picked, setPicked] = useState<Picked>();
  /* Set while a comment is being written: moving into its field drops the selection, not what was picked. */
  const [note, setNote] = useState<string>();
  const noting = useRef(false);
  noting.current = note !== undefined;
  const shown = useRef(false);
  shown.current = Boolean(picked);

  useEffect(() => {
    const root = scroller.current;
    if (!root) return;
    let frame = 0;
    const update = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => { if (!noting.current) setPicked(readSelection(root)); });
    };
    /* Scrolling moves the text, so the toolbar moves with it, and goes once the text is out of view. A comment being written waits at the edge. */
    const follow = () => {
      const box = root.getBoundingClientRect();
      if (noting.current) {
        setPicked((current) => {
          const rect = current?.range.getBoundingClientRect();
          return current && rect?.height ? { ...current, top: Math.min(Math.max(rect.top, box.top + ABOVE + 8), box.bottom - 8) } : current;
        });
        return;
      }
      const next = readSelection(root);
      setPicked(next && next.top > box.top && next.top < box.bottom ? next : undefined);
    };
    /* Escape puts the toolbar away first; the next one reaches the conversation. */
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || noting.current || !shown.current) return;
      event.preventDefault();
      event.stopPropagation();
      document.getSelection()?.removeAllRanges();
      setPicked(undefined);
    };
    document.addEventListener("selectionchange", update);
    root.addEventListener("scroll", follow, { passive: true });
    document.addEventListener("keydown", escape, true);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("selectionchange", update);
      root.removeEventListener("scroll", follow);
      document.removeEventListener("keydown", escape, true);
    };
  }, [scroller]);

  /* Its field has the selection now, so the words the comment is about are marked. */
  const about = note === undefined ? undefined : picked?.range;
  useEffect(() => {
    const registry = highlightRegistry();
    if (!about || !registry) return undefined;
    registry.set(MARK, new Highlight(about));
    return () => { registry.delete(MARK); };
  }, [about]);

  if (!picked) return null;
  const close = () => { document.getSelection()?.removeAllRanges(); setNote(undefined); setPicked(undefined); };
  const quoted = quoteMarkdown(picked.quote);
  const place = { top: Math.max(8, picked.top - ABOVE), left: Math.min(Math.max(picked.left, 170), window.innerWidth - 170) };

  const comment = `${quoted}\n\n${note?.trim()}`;
  if (note !== undefined) return <form className="quote-selection quote-selection-note" style={place}
    onSubmit={(event) => { event.preventDefault(); if (!note.trim()) return; insertIntoComposer(setDraft, comment); close(); }}
    onBlur={(event) => { if (!note.trim() && !event.currentTarget.contains(event.relatedTarget)) close(); }}>
    <input autoFocus value={note} aria-label="Comment on the selection" placeholder="Your comment" onChange={(event) => setNote(event.target.value)}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing) return;
        if (event.key === "Escape") { event.preventDefault(); close(); }
        if (event.key === "Enter" && (event.metaKey || event.ctrlKey) && note.trim()) { event.preventDefault(); close(); void sendPrompt(comment); }
      }} />
    <button type="submit" disabled={!note.trim()} title={`Add it to your message · ${keysText("enter")}\nSend it now · ${keysText("cmd+enter")}`}>Add</button>
  </form>;

  return (
    <div className="quote-selection" role="toolbar" aria-label="Selected text" style={place} onMouseDown={(event) => event.preventDefault()}>
      <button type="button" onClick={() => { insertIntoComposer(setDraft, quoted); close(); }}>Quote</button>
      <button type="button" onClick={() => setNote("")}>Comment</button>
      <button type="button" onClick={() => { copyText(picked.text).then(close, () => setNotice("Couldn’t copy the selection.")); }}>Copy</button>
      <button type="button" onClick={() => { close(); askOnTheSide(`${quoted}\n\n`); }}>Ask on the side</button>
      <button type="button" onClick={() => { close(); void createTask(undefined, `${quoted}\n\n`); }}>Ask in new conversation</button>
    </div>
  );
}
