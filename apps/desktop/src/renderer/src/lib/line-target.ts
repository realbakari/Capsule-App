/** Where a 1-based line sits in text, as character offsets; nothing past the last line. */
export function lineSpan(text: string, line: number): { start: number; end: number } | undefined {
  if (!Number.isInteger(line) || line < 1) return undefined;
  let start = 0;
  for (let current = 1; current < line; current++) {
    const next = text.indexOf("\n", start);
    if (next < 0) return undefined;
    start = next + 1;
  }
  const end = text.indexOf("\n", start);
  return { start, end: end < 0 ? text.length : end };
}

/** A DOM range over one line of a highlighted block, whose text is split across token spans. */
export function rangeForLine(root: Node, line: number): Range | undefined {
  const span = lineSpan(root.textContent ?? "", line);
  if (!span) return undefined;
  const range = document.createRange();
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let offset = 0;
  let started = false;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const length = node.textContent?.length ?? 0;
    if (!started && span.start <= offset + length) { range.setStart(node, span.start - offset); started = true; }
    if (started && span.end <= offset + length) { range.setEnd(node, span.end - offset); return range; }
    offset += length;
  }
  return started ? range : undefined;
}

/** Frames without movement before a place counts as settled. A part is drawn after the frame that brought it on screen. */
const SETTLED = 4;

/**
 * Brings a place in a long file to the middle of `scroller`, and again when
 * the parts around it are drawn: each trades a guessed height for its real
 * one, which moves everything below. It gives way as soon as the reader
 * scrolls, which moves the page but not the place within it. Returns a way to stop.
 */
export function centerInFile(node: Element, scroller: Element): () => void {
  const where = () => { const top = node.getBoundingClientRect().top; return { top, scroll: scroller.scrollTop, inFile: top + scroller.scrollTop }; };
  const center = () => { node.scrollIntoView({ block: "center" }); return where(); };
  let frame = 0, still = 0, left = 30;
  let placed = center();
  const check = () => {
    if (!node.isConnected) return;
    const now = where();
    const moved = Math.abs(now.inFile - placed.inFile) >= 1;
    if (!moved && Math.abs(now.scroll - placed.scroll) >= 1) return;
    if (moved && Math.abs(now.top - placed.top) >= 1) { still = 0; placed = center(); }
    else { still += 1; placed = now; }
    if (still < SETTLED && left-- > 0) frame = requestAnimationFrame(check);
  };
  frame = requestAnimationFrame(check);
  return () => cancelAnimationFrame(frame);
}
