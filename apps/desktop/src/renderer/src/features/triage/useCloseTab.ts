import { useEffect, useRef } from "react";
import { useWorkspace } from "../../lib/workspace";
import { topModal } from "../../lib/modal-focus";

/** Sent by the menu's Close Tab. Left unhandled, the window closes instead. */
export const CLOSE_TAB_EVENT = "capsule:close-tab";
/** Sent to the terminal the keyboard is in; it asks first when something is running. */
export const CLOSE_TERMINAL_TAB_EVENT = "capsule:close-terminal-tab";

/** A second press this soon was meant for what has just closed, not for the window. */
const CLOSE_PAUSE_MS = 500;

/** Close Tab closes what the keyboard is in: the palette or a file search, a terminal tab, or the side panel. */
export function useCloseTab() {
  const { setInspectorOpen } = useWorkspace();
  const closePanel = useRef(setInspectorOpen);
  closePanel.current = setInspectorOpen;
  useEffect(() => {
    let closedAt = -Infinity;
    const close = (event: Event) => {
      // A dialog is waiting for an answer: pressing the key again must not take the window with it.
      const modal = topModal();
      if (modal) { event.preventDefault(); modal.close?.(); return; }
      const focused = document.activeElement;
      const terminal = focused?.closest('[data-keymap-context="terminal"]');
      if (terminal) {
        event.preventDefault();
        terminal.dispatchEvent(new Event(CLOSE_TERMINAL_TAB_EVENT));
        closedAt = event.timeStamp;
      } else if (focused?.closest('[data-keymap-context="panel"]')) {
        event.preventDefault();
        closePanel.current(false);
        closedAt = event.timeStamp;
      } else if (event.timeStamp - closedAt < CLOSE_PAUSE_MS) event.preventDefault();
    };
    window.addEventListener(CLOSE_TAB_EVENT, close);
    return () => window.removeEventListener(CLOSE_TAB_EVENT, close);
  }, []);
}
