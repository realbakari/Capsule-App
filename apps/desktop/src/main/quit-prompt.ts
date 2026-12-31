import type { MessageBoxSyncOptions } from "electron";

export interface QuitPromptHost<W> {
  window(): W | undefined;
  /** Opens the window when there is none, and otherwise shows it. */
  reveal(): void;
  /** Never the kind that waits in place: that would freeze every agent for as long as the question is up. */
  ask(options: MessageBoxSyncOptions, window: W | undefined): Promise<number>;
}

/**
 * Whether quitting may go ahead. Quitting stops every agent Capsule started,
 * with or without a window open. The question opens one: on a Mac a question
 * without a window freezes the app, and it shows the work that would end.
 */
export async function confirmQuit<W>(turns: number, host: QuitPromptHost<W>, terminals = 0, background = 0): Promise<boolean> {
  if (turns === 0 && terminals === 0 && background === 0) return true;
  const agents = background === 0 ? "" : background === 1 ? "An agent is still working in the background." : `${background} agents are still working in the background.`;
  /** What else would end, after the first thing named. */
  const besides = [turns ? agents : "", (turns || agents) && terminals ? programs(terminals) : ""].filter(Boolean).map((line) => `${line} `).join("");
  if (!host.window()) host.reveal();
  host.reveal();
  return await host.ask({
    type: "question",
    buttons: ["Quit anyway", "Keep working"],
    defaultId: 1,
    cancelId: 1,
    message: turns === 0 ? agents || programs(terminals) : turns === 1 ? "A turn is still running." : `${turns} turns are still running.`,
    detail: turns === 0 ? `${besides}Quitting stops ${terminals + background === 1 ? "it" : "them"}.` : `${besides}Quitting stops agents started directly by Capsule and disconnects from the Gateway. Gateway-hosted work may continue. Anything already written stays.`,
  }, host.window()) === 0;
}

const programs = (count: number) => count === 1 ? "A program is still running in a terminal." : `Programs are still running in ${count} terminals.`;

/** How many shells have a program running. Windows cannot tell, so there a shell is never counted, as when closing one tab. */
export async function busyTerminals(shells: Iterable<{ idle(): Promise<boolean> }>, platform: NodeJS.Platform): Promise<number> {
  if (platform === "win32") return 0;
  const idle = await Promise.all([...shells].map((shell) => shell.idle().catch(() => true)));
  return idle.filter((value) => !value).length;
}

/** The question before a reload or a closed window ends running programs, or nothing when none would end. */
export function terminalsPrompt(count: number, action: "reload" | "close" | "update"): MessageBoxSyncOptions | undefined {
  if (count === 0) return undefined;
  return {
    type: "question",
    buttons: [{ reload: "Reload anyway", close: "Close anyway", update: "Restart anyway" }[action], "Cancel"],
    defaultId: 1,
    cancelId: 1,
    message: programs(count),
    detail: `${{ reload: "Reloading", close: "Closing the window", update: "Restarting to update" }[action]} stops ${count === 1 ? "it" : "them"}.${action === "update" ? "" : " Agents keep working."}`,
  };
}
