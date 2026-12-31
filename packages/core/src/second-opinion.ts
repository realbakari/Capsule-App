import type { CapsuleRepositories } from "@capsule/database";
import { createSessionRecord } from "@capsule/sessions";
import {
  detectUsageLimit, isSideChat, readVerdict, SECOND_OPINION_OPEN, secondOpinionAgain, secondOpinionPrompt, secondOpinionReturn, readWake,
  type ChatMessage, type HarnessId, type Project, type Run, type SecondOpinionInput, type Session, type TurnReview,
} from "@capsule/shared";
import type { FinishedTurnHost } from "./after-turn-check.js";
import type { FollowUpLoopGuard } from "./hooks.js";

export interface SecondOpinionHost extends FinishedTurnHost {
  repos: CapsuleRepositories;
  assertWorkAllowed(): void;
  requireProject(id: string): Project;
  refusal(harnessId: HarnessId): string | undefined;
  agentName(harnessId: string | undefined): string;
  isBusy(sessionId: string): boolean;
  /** Its turn has ended, but agents it started have not. */
  atWork(sessionId: string): boolean;
  /** The branch this conversation's own branch was cut from. */
  baseOf(session: Session): string | undefined;
  send(sessionId: string, content: string): Promise<unknown>;
  /** The turn's record changed, so whoever shows it reads it again. */
  announce(runId: string): void;
  deleteSession(id: string): Promise<void>;
  emit(): void;
}

/**
 * Another agent's review of a conversation's changes, in a conversation that
 * starts in Plan. The person asks for one, or a project names an agent that
 * reads every turn: its findings go back, the author answers them, and it
 * reads again, until it has nothing left or three tries are used.
 */
export class SecondOpinion {
  private readonly seen = new Set<string>();
  /** Reviews under way for a turn, by the reviewer's conversation. */
  private readonly reading = new Map<string, { turn: Run; prompt: string; by: HarnessId }>();
  /** A finished turn whose conversation's review was still under way, read when that one ends. */
  private readonly next = new Map<string, Run>();
  /** Conversations with changes that could not be read yet. The next turn that ends there is read, whatever it changed. */
  private readonly unread = new Set<string>();

  constructor(private readonly host: SecondOpinionHost, private readonly guard: FollowUpLoopGuard) {}

  async start(input: SecondOpinionInput): Promise<Session> {
    this.host.assertWorkAllowed();
    const source = this.require(input.sessionId);
    if (this.host.isBusy(source.id)) throw new Error("Wait for this turn to finish, so the review reads finished work.");
    const refusal = this.host.refusal(input.harnessId);
    if (refusal) throw new Error(refusal);
    return this.ask(source, input);
  }

  /** A turn's work stands as far as its check can tell. The project's checking agent reads it, if there is one. Says whether that took care of the folder. */
  async turnStands(run: Run): Promise<boolean> {
    const source = this.host.repos.getSession(run.sessionId);
    const by = source && this.host.repos.getProject(source.projectId)?.checkedBy;
    // Compared work stays as each agent left it, and a side chat or a temporary conversation saves no turns to read.
    if (!by || run.status !== "completed" || source.temporary || source.groupId || isSideChat(source) || this.seen.has(run.id)) return false;
    if ([...this.reading.values()].some(({ turn }) => turn.sessionId === source.id)) { this.next.set(source.id, run); return true; }
    this.seen.add(run.id);
    if (this.seen.size > 1_000) this.seen.delete(this.seen.values().next().value!);
    try {
      await this.host.snapshot(run);
      if (!await this.host.changedFiles(run) && !this.unread.has(source.id)) return false;
      if (this.host.busy(run) || this.host.atWork(source.id)) {
        this.unread.add(source.id);
        // Its own work goes on, and that turn's end comes here too.
        if (!this.host.isBusy(source.id) && !this.host.atWork(source.id)) this.settle(run, { by, state: "unfinished", note: "Another agent was working in this folder. The next turn here will be read." });
        return true;
      }
      this.unread.delete(source.id);
      const refusal = this.host.refusal(by);
      if (refusal) { this.settle(run, { by, state: "unfinished", note: refusal }); return true; }
      await this.ask(source, { harnessId: by }, run);
    } catch (error) {
      this.settle(run, { by, state: "unfinished", note: error instanceof Error ? error.message : String(error) });
    }
    return true;
  }

  /** Whether the turn that ended was a reviewer's. One that was reading for a turn is acted on. */
  reviewerEnded(run: Run): boolean {
    if (this.host.repos.getSession(run.sessionId)?.origin?.kind !== "review") return false;
    const asked = this.reading.get(run.sessionId);
    // The person may have written here meanwhile; only the answer to what was asked counts.
    if (asked?.prompt !== run.prompt) return true;
    this.reading.delete(run.sessionId);
    const { turn, by } = asked;
    const next = this.next.get(turn.sessionId);
    this.next.delete(turn.sessionId);
    if (next) void this.turnStands(next);
    const result = (state: TurnReview["state"], note?: string) => this.settle(turn, { by, state, sessionId: run.sessionId, ...(note ? { note } : {}) });
    if (run.status !== "completed") {
      result("unfinished", detectUsageLimit(run.error).limited ? "It is at its usage limit." : run.status === "cancelled" ? "It was stopped." : run.error);
      return true;
    }
    if (this.host.busy(turn) || this.host.repos.listRunOutlines(turn.sessionId)[0]?.id !== turn.id) {
      result("unfinished", "The work went on while it was reading.");
      return true;
    }
    const { verdict, findings } = readVerdict(this.lastReply(run.sessionId, run.id) ?? "");
    if (verdict === "clear") { this.guard.forget(turn.sessionId, "review"); result("clear"); return true; }
    if (!verdict || !findings) { result("unfinished", "Its answer does not say whether anything needs fixing."); return true; }
    const content = secondOpinionReturn(this.host.agentName(by), findings);
    if (!this.guard.admit(turn.sessionId, "review", content)) { result("open"); return true; }
    try {
      this.host.followUp(turn.sessionId, content);
      result("returned");
    } catch (error) {
      result("unfinished", error instanceof Error ? error.message : String(error));
    }
    return true;
  }

