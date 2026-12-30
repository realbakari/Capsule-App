import { taskProgress, tasksFromRunEvents, type RunEvent } from "@capsule/shared";

/**
 * How far the running turns are, for the bar on the Dock icon. Only an agent's
 * own list of steps says so: with none there is no bar, since any other figure
 * would be made up.
 */
export class DockProgress {
  private readonly runs = new Map<string, { done: number; total: number }>();

  /** True when this event changed how far along a turn is. */
  see(event: RunEvent): boolean {
    const { completedSteps: done, totalSteps: total } = taskProgress(tasksFromRunEvents([event]));
    const known = this.runs.get(event.runId);
    if (!total || known?.done === done && known.total === total) return false;
    this.runs.set(event.runId, { done, total });
    return true;
  }

  ended(runId: string): void { this.runs.delete(runId); }

  /** From 0 to 1, or -1 for no bar. */
  get value(): number {
    const runs = [...this.runs.values()];
    return runs.length ? runs.reduce((sum, run) => sum + run.done, 0) / runs.reduce((sum, run) => sum + run.total, 0) : -1;
  }
}
