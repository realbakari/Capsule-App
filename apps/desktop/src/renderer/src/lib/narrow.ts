import { useSyncExternalStore } from "react";

/**
 * Below this width — a phone paired to the desktop, or a very small window —
 * the sidebar becomes a drawer over the content instead of a column beside it.
 * Kept in step with the `max-width: 640px` block in styles.css.
 */
export const NARROW_QUERY = "(max-width: 640px)";

export function isNarrow(): boolean {
  return typeof matchMedia === "function" && matchMedia(NARROW_QUERY).matches;
}

/** At this width the side panel lies over the conversation instead of beside it. Kept in step with the `max-width: 1100px` block in styles.css. */
const PANEL_COVERS_QUERY = "(max-width: 1100px)";

/** Whether an open side panel covers the terminal under the conversation. */
export function panelCovers(): boolean {
  return typeof matchMedia === "function" && matchMedia(PANEL_COVERS_QUERY).matches;
}

function onWidth(changed: () => void): () => void {
  const media = matchMedia(PANEL_COVERS_QUERY);
  media.addEventListener("change", changed);
  return () => media.removeEventListener("change", changed);
}

export const usePanelCovers = (): boolean => useSyncExternalStore(onWidth, panelCovers, () => false);
