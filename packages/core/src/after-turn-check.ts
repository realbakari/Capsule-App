import type { Project, ProjectAction, Run, Session, VerificationResult } from "@capsule/shared";
import { FollowUpLoopGuard } from "./hooks.js";

/** Enough of the end of a check's output to act on, without filling the agent's context. */
const OUTPUT_KEPT = 6_000;

export interface AfterTurnCheckHost {
  session(id: string): Session | undefined;
  project(id: string): Project | undefined;
  /** The snapshot of the folder as the turn left it has been taken. */
  snapshot(run: Run): Promise<void>;
  changedFiles(run: Run): Promise<boolean>;
  /** An agent is working in this folder again, so a check would read half-made work. */
  busy(run: Run): boolean;
  verify(runId: string, actionId: string): Promise<VerificationResult>;
  /** Queue a message in the conversation, sent when the agent is free. */
  followUp(sessionId: string, content: string): void;
  record(runId: string, message: string, data: Record<string, unknown>): void;
  log(message: string): void;
}

/**
 * Runs the project's check when a turn has changed files, and gives a failure
 * back to the agent. Off unless the person turned it on for that action on
 * this computer: a repository's own file cannot ask for it. After three
 * failures in a row it stops and leaves the result on the turn.
 */
export class AfterTurnCheck {
  private readonly guard = new FollowUpLoopGuard();
  private readonly seen = new Set<string>();

  constructor(private readonly host: AfterTurnCheckHost) {}

  /** Any message about to be sent. One the person wrote starts the count again. */
  sent(sessionId: string, content: string): void { this.guard.sent(sessionId, content); }

  async runEnded(run: Run): Promise<void> {
    if (run.status !== "completed" || this.seen.has(run.id)) return;
    const action = this.action(run);
    if (!action) return;
    this.seen.add(run.id);
    if (this.seen.size > 1_000) this.seen.delete(this.seen.values().next().value!);
    try {
      await this.host.snapshot(run);
      if (!await this.host.changedFiles(run) || this.host.busy(run)) return;
      const result = await this.host.verify(run.id, action.id);
      const code = result.evidence?.exitCode;
      if (result.status === "passed") { this.guard.forget(run.sessionId); return; }
      // A check that was cancelled, ran out of time or lost its files says nothing about the work.
      if (result.status !== "failed" || code === undefined || code === 0 || this.host.busy(run) || !this.host.session(run.sessionId)) return;
      const content = failureMessage(action, code, result.evidence?.output ?? "");
      if (!this.guard.admit(run.sessionId, content)) {
        this.host.record(run.id, `${action.name} still fails after three attempts, so it is yours to decide.`, { queued: false });
        return;
      }
      this.host.followUp(run.sessionId, content);
      this.host.record(run.id, `${action.name} failed, so the agent was asked to fix it.`, { queued: true });
    } catch (error) {
      this.host.log(`The check after turn ${run.id} did not run: ${String(error)}`);
    }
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
  return `${action.name} failed after your last turn (exit code ${code}). Fix what it found.\n\n${fence}\n$ ${action.command}\n${kept || "(no output)"}\n${fence}`;
}
