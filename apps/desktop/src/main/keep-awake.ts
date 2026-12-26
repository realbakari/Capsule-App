/**
 * Whether an agent is working. A thread's agent stays connected between turns
 * ("waiting", or "running" before its first prompt), so its state says it is
 * available, not busy; only a run, an agent still starting, or something an
 * agent says it left running is work.
 */
export function agentsAtWork(
  runs: ReadonlyArray<{ status: string }>,
  sessions: ReadonlyArray<{ harnessState?: string }>,
  background = false,
): boolean {
  return background || runs.some((run) => ["running", "waiting", "approval_required"].includes(run.status))
    || sessions.some((session) => session.harnessState === "spawning");
}

/** How long the computer stays awake after the last work ends: long enough to read the result and send the next message. */
export const AWAKE_GRACE_MS = 60_000;

/** Holds sleep off while agents work, and a little after, so a gap between turns does not put the computer to sleep. */
export class AwakeHold {
  private id: number | undefined;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly blocker: { start(): number; stop(id: number): void }) {}

  update(enabled: boolean, working: boolean): void {
    if (!enabled) { this.release(); return; }
    if (working) {
      clearTimeout(this.timer);
      this.timer = undefined;
      this.id ??= this.blocker.start();
    } else if (this.id !== undefined && !this.timer) {
      this.timer = setTimeout(() => this.release(), AWAKE_GRACE_MS);
      this.timer.unref?.();
    }
  }

  /** Now, without the wait: turned off, or Capsule is quitting. */
  release(): void {
    clearTimeout(this.timer);
    this.timer = undefined;
    if (this.id === undefined) return;
    this.blocker.stop(this.id);
    this.id = undefined;
  }
}
