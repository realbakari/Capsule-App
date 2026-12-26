import type { AgentQuestion, ProjectAction, ProjectActionRun, Run, Session } from "@capsule/shared";

const RETRY = "Run it again";
const CONTINUE = "Continue without it";

interface Host {
  actionRun(session: Session, actionId: string): ProjectActionRun | undefined;
  start(session: Session, actionId: string): void;
  /** Calls back when an action or a turn changes, until the returned function is called. */
  onChange(listener: () => void): () => void;
  /** True once this turn was stopped, or Capsule is closing. */
  ended(runId: string): boolean;
  /** The line under the turn saying what it waits for; without `text` it goes. */
  waiting(runId: string, text?: string): void;
  note(runId: string, text: string): void;
  /** Asks the person. Resolves to what they chose, or undefined when they would not say. */
  ask(run: Run, question: AgentQuestion, title: string): Promise<string | undefined>;
}

interface Wait { actionId: string; name: string; skipped?: string }

/**
 * Setup actions a new worktree's first turn waits for. Kept in memory: an
 * action ends with Capsule, so after a restart there is nothing to wait for.
 */
export class SetupWaits {
  private readonly waits = new Map<string, Wait[]>();

  constructor(private readonly host: Host) {}

  add(sessionId: string, action: Pick<ProjectAction, "id" | "name">, skipped?: string): void {
    this.waits.set(sessionId, [...(this.waits.get(sessionId) ?? []).filter((item) => item.actionId !== action.id), { actionId: action.id, name: action.name, ...(skipped ? { skipped } : {}) }]);
  }

  forget(sessionId: string): void {
    this.waits.delete(sessionId);
  }

  /** Holds the turn until its setup has finished, or the person says to go on without it. Throws when it should not be sent. */
  async hold(session: Session, run: Run): Promise<void> {
    if (session.workspaceMode !== "worktree") return;
    for (;;) {
      const [wait] = this.waits.get(session.id) ?? [];
      if (!wait || this.host.ended(run.id)) return;
      if (wait.skipped) {
        this.host.note(run.id, `Setup “${wait.name}” was skipped. ${wait.skipped}`);
        this.done(session.id, wait);
        continue;
      }
      const status = await this.finished(session, run, wait);
      if (status === "ended") return;
      if (status === "completed" || await this.goOn(session, run, wait)) this.done(session.id, wait);
    }
  }

  private done(sessionId: string, wait: Wait): void {
    const left = (this.waits.get(sessionId) ?? []).filter((item) => item !== wait);
    if (left.length) this.waits.set(sessionId, left); else this.waits.delete(sessionId);
  }

  private async finished(session: Session, run: Run, wait: Wait): Promise<"completed" | "failed" | "ended"> {
    const read = () => {
      if (this.host.ended(run.id)) return "ended";
      const status = this.host.actionRun(session, wait.actionId)?.status;
      return status === "running" || status === "stopping" ? undefined : status === "completed" ? "completed" : "failed";
    };
    const now = read();
    if (now) return now;
    this.host.waiting(run.id, `Waiting for setup “${wait.name}” to finish.`);
    const result = await new Promise<"completed" | "failed" | "ended">((resolve) => {
      const off = this.host.onChange(() => { const value = read(); if (value) { off(); resolve(value); } });
    });
    if (result !== "ended") this.host.waiting(run.id);
    return result;
  }

  /** True to go on without it, false to look again. */
  private async goOn(session: Session, run: Run, wait: Wait): Promise<boolean> {
    const last = this.host.actionRun(session, wait.actionId);
    const output = last?.output.trim().split("\n").slice(-6).join("\n").slice(-600);
    const answer = await this.host.ask(run, {
      id: "setup", header: "Setup", multiSelect: false, allowOther: false, secret: false,
      question: `Setup “${wait.name}” ${last?.status === "stopped" ? "was stopped" : "failed"}, so your message has not been sent yet.${output ? `\n\n${output}` : ""}`,
      options: [{ label: RETRY }, { label: CONTINUE, description: "Send the message now. Commands may fail until the setup is done." }],
    }, `Setup “${wait.name}” did not finish`);
    if (this.host.ended(run.id)) return false;
    if (answer === CONTINUE) return true;
    if (answer !== RETRY) throw new Error(`Setup “${wait.name}” did not finish, so your message was not sent. Send it again to choose what to do.`);
    this.host.start(session, wait.actionId);
    return false;
  }
}
