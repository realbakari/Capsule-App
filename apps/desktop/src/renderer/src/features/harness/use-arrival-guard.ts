import { useLayoutEffect, useRef, type KeyboardEvent, type SyntheticEvent } from "react";

/** Long enough for the second half of a double click, short enough not to be noticed while reading. */
export const QUIET_MS = 600;

/**
 * A request can take the place of the one just answered between two clicks.
 * Input that lands right after `shown` changes was aimed at what stood there
 * before, so it is dropped, and dropping it restarts the wait. The first card
 * counts too: it pushes the page up under the pointer.
 */
export function useArrivalGuard(shown: string) {
  const until = useRef(0);
  useLayoutEffect(() => {
    until.current = performance.now() + QUIET_MS;
  }, [shown]);
  const drop = (event: SyntheticEvent) => {
    if (performance.now() >= until.current) return;
    until.current = performance.now() + QUIET_MS;
    event.preventDefault();
    event.stopPropagation();
  };
  return {
    onPointerDownCapture: drop,
    onClickCapture: drop,
    onSubmitCapture: drop,
    onKeyDownCapture: (event: KeyboardEvent) => {
      const typing = event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement;
      if (event.key !== "Enter" && (typing || !/^[ \d]$/.test(event.key))) return;
      // A held key never answers anything, however long the card has been there.
      if (event.repeat && !typing) { event.preventDefault(); event.stopPropagation(); return; }
      drop(event);
    },
  };
}
