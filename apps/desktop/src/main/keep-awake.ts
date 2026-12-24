/**
 * Whether an agent is working. A thread's agent stays connected between turns
 * ("waiting", or "running" before its first prompt), so its state says it is
 * available, not busy; only a run, or an agent still starting, is work.
 */
export function agentsAtWork(
  runs: ReadonlyArray<{ status: string }>,
  sessions: ReadonlyArray<{ harnessState?: string }>,
): boolean {
  return runs.some((run) => ["running", "waiting", "approval_required"].includes(run.status))
    || sessions.some((session) => session.harnessState === "spawning");
}
