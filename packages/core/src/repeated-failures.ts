const MANY = 5;

/** Notices an agent that keeps making the same call and keeps failing at it, so the person can step in. */
export class RepeatedFailures {
  private readonly runs = new Map<string, { calls: Map<string, string>; last?: string; failed: number }>();

  /** What a step is. Many agents say so only as it starts. */
  began(runId: string, step: string, call: string): void {
    const run = this.runs.get(runId) ?? { calls: new Map(), failed: 0 };
    if (!run.calls.has(step)) run.calls.set(step, call);
    this.runs.set(runId, run);
  }

  /** A step ended. True once, when the same call has failed five times in a row in this run. One whose call was never said does not count. */
  ended(runId: string, step: string, failed: boolean): boolean {
    const run = this.runs.get(runId);
    const call = run?.calls.get(step);
    if (!run || call === undefined) return false;
    // Told twice, it still ended once.
    if (call === "") return false;
    run.calls.set(step, "");
    run.failed = !failed ? 0 : call === run.last ? run.failed + 1 : 1;
    run.last = call;
    return run.failed === MANY;
  }

  finishRun(runId: string): void {
    this.runs.delete(runId);
  }
}
