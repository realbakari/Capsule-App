import type { DelegatedTask } from "@capsule/shared";

/** How long a running turn may say nothing before the status line mentions it. */
export const QUIET_AFTER_MS = 60_000;

/** Whole minutes since anything arrived, once it has been long enough to wonder about. */
export function quietMinutes(lastEventAt: string | undefined, now: number): number | undefined {
  const at = lastEventAt ? Date.parse(lastEventAt) : Number.NaN;
  const quiet = now - at;
  return quiet >= QUIET_AFTER_MS ? Math.floor(quiet / 60_000) : undefined;
}

/** Subagents still at work, for the status line; a finished one is already in the turn's log. */
export function workingAgents(tasks: readonly DelegatedTask[]): DelegatedTask[] {
  return tasks.filter((task) => task.status === "running" || task.status === "pending");
}

/** "14 steps, 2 failed" beside how long a finished turn worked. */
export function stepSummary(tools: readonly { status: string }[]): string | undefined {
  if (!tools.length) return undefined;
  const count = (status: string) => tools.filter((tool) => tool.status === status).length;
  const failed = count("failed");
  const denied = count("denied");
  return `${tools.length} ${tools.length === 1 ? "step" : "steps"}${failed ? `, ${failed} failed` : ""}${denied ? `, ${denied} denied` : ""}`;
}
