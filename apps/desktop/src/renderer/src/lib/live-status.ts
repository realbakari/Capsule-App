import type { DelegatedTask } from "@capsule/shared";
import { formatDuration } from "./turns";

/** How long a running turn may say nothing before the status line mentions it. */
export const QUIET_AFTER_MS = 60_000;

/** Whole minutes since anything arrived, once it has been long enough to wonder about. */
export function quietMinutes(lastEventAt: string | undefined, now: number): number | undefined {
  const at = lastEventAt ? Date.parse(lastEventAt) : Number.NaN;
  const quiet = now - at;
  return quiet >= QUIET_AFTER_MS ? Math.floor(quiet / 60_000) : undefined;
}

/** The step to tell while several run: the newest that takes time. Claude calls a batch at once, and a read beside a command is over in no time. */
export function stepUnderWay<T extends { kind: string }>(running: readonly T[]): T | undefined {
  return running.findLast((tool) => tool.kind !== "read" && tool.kind !== "search") ?? running.at(-1);
}

/** Subagents still at work, for the status line; a finished one is already in the turn's log. */
export function workingAgents(tasks: readonly DelegatedTask[]): DelegatedTask[] {
  // One sent to the background is reported done as soon as it starts.
  return tasks.filter((task) => task.status === "running" || task.status === "pending" || (task.status === "completed" && task.background && !task.finished));
}

/** "14 steps, 2 failed" beside how long a finished turn worked. `partial`: there were more than are listed. */
export function stepSummary(tools: readonly { status: string }[], partial = false): string | undefined {
  if (!tools.length) return undefined;
  const count = (status: string) => tools.filter((tool) => tool.status === status).length;
  const failed = count("failed");
  const denied = count("denied");
  return `${partial ? "at least " : ""}${tools.length} ${tools.length === 1 ? "step" : "steps"}${failed ? `, ${failed} failed` : ""}${denied ? `, ${denied} not allowed` : ""}`;
}

/** What an agent left running after its reply. */
export function backgroundLabel(tasks: readonly string[]): string | undefined {
  if (!tasks.length) return undefined;
  return `Running in the background: ${tasks.slice(0, 3).join(", ")}${tasks.length > 3 ? ` and ${tasks.length - 3} more` : ""}`;
}

/** How long a subagent took, or has been going while its turn is live. */
export function delegationTime(task: DelegatedTask, live: boolean, now: number): string | undefined {
  const end = task.endedAt ? Date.parse(task.endedAt) : live && task.status !== "unknown" ? now : NaN;
  const took = end - Date.parse(task.startedAt ?? "");
  return took >= 1_000 ? formatDuration(took) : undefined;
}
