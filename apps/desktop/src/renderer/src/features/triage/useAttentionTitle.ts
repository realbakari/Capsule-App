import { useEffect, useMemo, useSyncExternalStore } from "react";
import { summariseAttention } from "@capsule/shared";
import { useWorkspace } from "../../lib/workspace";

function watchFocus(changed: () => void) {
  window.addEventListener("focus", changed);
  window.addEventListener("blur", changed);
  document.addEventListener("visibilitychange", changed);
  return () => {
    window.removeEventListener("focus", changed);
    window.removeEventListener("blur", changed);
    document.removeEventListener("visibilitychange", changed);
  };
}
const inFront = () => document.hasFocus() && document.visibilityState === "visible";

/**
 * "Capsule (3)" while three threads wait on you, the same count as the Dock
 * badge. It shows in the Window menu and window switchers, and a screen
 * reader reads it when the window comes forward. A paired viewer's tab gets
 * the same count.
 *
 * The open thread is left out only while it is really in front of you: behind
 * another app, or under Settings, what finished there is still unread.
 */
export function useAttentionTitle() {
  const { sessions, projectRuns, sessionId, view } = useWorkspace();
  const focused = useSyncExternalStore(watchFocus, inFront);
  const activeSessionId = focused && view === "chat" ? sessionId : undefined;
  const waiting = useMemo(() => {
    const { counts } = summariseAttention({ sessions, runs: projectRuns ?? [], activeSessionId });
    return counts["needs-input"] + counts.blocked + counts.ready;
  }, [activeSessionId, projectRuns, sessions]);
  useEffect(() => {
    document.title = waiting > 0 ? `Capsule (${waiting})` : "Capsule";
  }, [waiting]);
}
