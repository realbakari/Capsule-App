import type { MessageBoxSyncOptions } from "electron";

const LIVE = new Set(["running", "queued", "waiting", "approval_required"]);

export function liveTurns(runs: ReadonlyArray<{ status: string }>): number {
  return runs.filter((run) => LIVE.has(run.status)).length;
}

export interface QuitPromptHost<W> {
  platform: NodeJS.Platform;
  window(): W | undefined;
  reveal(): void;
  /** Brings the app forward when there is no window to do it. */
  focusApp(): void;
  ask(options: MessageBoxSyncOptions, window: W | undefined): number;
}

/**
 * Whether quitting may go ahead. Quitting stops every agent Capsule started,
 * with or without a window open, so the question does not depend on one.
 */
export function confirmQuit<W>(turns: number, host: QuitPromptHost<W>): boolean {
  if (turns === 0) return true;
  const window = host.window();
  if (window) host.reveal();
  else host.focusApp();
  const choice = host.ask({
    type: "question",
    buttons: ["Quit anyway", "Keep working"],
    defaultId: 1,
    cancelId: 1,
    message: turns === 1 ? "A turn is still running." : `${turns} turns are still running.`,
    detail: "Quitting stops agents started directly by Capsule and disconnects from the Gateway. Gateway-hosted work may continue. Anything already written stays.",
  }, window);
  if (choice === 0) return true;
  // Closing the last window is what asked to quit here, and without the Dock
  // there may be no other way back to the work being kept.
  if (!window && host.platform !== "darwin") host.reveal();
  return false;
}
