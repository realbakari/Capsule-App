import type { Project, ProjectAction, Run, Session, VerificationResult } from "@capsule/shared";
import type { FollowUpLoopGuard } from "./hooks.js";

/** Enough of the end of a check's output to act on, without filling the agent's context. */
const OUTPUT_KEPT = 6_000;

/** What anything that looks at a finished turn needs to know about it. */
export interface FinishedTurnHost {
  /** The snapshot of the folder as the turn left it has been taken. */
  snapshot(run: Run): Promise<void>;
  changedFiles(run: Run): Promise<boolean>;
  /** An agent is working in this folder again, so a check would read half-made work. */
  busy(run: Run): boolean;
  /** Queue a message in the conversation, sent when the agent is free. */
  followUp(sessionId: string, content: string): void;
  log(message: string): void;
}

export interface AfterTurnCheckHost extends FinishedTurnHost {
  session(id: string): Session | undefined;
  project(id: string): Project | undefined;
  verify(runId: string, actionId: string): Promise<VerificationResult>;
  record(runId: string, message: string, data: Record<string, unknown>): void;
}

/**
 * Runs the project's check when a turn has changed files, and gives a failure
 * back to the agent. Off unless the person turned it on for that action on
 * this computer: a repository's own file cannot ask for it. After three
 * failures in a row it stops and leaves the result on the turn.
 */
export class AfterTurnCheck {
  private readonly seen = new Set<string>();

  constructor(private readonly host: AfterTurnCheckHost, private readonly guard: FollowUpLoopGuard) {}

  /** Whether the work stands as far as the check can tell, so that another agent may read it. Nothing when this turn left nothing to check. */
  async runEnded(run: Run): Promise<boolean | undefined> {
    if (run.status !== "completed" || this.seen.has(run.id)) return undefined;
    const action = this.action(run);
    if (!action) return true;
    this.seen.add(run.id);
    if (this.seen.size > 1_000) this.seen.delete(this.seen.values().next().value!);
    try {
      await this.host.snapshot(run);
      if (!await this.host.changedFiles(run)) return undefined;
      if (this.host.busy(run)) { this.seen.delete(run.id); return false; }
      const result = await this.host.verify(run.id, action.id);
      const code = result.evidence?.exitCode;
      if (result.status === "passed") { this.guard.forget(run.sessionId, "check"); return true; }
      if (result.evidence?.noTests) this.host.record(run.id, `${action.name} ran no tests, so nothing has checked this turn.`, { queued: false });
      // A check that was cancelled, ran out of time or lost its files says nothing about the work.
      if (result.status !== "failed" || code === undefined || code === 0 || this.host.busy(run) || !this.host.session(run.sessionId)) return false;
      const content = failureMessage(action, code, result.evidence?.output ?? "");
      if (!this.guard.admit(run.sessionId, "check", content)) {
        this.host.record(run.id, `${action.name} still fails after three attempts, so it is yours to decide.`, { queued: false });
        return false;
      }
      this.host.followUp(run.sessionId, content);
      this.host.record(run.id, `${action.name} failed, so the agent was asked to fix it.`, { queued: true });
    } catch (error) {
      this.host.log(`The check after turn ${run.id} did not run: ${String(error)}`);
    }
    return false;
  }

  private action(run: Run): ProjectAction | undefined {
    const session = this.host.session(run.sessionId);
    if (!session || session.temporary) return undefined;
    return this.host.project(run.projectId)?.actions?.find((action) => action.check && action.checkAfterTurn);
  }
}

function failureMessage(action: ProjectAction, code: number, output: string): string {
  const kept = output.trim().slice(-OUTPUT_KEPT);
  const longest = Math.max(0, ...(kept.match(/`+/gu) ?? []).map((ticks) => ticks.length));
  const fence = "`".repeat(Math.max(3, longest + 1));
  return `${action.name} failed after your last turn (exit code ${code}). Fix the cause and leave the check as it is. If the check itself is wrong, say so instead of changing it.\n\n${fence}\n$ ${action.command}\n${kept || "(no output)"}\n${fence}`;
}
