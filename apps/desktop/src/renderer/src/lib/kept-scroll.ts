import { useLayoutEffect, type RefObject } from "react";

/** Where someone was reading each file, for this window's life. */
const places = new Map<string, { top: number; line?: number }>();
const LIMIT = 100;

/** The line of a numbered listing at the top of its scroller. */
function topLine(scroller: HTMLElement): number | undefined {
  const edge = scroller.getBoundingClientRect().top + 4;
  const below = (item: Element) => item.getBoundingClientRect().bottom > edge;
  const chunk = Array.from(scroller.querySelectorAll(".code-chunk")).find(below);
  const line = chunk && Array.from(chunk.querySelectorAll<HTMLElement>(".code-line")).find(below);
  return line ? Number(line.dataset.line) : undefined;
}

/**
 * Opens `key` where it was last read, and a new one at the top. A listing goes
 * back to its line: lines not drawn yet only have a guessed height, so a
 * distance alone would miss. `skip` is for a request that has its own line to show.
 */
export function useKeptScroll(scroller: RefObject<HTMLElement | null>, key: string, skip: boolean, shown: unknown): void {
  useLayoutEffect(() => {
    const node = scroller.current;
    if (!node) return undefined;
    const place = places.get(key);
    if (place && !skip) {
      const line = place.line ? node.querySelector(`.code-line[data-line="${place.line}"]`) : undefined;
      node.scrollTop = line ? node.scrollTop + line.getBoundingClientRect().top - node.getBoundingClientRect().top : place.top;
    }
    const remember = () => {
      if (!node.isConnected || !node.clientHeight) return;
      places.delete(key);
      if (node.scrollTop > 0) places.set(key, { top: node.scrollTop, line: topLine(node) });
      if (places.size > LIMIT) places.delete(places.keys().next().value!);
    };
    node.addEventListener("scroll", remember, { passive: true });
    return () => node.removeEventListener("scroll", remember);
    // Not `skip`: it says how this opening began, and changes nothing after it.
  }, [scroller, key, shown]);
}
