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
export function confirmQuit<W>(turns: number, host: QuitPromptHost<W>, terminals = 0): boolean {
  if (turns === 0 && terminals === 0) return true;
  const window = host.window();
  if (window) host.reveal();
  else host.focusApp();
  const choice = host.ask({
    type: "question",
    buttons: ["Quit anyway", "Keep working"],
    defaultId: 1,
    cancelId: 1,
    message: turns === 0 ? programs(terminals) : turns === 1 ? "A turn is still running." : `${turns} turns are still running.`,
    detail: turns === 0 ? `Quitting stops ${terminals === 1 ? "it" : "them"}.` : `${terminals ? `${programs(terminals)} ` : ""}Quitting stops agents started directly by Capsule and disconnects from the Gateway. Gateway-hosted work may continue. Anything already written stays.`,
  }, window);
  if (choice === 0) return true;
  // Closing the last window is what asked to quit here, and without the Dock
  // there may be no other way back to the work being kept.
  if (!window && host.platform !== "darwin") host.reveal();
  return false;
}

const programs = (count: number) => count === 1 ? "A program is still running in a terminal." : `Programs are still running in ${count} terminals.`;

/** How many shells have a program running. Windows cannot tell, so there a shell is never counted, as when closing one tab. */
export async function busyTerminals(shells: Iterable<{ idle(): Promise<boolean> }>, platform: NodeJS.Platform): Promise<number> {
  if (platform === "win32") return 0;
  const idle = await Promise.all([...shells].map((shell) => shell.idle().catch(() => true)));
  return idle.filter((value) => !value).length;
}

/** The question before a reload or a closed window ends running programs, or nothing when none would end. */
export function terminalsPrompt(count: number, action: "reload" | "close"): MessageBoxSyncOptions | undefined {
  if (count === 0) return undefined;
  return {
    type: "question",
    buttons: [action === "reload" ? "Reload anyway" : "Close anyway", "Cancel"],
    defaultId: 1,
    cancelId: 1,
    message: programs(count),
    detail: `${action === "reload" ? "Reloading" : "Closing the window"} stops ${count === 1 ? "it" : "them"}. Agents keep working.`,
  };
}