  private settle(run: Run, review: TurnReview): void {
    try {
      this.host.repos.setRunReview(run.id, review);
      this.host.announce(run.id);
    } catch (error) {
      this.host.log(`The review of turn ${run.id} could not be saved: ${String(error)}`);
    }
  }

  /** Ask for a review. For a turn, the agent that read this conversation before goes on in the same one. */
  private async ask(source: Session, input: Pick<SecondOpinionInput, "harnessId" | "model">, turn?: Run): Promise<Session> {
    const request = askedFor(this.host.repos.listMessages(source.id));
    const earlier = turn && this.host.repos.listSessions(source.projectId).find((item) => item.origin?.kind === "review" && item.origin.sessionId === source.id
      && item.harnessId === input.harnessId && item.state !== "archived" && item.workingDirectory === source.workingDirectory && !this.host.isBusy(item.id));
    const review = earlier ?? this.conversationFor(source, input);
    const prompt = earlier ? secondOpinionAgain({ request, reply: this.lastReply(source.id) }) : secondOpinionPrompt({ request, base: this.host.baseOf(source), verdict: Boolean(turn) });
    if (turn) {
      this.reading.set(review.id, { turn, prompt, by: input.harnessId });
      this.settle(turn, { by: input.harnessId, state: "reading", sessionId: review.id });
    }
    try {
      await this.host.send(review.id, prompt);
    } catch (error) {
      this.reading.delete(review.id);
      if (!earlier) await this.host.deleteSession(review.id).catch(() => undefined);
      throw error;
    }
    return this.host.repos.getSession(review.id) ?? review;
  }

  private conversationFor(source: Session, input: Pick<SecondOpinionInput, "harnessId" | "model">): Session {
    const project = this.host.requireProject(source.projectId);
    const review = createSessionRecord(project, {
      projectId: project.id,
      title: this.host.repos.listMessages(source.id).length ? `Review: ${source.title}` : "Review: uncommitted changes",
      mode: source.mode,
      workingDirectory: source.workingDirectory,
      workspaceMode: source.workspaceMode,
    }, input.harnessId);
    review.harnessId = input.harnessId;
    // It quotes what was asked, so it is saved only when that conversation is.
    if (source.temporary) review.temporary = true;
    review.worktreeBranch = source.worktreeBranch;
    // Looking at the work needs no answer from the person, unless they chose to be asked about everything here.
    review.permissionProfile = source.permissionProfile === "strict" ? "strict" : "default";
    review.turnMode = "plan";
    if (input.model) review.modelOverride = input.model;
    review.origin = { kind: "review", sessionId: source.id };
    this.host.repos.insertSession(review);
    this.host.emit();
    return review;
  }

  /** The last thing the agent said, in one turn when that is given. */
  private lastReply(sessionId: string, runId?: string): string | undefined {
    return this.host.repos.listMessages(sessionId).filter((message) => message.role === "assistant" && message.content.trim() && (!runId || message.runId === runId)).at(-1)?.content;
  }

  /** Give the reviewer's last answer to the conversation it reviewed. */
  giveBack(reviewId: string): Session {
    this.host.assertWorkAllowed();
    const review = this.require(reviewId);
    if (review.origin?.kind !== "review") throw new Error("This conversation is not a review.");
    if (this.host.isBusy(review.id)) throw new Error("Wait for the review to finish.");
    const source = this.host.repos.getSession(review.origin.sessionId);
    if (!source) throw new Error("The conversation it reviewed no longer exists.");
    if (source.state === "archived") throw new Error("Restore the conversation it reviewed first.");
    const { findings } = readVerdict(this.lastReply(review.id) ?? "");
    if (!findings) throw new Error("There are no findings to send yet.");
    this.host.followUp(source.id, secondOpinionReturn(this.host.agentName(review.harnessId), findings));
    return source;
  }

  private require(id: string): Session {
    const session = this.host.repos.getSession(id);
    if (!session) throw new Error("That conversation no longer exists.");
    return session;
  }
}

/** What the person asked for: how it began, and the last thing they said. Not what teammates, a failed check or an earlier review wrote. */
function askedFor(messages: readonly ChatMessage[]): string | undefined {
  const asked = messages.filter((message) => message.role === "user" && message.kind !== "automatic" && message.content.trim() && !readWake(message.content) && !message.content.includes(SECOND_OPINION_OPEN)).map((message) => message.content.trim());
  return [...new Set([asked[0], asked.at(-1)])].filter(Boolean).join("\n\n") || undefined;
}
