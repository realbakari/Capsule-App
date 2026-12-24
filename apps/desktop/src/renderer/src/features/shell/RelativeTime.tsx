import { useSyncExternalStore } from "react";
import { compactRelativeTime } from "../../lib/sidebar";

/*
 * One minute clock for every age on screen, so an idle window does not keep
 * saying "now". It stops while the window is hidden and catches up on return.
 */
const listeners = new Set<() => void>();
let timer: number | undefined;
const tick = () => { for (const listener of listeners) listener(); };
const run = () => {
  window.clearInterval(timer);
  timer = document.hidden ? undefined : window.setInterval(tick, 30_000);
  if (!document.hidden) tick();
};
function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  if (listeners.size === 1) {
    document.addEventListener("visibilitychange", run);
    timer = document.hidden ? undefined : window.setInterval(tick, 30_000);
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size) return;
    document.removeEventListener("visibilitychange", run);
    window.clearInterval(timer);
  };
}

/** "3m" or "2h", kept current. Only this text renders again when it changes. */
export function RelativeTime({ at }: { at: string }) {
  const read = () => compactRelativeTime(at);
  return <>{useSyncExternalStore(subscribe, read, read)}</>;
}
