import { ENDED_RUN_STATUSES, REPORT_GRACE_MS, type Run } from "@capsule/shared";

/** Checkpoint and verification metadata updates are not new completions. */
export class RunNotifications {
  private readonly settled = new Set<string>();
  private readonly held = new Map<string, Run>();

  constructor(private readonly subagentsAtWork: (sessionId: string) => number, private readonly tell: (run: Run) => void) {}

  /** A turn that finished while subagents work on is not the end: the agent answers again once they report. */
  see(run: Run): void {
    if (!ENDED_RUN_STATUSES.has(run.status)) { this.held.delete(run.sessionId); return; }
    if (this.settled.has(run.id)) return;
    this.settled.add(run.id);
    // This is a live-notification guard, not another copy of run history.
    if (this.settled.size > 4096) this.settled.delete(this.settled.values().next().value!);
    if (run.status === "completed" && this.subagentsAtWork(run.sessionId)) this.held.set(run.sessionId, run);
    else { this.held.delete(run.sessionId); this.tell(run); }
  }

  /** Capsule is closing, and with it the conversations a held finish would be told from. */
  stop(): void {
    this.held.clear();
  }

  /** What the agent runs has changed. With no subagent left and no further answer, the finish it held is told. */
  workChanged(sessionId: string): void {
    const run = this.held.get(sessionId);
    if (!run || this.subagentsAtWork(sessionId)) return;
    setTimeout(() => {
      if (this.held.get(sessionId) !== run || this.subagentsAtWork(sessionId)) return;
      this.held.delete(sessionId);
      this.tell(run);
    }, REPORT_GRACE_MS).unref();
  }
}
