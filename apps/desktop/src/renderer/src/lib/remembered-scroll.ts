import { useLayoutEffect, useRef } from "react";

/**
 * Where a pane was scrolled to, remembered across unmounts.
 *
 * The inspector renders one tool at a time, so switching from Review to
 * Files and back unmounts the pane and its scroll position with it: read
 * halfway down a long diff, glance at a file, and you are back at the
 * top. The offsets live in module memory rather than storage — this is where
 * you were a moment ago, not a preference worth surviving a restart.
 */
const offsets = new Map<string, number>();

/** Forgets every remembered position. For a test. */
export function clearRememberedScroll(): void {
  offsets.clear();
}

/** Keeps `node` where `key` was last left, then notes where it goes. Returns what stops it. */
function follow(node: HTMLElement, key: string): () => void {
  let wanted = offsets.get(key) ?? 0;
  let placed = 0;
  // What the pane shows may still be on its way, and too short to scroll until it is here.
  const arriving = new MutationObserver(() => restore());
  const settle = () => { wanted = 0; arriving.disconnect(); };
  const restore = () => {
    if (!wanted) return;
    node.scrollTop = wanted;
    placed = node.scrollTop;
    if (placed >= wanted - 1) settle();
  };
  const remember = () => {
    // Only as far down as there was anything to show: not a place anyone chose.
    if (wanted && node.scrollTop === placed) return;
    settle();
    offsets.set(key, node.scrollTop);
  };
  const reader = ["wheel", "pointerdown", "keydown"] as const;
  if (wanted) arriving.observe(node, { childList: true, subtree: true });
  // Before paint, so the pane does not show its top for a frame and then jump.
  if (wanted) restore();
  // The same pane may have been showing something else, further down.
  else node.scrollTop = 0;
  node.addEventListener("scroll", remember, { passive: true });
  for (const type of reader) node.addEventListener(type, settle, { passive: true });
  return () => {
    settle();
    node.removeEventListener("scroll", remember);
    for (const type of reader) node.removeEventListener(type, settle);
  };
}

/**
 * A ref for the scrolling element, restored to its last offset when it appears.
 *
 * `key` should name what is being scrolled, including whose it is — a Review
 * pane's position belongs to one thread, and restoring it into another would
 * be worse than starting at the top.
 */
export function useRememberedScroll<T extends HTMLElement>(key: string) {
  const ref = useRef<T>(null);
  const followed = useRef<{ node: T; key: string; stop: () => void }>(undefined);

  // After every render: the element comes and goes while its owner stays, with the same key.
  useLayoutEffect(() => {
    const node = ref.current;
    if (followed.current?.node === node && followed.current?.key === key) return;
    followed.current?.stop();
    followed.current = node ? { node, key, stop: follow(node, key) } : undefined;
  });
  useLayoutEffect(() => () => { followed.current?.stop(); followed.current = undefined; }, []);

  return ref;
}
