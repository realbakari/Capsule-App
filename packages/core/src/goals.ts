import { goalCommand, goalRefusal, goalUnavailable, nowIso, readQuotes, type GoalRoute, type MessageAttachment, type ReportedGoal, type Run, type Session, type SessionGoal, type TurnMode } from "@capsule/shared";
import type { CapsuleRepositories } from "@capsule/database";

/*
 * A conversation's goal. The agent owns the loop: it checks its own work and
 * starts its next step. This keeps what it reports, decides which messages
 * set one, and takes back a goal an agent may still hold when Capsule no
 * longer shows a turn working on it.
 */

type Repos = Pick<CapsuleRepositories, "getSession" | "setSessionGoal" | "findReplyRun">;

export interface GoalsHost {
  repos: Repos;
  route(session: Session, harnessId?: string): GoalRoute;
  /** The agent's own slash commands, for one that has a /goal Capsule can't follow. */
  agentCommands(session: Session): readonly string[];
  /** Ask a running agent to let go of its goal, or to pause it where it can with `keep`; false when no agent is running to be asked. */
  release(session: Session, keep?: boolean): Promise<boolean>;
  stop(runId: string): Promise<unknown>;
  changed(sessionId: string): void;
  record(runId: string, message: string, data: Record<string, unknown>): void;
}

const WORDS: Partial<Record<ReportedGoal["status"], string>> = {
  complete: "Goal met", blocked: "Goal blocked", paused: "Goal paused", ended: "Goal ended",
  "usage-limited": "Goal paused at a usage limit", "budget-limited": "Goal reached its budget",
};

export class Goals {
  constructor(private readonly host: GoalsHost) {}

  /**
   * The goal this message sets or picks up again, or undefined for an
   * ordinary message. Throws, before anything is recorded, when it asks for a
   * goal that can't be had.
   */
  fromMessage(session: Session, input: { content: string; attachments?: readonly MessageAttachment[]; skillId?: string; harnessId?: string; turnMode?: TurnMode }): { objective: string } | undefined {
    const command = goalCommand(input.content);
    if (!command) return undefined;
    const route = this.host.route(session, input.harnessId);
    const unavailable = goalUnavailable(route);
    // An agent with a /goal of its own still gets it. OpenCode says it has one only once it runs.
    const commands = this.host.agentCommands(session);
    if (unavailable && (commands.some((name) => name.replace(/^\//u, "").toLowerCase() === "goal") || (!commands.length && route.harnessId === "opencode" && route.runtime === "direct"))) return undefined;
    if (unavailable) throw new Error(unavailable);
    const held = this.shown(session);
    if (command.type === "show") throw new Error("Say what to reach, such as /goal the tests pass.");
    if (command.type === "pause") throw new Error("Stop the turn to pause its goal.");
    if (command.type === "clear") throw new Error(held ? "Clear the goal from its row above the message field." : "This conversation has no goal.");
    if (command.type === "resume" && readQuotes(input.content).quotes.length) throw new Error("A goal goes on as it was set. Remove the quote, or send it as a message of its own.");
    const objective = command.type === "set" ? command.objective : held?.objective;
    if (!objective) throw new Error("This conversation has no goal to resume.");
    const refusal = goalRefusal({ objective, turnMode: input.turnMode, attachments: input.attachments?.length ?? 0, skill: Boolean(input.skillId) });
    if (refusal) throw new Error(refusal);
    // Claude takes a goal as a message that is nothing else, so what a new session must be told first can't go with it.
    if (route.harnessId === "claude" && route.runtime !== "mock" && (session.carryOver?.replayTranscript || session.carryOver?.brief)) {
      throw new Error("Claude hasn't read the earlier conversation yet. Send a message first, then set the goal.");
    }
    return { objective };
  }

  /** What the agent says about its goal, while a turn works on it or as the turn ends. */
  report(sessionId: string, goal: ReportedGoal, run?: Pick<Run, "id">): void {
    const session = this.host.repos.getSession(sessionId);
    if (!session) return;
    const now = nowIso();
    const before = this.shown(session);
    const starting = goal.status === "active" && (!before || before.status !== "active" || before.objective !== goal.objective);
    this.host.repos.setSessionGoal(sessionId, { ...goal, setAt: before?.objective === goal.objective ? before.setAt : now, updatedAt: now });
    if (run) {
      const checked = goal.status === "active" && !starting && goal.checks && goal.checks !== before?.checks;
      const message = starting ? "Goal set" : checked ? "Checked the goal: not met yet" : goal.status === "active" ? undefined : WORDS[goal.status];
      if (message) this.host.record(run.id, message, { goal, ...(goal.lastCheck && !starting ? { reason: goal.lastCheck } : {}) });
    }
    this.host.changed(sessionId);
  }

  /**
   * Before an ordinary message: an agent whose turn ended without a word about
   * its goal (Capsule quit, or the agent was force-stopped) may still hold it
   * and would go back to work on it. The goal stays here, paused.
   */
  async settle(sessionId: string): Promise<void> {
    const session = this.host.repos.getSession(sessionId);
    const goal = session?.goal;
    if (!session || !goal) return;
    if (goal.status === "complete" || goal.status === "ended") {
      // Its result has been seen, and the conversation has moved on.
      this.host.repos.setSessionGoal(sessionId, undefined);
      this.host.changed(sessionId);
      return;
    }
    if (!goal.forget && goal.status !== "active") return;
    await this.host.release(session, !goal.forget);
    this.host.repos.setSessionGoal(sessionId, goal.forget ? undefined : { ...goal, status: "paused", updatedAt: nowIso() });
    this.host.changed(sessionId);
  }

  /** Stop working toward it, and forget it. */
  async clear(sessionId: string): Promise<void> {
    const session = this.host.repos.getSession(sessionId);
    if (!session?.goal) return;
    const run = session.goal.status === "active" ? this.host.repos.findReplyRun(sessionId) : undefined;
    if (run) await this.host.stop(run.id);
    const current = this.host.repos.getSession(sessionId);
    if (!current?.goal) return;
    const released = await this.host.release(current);
    // An agent that isn't running can't be asked now, so it is asked before its next message.
    this.host.repos.setSessionGoal(sessionId, released || current.goal.status !== "active" ? undefined : { ...current.goal, forget: true });
    this.host.changed(sessionId);
  }

  private shown(session: Session): SessionGoal | undefined {
    return session.goal && !session.goal.forget ? session.goal : undefined;
  }
}
