import { keysText } from "../../lib/keybindings";
import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import type { ChatMessage } from "@capsule/shared";
import type { Turn } from "../../lib/turns";
import { useWorkspace } from "../../lib/workspace";
import { SearchIcon, XIcon } from "../shell/icons";
import { alignSegments, collectTextSegments, findInTurns, lastBefore, matchBounds, messageSegments, type FindMatch, targetIndex, type FindTarget } from "./thread-find";

const ALL = "capsule-find";
const CURRENT = "capsule-find-current";
/* The DOM lib this app builds with leaves out the registry's map methods. */
interface HighlightRegistry { set(name: string, highlight: Highlight): unknown; delete(name: string): unknown }
function highlightRegistry(): HighlightRegistry | undefined {
  return typeof Highlight === "undefined" ? undefined : (CSS as unknown as { highlights?: HighlightRegistry }).highlights;
}
/** How long a step keeps trying to bring its match into view while the turn mounts and settles. */
const SETTLE_MS = 1500;

/** The first match at or below the top of the view, so typing does not jump to the start of a long thread. */
function nearestMatch(matches: readonly FindMatch[], turns: readonly Turn[], scroller: HTMLElement | null): number {
  if (!scroller || matches.length === 0) return 0;
  const top = scroller.getBoundingClientRect().top;
  const visible = Array.from(scroller.querySelectorAll<HTMLElement>("[data-virtual-turn]"))
    .find((row) => row.getBoundingClientRect().bottom > top)?.dataset.virtualTurn;
  const order = new Map(turns.map((turn, index) => [turn.id, index]));
  const from = visible ? order.get(visible) ?? 0 : 0;
  const index = matches.findIndex((match) => (order.get(match.turnId) ?? 0) >= from);
  return index < 0 ? 0 : index;
}

/**
 * Paint every mounted match, the current one apart, with the CSS Custom
 * Highlight API: the transcript's DOM is never rewritten, so a streamed
 * frame, a selection or a copy is untouched by find. Returns the current
 * match's range when it is mounted.
 */
function paint(registry: HighlightRegistry, scroller: HTMLElement, matches: readonly FindMatch[], current: FindMatch | undefined, messages: ReadonlyMap<string, ChatMessage>): Range | undefined {
  const byMessage = new Map<string, FindMatch[]>();
  for (const match of matches) byMessage.set(match.messageId, [...(byMessage.get(match.messageId) ?? []), match]);
  const others: Range[] = [];
  let active: Range | undefined;
  for (const row of Array.from(scroller.querySelectorAll<HTMLElement>("[data-message-id]"))) {
    const id = row.dataset.messageId!;
    const found = byMessage.get(id);
    const message = messages.get(id);
    const body = row.querySelector(".body");
    if (!found || !message || !body) continue;
    const blocks = alignSegments(messageSegments(message), collectTextSegments(body));
    for (const match of found) {
      const block = blocks[match.segment];
      const bounds = block && matchBounds(block, match.start, match.end);
      if (!bounds) continue;
      const range = document.createRange();
      range.setStart(bounds.startNode as Node, bounds.startOffset);
      range.setEnd(bounds.endNode as Node, bounds.endOffset);
      if (match === current) active = range;
      else others.push(range);
    }
  }
  registry.set(ALL, new Highlight(...others));
  registry.set(CURRENT, active ? new Highlight(active) : new Highlight());
  return active;
}

/** A fold hiding the range: a folded long prompt, or a turn's work while closed. */
function hidingFold(range: Range): Element | undefined {
  const start = range.startContainer.parentElement;
  if (start?.closest("[hidden]")) return start.closest("[hidden]")!;
  const fold = start?.closest("[data-thread-find-fold]");
  return fold && range.getBoundingClientRect().bottom > fold.getBoundingClientRect().bottom ? fold : undefined;
}

function useFindHighlights(scroller: RefObject<HTMLDivElement | null>, matches: readonly FindMatch[], current: FindMatch | undefined, step: number, messages: ReadonlyMap<string, ChatMessage>) {
  const live = useRef({ matches, current, messages });
  live.current = { matches, current, messages };
  /* Each step scrolls its match into view once it is laid out, then leaves the reader's scrolling alone. */
  const pending = useRef<{ until: number } | undefined>(undefined);
  const schedule = useRef(() => {});
  useEffect(() => {
    const root = scroller.current;
    const registry = highlightRegistry();
    if (!root || !registry) return;
    let frame = 0;
    const repaint = () => {
      frame = 0;
      const range = paint(registry, root, live.current.matches, live.current.current, live.current.messages);
      const wanted = pending.current;
      if (!range || !wanted) return;
      if (performance.now() > wanted.until) { pending.current = undefined; return; }
      const fold = hidingFold(range);
      if (fold) { fold.dispatchEvent(new Event("beforematch")); return; }
      const box = root.getBoundingClientRect();
      const rect = range.getBoundingClientRect();
      if (rect.top >= box.top + 24 && rect.bottom <= box.bottom - 24) { pending.current = undefined; return; }
      root.scrollTo({ top: root.scrollTop + rect.top - box.top - root.clientHeight / 3 });
    };
    schedule.current = () => { if (!frame) frame = requestAnimationFrame(repaint); };
    // Rows mount as the view moves and replies stream in; paint what is there now.
    const observer = new MutationObserver(() => schedule.current());
    observer.observe(root, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ["hidden", "data-thread-find-fold"] });
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
      schedule.current = () => {};
      registry.delete(ALL);
      registry.delete(CURRENT);
    };
  }, [scroller]);
  useEffect(() => { pending.current = { until: performance.now() + SETTLE_MS }; }, [step]);
  useEffect(() => { schedule.current(); }, [matches, current, step]);
}

