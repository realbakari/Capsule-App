import { BackgroundActivity } from "./BackgroundActivity";
import { SnoozeDialog } from "./SnoozeDialog";
import { useTriageShortcuts } from "./useTriageShortcuts";
import { useCloseTab } from "./useCloseTab";
import { useReopenPanel } from "./useReopenPanel";
import { useAttentionTitle } from "./useAttentionTitle";

/** The app-wide pieces of thread triage: its dialog, its shortcuts, closing and reopening panels, and news from other threads. */
export function TriageHost() {
  useTriageShortcuts();
  useCloseTab();
  useReopenPanel();
  useAttentionTitle();
  return <><SnoozeDialog /><BackgroundActivity /></>;
}
