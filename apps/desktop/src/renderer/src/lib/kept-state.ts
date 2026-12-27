import { useCallback, useReducer, useRef } from "react";

/*
 * State that outlives its component for as long as the window does. The panel
 * draws one tool at a time, so a glance at Files would otherwise undo how a
 * diff was folded and laid out. Memory only: like a scroll position, this is
 * where someone was a moment ago, not a preference worth a restart.
 */
const kept = new Map<string, unknown>();
/** Oldest first, so a long day of reviews does not hold every one of them. */
const LIMIT = 200;

/** `useState` under a name. The key says what is kept and whose it is; a new key starts from `initial`. No key keeps nothing past the component. */
export function useKeptState<T>(key: string | undefined, initial: T): [T, (change: (current: T) => T) => void] {
  const [, redraw] = useReducer((count: number) => count + 1, 0);
  const own = useRef(new Map<string, unknown>());
  const store = key === undefined ? own.current : kept;
  const name = key ?? "";
  const read = () => store.has(name) ? store.get(name) as T : initial;
  const change = useCallback((next: (current: T) => T) => {
    const value = next(read());
    store.delete(name);
    store.set(name, value);
    if (store.size > LIMIT) store.delete(store.keys().next().value!);
    redraw();
  }, [store, name, initial]);
  return [read(), change];
}