/**
 * ⌘F for the conversation. It searches the text replies show (not their
 * Markdown), counts every occurrence, highlights each one with the current
 * one apart, and brings the current one into view, opening a folded turn,
 * a turn's folded work or a long prompt to do it. It searches the messages
 * loaded so far, says so while older pages are not loaded, and reads back
 * through them on request until one holds a match.
 */
export function ThreadFind({ initialQuery = "", initialMessage, turns, scroller, onReveal, onClose }: {
  /** The words a search hit matched, so the thread opens on them. */
  initialQuery?: string;
  /** The message the hit was in. */
  initialMessage?: string;
  turns: readonly Turn[];
  scroller: RefObject<HTMLDivElement | null>;
  /** Make the selected match's message mounted and visible: unfold its turn and work. */
  onReveal: (match: FindMatch | undefined) => void;
  onClose: () => void;
}) {
  const { hasOlderMessages, loadingOlder, loadOlderMessages } = useWorkspace();
  const [query, setQuery] = useState(initialQuery);
  const [index, setIndex] = useState(0);
  const [target, setTarget] = useState<FindTarget | undefined>(initialMessage ? { messageId: initialMessage } : undefined);
  const [step, setStep] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const matches = useMemo(() => findInTurns(turns, query), [turns, query]);
  const messages = useMemo(() => new Map(turns.flatMap((turn) => turn.messages.map((message) => [message.id, message] as const))), [turns]);
  useEffect(() => { input.current?.focus(); }, []);
  const position = targetIndex(matches, target, index);
  const current = matches[position];
  /*
   * A streamed frame rebuilds the matches. Reveal (which may scroll) only when
   * the selection moves to another match, never because a reply grew.
   */
  const reveal = useRef(onReveal);
  reveal.current = onReveal;
  const key = current && `${current.messageId}:${current.segment}:${current.start}`;
  useEffect(() => { reveal.current(current); }, [key, step]);
  useEffect(() => () => reveal.current(undefined), []);
  useFindHighlights(scroller, matches, current, step, messages);
  const select = (next: number, from = matches) => { setIndex(next); setTarget(from[next]); setStep((value) => value + 1); };
  const move = (delta: number) => {
    if (matches.length) select((position + delta + matches.length) % matches.length);
  };
  /* Reading back page by page. Holds what was oldest when it began, and the page it last asked for. */
  const [seeking, setSeeking] = useState<{ from: string }>();
  const asked = useRef<string>(undefined);
  const oldest = turns.flatMap((turn) => turn.messages).find((message) => !message.id.startsWith("local-"))?.id;
  const seek = () => { if (!oldest) return; asked.current = undefined; setSeeking({ from: oldest }); };
  useEffect(() => {
    if (!seeking || loadingOlder) return;
    const found = lastBefore(matches, turns, seeking.from);
    if (found >= 0) { setSeeking(undefined); select(found); return; }
    // The same page again means it could not be read; the notice says why.
    if (!hasOlderMessages || !oldest || asked.current === oldest) { setSeeking(undefined); return; }
    asked.current = oldest;
    void loadOlderMessages();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `select` only sets state.
  }, [seeking, loadingOlder, hasOlderMessages, oldest, matches, turns, loadOlderMessages]);
  return (
    <div className="thread-find" role="search" aria-label="Find in conversation">
      <SearchIcon size={13} />
      <input
        ref={input}
        type="search"
        value={query}
        placeholder="Find in conversation"
        aria-label="Find in conversation"
        onChange={(event) => {
          const next = event.target.value;
          setQuery(next);
          setSeeking(undefined);
          const found = findInTurns(turns, next);
          select(nearestMatch(found, turns, scroller.current), found);
        }}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing || event.keyCode === 229) return;
          if (event.key === "Enter") { event.preventDefault(); if (!matches.length && query.trim() && hasOlderMessages) { if (!seeking) seek(); } else move(event.shiftKey ? -1 : 1); }
          if (event.key === "Escape") { event.preventDefault(); onClose(); }
          if (event.key.toLowerCase() === "g" && (event.metaKey || event.ctrlKey)) { event.preventDefault(); event.stopPropagation(); move(event.shiftKey ? -1 : 1); }
        }}
      />
      <span className="thread-find-count" aria-live="polite">{query.trim() ? (matches.length ? `${position + 1} of ${matches.length}` : "No matches") : ""}</span>
      {hasOlderMessages && <>
        <span className="thread-find-count" role="status">{seeking ? "Searching older messages…" : "Searching loaded messages"}</span>
        {seeking ? <button type="button" className="chip" onClick={() => setSeeking(undefined)}>Stop</button>
          : query.trim() ? <button type="button" className="chip" disabled={loadingOlder} title="Load older messages until one matches" onClick={seek}>Search older</button>
          : <button type="button" className="chip" disabled={loadingOlder} onClick={() => void loadOlderMessages()}>{loadingOlder ? "Loading…" : "Load older"}</button>}
      </>}
      <button type="button" className="chip" disabled={matches.length === 0} onClick={() => move(-1)} aria-label="Previous match" title={`Previous match (${keysText("shift+enter")} or ${keysText("cmd+shift+g")})`}>Previous</button>
      <button type="button" className="chip" disabled={matches.length === 0} onClick={() => move(1)} aria-label="Next match" title={`Next match (Enter or ${keysText("cmd+g")})`}>Next</button>
      <button type="button" className="icon-btn" aria-label="Close find" onClick={onClose}><XIcon size={12} /></button>
    </div>
  );
}
