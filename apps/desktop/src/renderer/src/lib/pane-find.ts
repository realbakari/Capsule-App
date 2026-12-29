import { useEffect, useState, type RefObject } from "react";

/** Asks the pane that holds focus to open its own find; the workspace's ⌘F sends it. */
const PANE_FIND_EVENT = "capsule:pane-find";

/** Opens find in the pane around `focused`. False when that pane has none, so the conversation's find opens. */
export function findInPane(focused: Element | null): boolean {
  const pane = focused?.closest("[data-find-pane]");
  return Boolean(pane && !pane.dispatchEvent(new CustomEvent(PANE_FIND_EVENT, { cancelable: true })));
}

/** Counts the times ⌘F was pressed in the pane around `inside`; 0 while its find is closed. */
export function usePaneFind(inside: RefObject<Element | null>, available = true): [asked: number, close: () => void] {
  const [asked, setAsked] = useState(0);
  useEffect(() => {
    const pane = available ? inside.current?.closest("[data-find-pane]") : undefined;
    const open = (event: Event) => { event.preventDefault(); setAsked((count) => count + 1); };
    pane?.addEventListener(PANE_FIND_EVENT, open);
    return () => pane?.removeEventListener(PANE_FIND_EVENT, open);
  }, [inside, available]);
  return [available ? asked : 0, () => setAsked(0)];
}

const LIMIT = 5_000;

/** Where `query` starts in `text`, ignoring case. A few letters change length when lowered, so offsets are checked against the text. */
export function findOffsets(text: string, query: string): number[] {
  if (!query.trim()) return [];
  const pattern = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "giu");
  const found: number[] = [];
  for (let match = pattern.exec(text); match && found.length < LIMIT; match = pattern.exec(text)) found.push(match.index);
  return found;
}

/** The same matches as ranges over what `host` shows, across highlighted pieces of one line. */
export function findRanges(host: Element, query: string): Range[] {
  const nodes: Array<{ node: Text; start: number }> = [];
  let text = "";
  const walker = document.createTreeWalker(host, NodeFilter.SHOW_TEXT, (node) => node.parentElement?.closest("[aria-hidden]") ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT);
  while (walker.nextNode()) { const node = walker.currentNode as Text; nodes.push({ node, start: text.length }); text += node.data; }
  let at = 0;
  const place = (range: Range, offset: number, end: boolean) => {
    while (at + 1 < nodes.length && (end ? nodes[at + 1]!.start < offset : nodes[at + 1]!.start <= offset)) at += 1;
    range[end ? "setEnd" : "setStart"](nodes[at]!.node, offset - nodes[at]!.start);
  };
  return findOffsets(text, query).map((start) => {
    const range = document.createRange();
    place(range, start, false);
    place(range, start + query.length, true);
    return range;
  });
}

/** Whether a match is above what `view` shows (-1), on it (0) or below it (1). */
function placeOf(range: Range, view: DOMRect): -1 | 0 | 1 {
  const against = (box: DOMRect) => box.bottom <= view.top ? -1 : box.top >= view.bottom ? 1 : 0;
  // A part of a long file that is not drawn has a guessed height, and its lines measure outside it. Its own box is where it is.
  const part = range.startContainer.parentElement?.closest(".code-chunk");
  return (part && against(part.getBoundingClientRect())) || against(range.getBoundingClientRect());
}

/**
 * Where a find that was just typed begins: the match it is on while that is on
 * screen, so typing on does not climb the page, or else the first match at or
 * below the top of what `scroller` shows. Past the last one it is the first.
 */
export function nearestRange(ranges: readonly Range[], scroller: Element, current?: Range): number {
  const view = scroller.getBoundingClientRect();
  const held = current?.startContainer.isConnected && placeOf(current, view) === 0 ? current : undefined;
  const reached = (range: Range) => held ? range.compareBoundaryPoints(Range.START_TO_START, held) >= 0 : placeOf(range, view) >= 0;
  // Matches run down the page, and measuring each of thousands would lay out text that is not drawn yet.
  let low = 0, high = ranges.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (reached(ranges[middle]!)) high = middle; else low = middle + 1;
  }
  return low < ranges.length ? low : 0;
}

/* The DOM lib this app builds with leaves out the registry's map methods. */
export interface HighlightRegistry { set(name: string, highlight: Highlight): unknown; delete(name: string): unknown }
export function highlightRegistry(): HighlightRegistry | undefined {
  return typeof Highlight === "undefined" ? undefined : (CSS as unknown as { highlights?: HighlightRegistry }).highlights;
}

/** Paints matches without touching the page's own nodes, so a selection or a copy is unaffected. */
export function paintMatches(ranges: readonly Range[], current?: Range): () => void {
  const registry = highlightRegistry();
  if (!registry) return () => undefined;
  registry.set("capsule-pane-find", new Highlight(...ranges.filter((range) => range !== current)));
  registry.set("capsule-pane-find-current", current ? new Highlight(current) : new Highlight());
  return () => { registry.delete("capsule-pane-find"); registry.delete("capsule-pane-find-current"); };
}
