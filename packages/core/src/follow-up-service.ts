import {
  applyFollowUpOp, queuedPrompt,
  detectUsageLimit,
  goalCommand,
  isTurnReview,
  readFollowUps,
  type FollowUpOp,
  type FollowUpPrompt,
  type FollowUps,
  type MessageAttachment,
  type QueuedPrompt,
  type Run,
} from "@capsule/shared";

/**
 * Sends a conversation's queued follow-ups and scheduled resumes.
 *
 * These used to live in the window: the renderer drained the queue of the
 * thread on screen only, so a follow-up queued in one thread waited until
 * someone opened it again, and a "resume at reset" never fired in a thread
 * nobody was looking at, or with the window closed. The engine knows when
 * every conversation's turn ends, so it sends them.
 */

export interface FollowUpHost {
  read(key: string): string | undefined;
  write(key: string, value: string): void;
  remove(key: string): void;
  keys(prefix: string): string[];
  sessionExists(sessionId: string): boolean;
  /** A turn is running or being admitted in this conversation. */
  isBusy(sessionId: string): boolean;
  /** `recorded` is called inside the write that puts the turn on record. */
  send(sessionId: string, prompt: FollowUpPrompt, recorded: () => void): Promise<void>;
  /** Why a turn cannot start now. Sending anyway records a turn that fails. */
  blocker(sessionId: string): string | undefined;
  emit(sessionId: string, state: FollowUps): void;
  autoResume(): boolean;
  /** The conversation's turns, newest first. */
  recentRuns(sessionId: string): Run[];
  /** The run's prompt was one Capsule or a hook wrote, so it still is when it goes again. */
  wasAutomatic(runId: string): boolean;
  /** The stopped turn's own files, from its prompt message. */
  attachmentsFor(runId: string): MessageAttachment[];
  log(message: string): void;
}

const PREFIX = "followups:";
export const INTERRUPTED_HOLD = "Paused because Capsule quit during a turn.";
/*
 * The prompt being sent, between leaving the queue and its turn being on
 * record. Quitting in between used to lose it. The record is removed in the
 * same write that adds the turn, so it is never sent twice either.
 */
const SENDING = "followups-sending:";
/** Tries at a prompt that is refused before any turn is recorded, before it waits for the person. */
export const SEND_ATTEMPT_LIMIT = 5;

function heldReason(run: Run): string {
  if (run.status === "cancelled") return "Paused after the turn was stopped.";
  if (run.status === "blocked") return "Paused after the turn was blocked.";
  return detectUsageLimit(run.error).limited ? "Paused after the turn hit a usage limit." : "Paused after the turn failed.";
}
/** Automatic resumes allowed in a row before a conversation waits for the person. */
export const AUTO_RESUME_LIMIT = 3;
export const AUTO_RESUME_MIN_WAIT_MS = 60_000;

export class FollowUpService {
  private readonly timers = new Map<string, NodeJS.Timeout>();
  private readonly sending = new Set<string>();
  private readonly handledLimits = new Set<string>();
  /** A finished turn is announced again when its snapshot lands; only the first counts. */
  private readonly ended = new Set<string>();
  private readonly attempts = new Map<string, number>();
  /** Prompts taken off the queue whose failed send could not be written down yet. */
  private readonly unrecorded = new Map<string, { item: QueuedPrompt; error: unknown; recorded: boolean }>();
  /** Conversations whose last prompt went, but whose note that it was being sent is still stored. */
  private readonly sent = new Set<string>();
  private ticker?: NodeJS.Timeout;
  private stopped = false;

  constructor(
    private readonly host: FollowUpHost,
    private readonly options: { settleMs?: number; retryMs?: number; tickMs?: number; now?: () => number } = {},
  ) {}

  private get now(): number { return this.options.now?.() ?? Date.now(); }

  get(sessionId: string): FollowUps {
    return readFollowUps(this.host.read(PREFIX + sessionId));
  }

  apply(sessionId: string, op: FollowUpOp): FollowUps {
    if (!this.host.sessionExists(sessionId)) throw new Error("That conversation no longer exists.");
    const next = applyFollowUpOp(this.get(sessionId), op, new Date(this.now));
    this.save(sessionId, next);
    if (op.type === "add" || op.type === "remove") this.schedule(sessionId, this.options.settleMs ?? 1_500);
    if (op.type === "release") this.schedule(sessionId, 0);
    return next;
  }

  /**
   * The person is sending a message here themselves, which is what a held
   * queue waits for: it goes once that turn ends well. Returns the hold it
   * lifted, so a send that fails before it starts can put it back.
   */
  releaseForPerson(sessionId: string): string | undefined {
    const state = this.get(sessionId);
    if (!state.held || state.orphaned) return undefined;
    this.save(sessionId, { ...state, held: undefined });
    return state.held;
  }

  /** The person took these turns out of the conversation. */
  turnsRemoved(sessionId: string, runIds: readonly string[]): void {
    const state = this.get(sessionId);
    const resume = state.resume && runIds.includes(state.resume.runId) ? undefined : state.resume;
    if (state.queue.length === 0 && resume === state.resume) return;
    this.save(sessionId, { ...state, resume, ...(state.queue.length ? { held: "Paused because the turn before it was removed.", orphaned: true } : {}) });
  }

  hold(sessionId: string, reason: string): void {
    const state = this.get(sessionId);
    if (state.queue.length > 0 && !state.held) this.save(sessionId, { ...state, held: reason });
  }

  /** Holds everything here until the person lets it go themselves: their next message does not. */
  holdForPerson(sessionId: string, reason: string): void {
    this.save(sessionId, { ...this.get(sessionId), held: reason, orphaned: true });
  }

  /** Resume sending everything left from the last run of the app. */
  start(): void {
    this.stopped = false;
    for (const key of this.host.keys(SENDING)) this.restoreUnsent(key.slice(SENDING.length));
    for (const key of this.host.keys(PREFIX)) this.schedule(key.slice(PREFIX.length), this.options.settleMs ?? 1_500);
    this.ticker = setInterval(() => this.tick(), this.options.tickMs ?? 30_000);
    this.ticker.unref?.();
  }

  private restoreUnsent(sessionId: string): void {
    const [item] = readFollowUps(`{"queue":[${this.host.read(SENDING + sessionId) ?? ""}]}`).queue;
    const state = this.get(sessionId);
    if (item && !state.queue.some((queued) => queued.id === item.id)) this.save(sessionId, { ...state, queue: [item, ...state.queue] });
    this.host.remove(SENDING + sessionId);
  }

  /** Something here is still waiting to go. */
  pending(sessionId: string): boolean {
    const state = this.get(sessionId);
    return state.queue.length > 0 || state.resume !== undefined;
  }

  /** The turn was stopped, or Capsule quit, before the agent read these. They wait at the front, as the rest of the queue does after a stop. */
  returnUnread(sessionId: string, texts: readonly string[], held = "Paused after the turn was stopped."): void {
    const state = this.get(sessionId);
    this.save(sessionId, { ...state, queue: [...texts.map((content) => queuedPrompt({ content, attachments: [] }, new Date(this.now))), ...state.queue], held });
  }

  /** What stood in the way may be gone: look again now rather than at the next retry. */
  wake(sessionId: string): void {
    if (this.pending(sessionId)) this.schedule(sessionId, 0);
  }

  /** Capsule quit during this turn. What was queued behind it waits, as after any turn that did not finish. */
  interrupted(run: Run): void {
    this.ended.add(run.id);
    this.hold(run.sessionId, INTERRUPTED_HOLD);
  }

  /** The interrupted turn again, ahead of what was queued behind it. */
  continueTurn(sessionId: string, prompt: FollowUpPrompt, runId: string): void {
    const state = this.get(sessionId);
    this.save(sessionId, { ...state, queue: [{ ...queuedPrompt(prompt, new Date(this.now)), resumeOf: runId }, ...state.queue] });
  }

  stop(): void {
    this.stopped = true;
    if (this.ticker) clearInterval(this.ticker);
    for (const timer of this.timers.values()) clearTimeout(timer);
    this.timers.clear();
  }

  forget(sessionId: string): void {
    const timer = this.timers.get(sessionId);
    if (timer) clearTimeout(timer);
    this.timers.delete(sessionId);
    this.unrecorded.delete(sessionId);
    this.sent.delete(sessionId);
    this.host.remove(PREFIX + sessionId);
    this.host.remove(SENDING + sessionId);
  }

  /**
   * A turn in this conversation ended: the next follow-up may go, and a limit
   * stop may schedule itself. A turn that was stopped or did not finish holds
   * the queue instead, since the next prompt was written for a turn that went
   * through.
   */
  runEnded(run: Run): void {
    if (this.ended.has(run.id)) return;
    this.ended.add(run.id);
    // The person moved on from the turn a resume was scheduled for, so its prompt is not wanted again.
    const before = this.get(run.sessionId);
    // A turn without a prompt is the agent's own, not the person's.
    if (run.prompt && before.resume && before.resume.runId !== run.id) this.save(run.sessionId, { ...before, resume: undefined });
    if (run.status === "failed") this.considerAutoResume(run);
    const state = this.get(run.sessionId);
    if (run.status === "completed") {
      // A turn that went through answers whatever had stopped it, and finishes what a quit had cut off.
      const held = run.prompt && state.held === INTERRUPTED_HOLD && !state.orphaned ? undefined : state.held;
      const blocked = state.queue.length === 0 ? undefined : state.blocked;
      if (held !== state.held || blocked !== state.blocked) this.save(run.sessionId, { ...state, held, blocked });
    } else if (state.queue.length > 0) {
      this.save(run.sessionId, { ...state, held: heldReason(run) });
    }
    // What waits was written for this moment: only the others that act on a turn's end go first.
    this.schedule(run.sessionId, this.options.settleMs ?? 100);
  }

  private save(sessionId: string, state: FollowUps): void {
    if (state.queue.length === 0 && !state.resume && !state.blocked && !state.held && !state.model) this.host.remove(PREFIX + sessionId);
    else this.host.write(PREFIX + sessionId, JSON.stringify(state));
    this.host.emit(sessionId, state);
  }

  private schedule(sessionId: string, delayMs: number): void {
    if (this.stopped) return;
    const existing = this.timers.get(sessionId);
    if (existing) clearTimeout(existing);
    const timer = setTimeout(() => {
      this.timers.delete(sessionId);
      void this.drain(sessionId);
    }, delayMs);
    timer.unref?.();
    this.timers.set(sessionId, timer);
  }

  private tick(): void {
    for (const key of this.host.keys(PREFIX)) {
      const sessionId = key.slice(PREFIX.length);
      const state = this.get(sessionId);
      if (state.resume && state.resume.at <= this.now) {
        const { resume } = state;
        // Only while the stopped turn is still the last thing that happened here.
        const latest = this.host.recentRuns(sessionId).find((run) => run.prompt);
        if (latest && latest.id !== resume.runId) {
          this.save(sessionId, { ...state, resume: undefined });
          continue;
        }
        try {
          const added = applyFollowUpOp(applyFollowUpOp(state, { type: "cancel-resume" }), {
            type: "add",
            prompt: { content: resume.prompt, attachments: resume.attachments ?? [], ...(resume.skillId ? { skillId: resume.skillId } : {}) },
          }, new Date(this.now));
          // The stopped turn goes again before anything queued behind it, held queue or not.
          const resumed = { ...added.queue.at(-1)!, resumeOf: resume.runId };
          this.save(sessionId, { ...added, queue: [resumed, ...added.queue.slice(0, -1)] });
        } catch (error) {
          this.save(sessionId, { ...state, resume: undefined, blocked: error instanceof Error ? error.message : String(error) });
        }
      }
      if (this.get(sessionId).queue.length > 0) void this.drain(sessionId);
    }
  }

  /** Whether a message has left the queue and its turn is still starting, which a project's hooks can make slow. */
  starting(sessionId: string): boolean {
    return this.sending.has(sessionId);
  }

  /** Exposed for tests; the timers call it. */
  async drain(sessionId: string): Promise<void> {
    if (this.stopped || this.sending.has(sessionId)) return;
    if (!this.host.sessionExists(sessionId)) {
      this.forget(sessionId);
      return;
    }
    if (this.sent.has(sessionId) && !this.clearSending(sessionId)) return;
    const held = this.unrecorded.get(sessionId);
    if (held) {
      this.unrecorded.delete(sessionId);
      this.putBack(sessionId, held.item, held.error, held.recorded, true);
      return;
    }
    // The run that ends will settle this conversation again.
    if (this.host.isBusy(sessionId)) return;
    const state = this.get(sessionId);
    const [next, ...rest] = state.queue;
    if (!next || (state.held && !next.resumeOf)) return;
    // Ask first: a send that cannot start still records the prompt and a failed turn.
    const blocked = this.host.blocker(sessionId);
    if (blocked) {
      if (state.blocked !== blocked) this.save(sessionId, { ...state, blocked });
      this.schedule(sessionId, this.options.retryMs ?? 30_000);
      return;
    }
    this.sending.add(sessionId);
    let recorded = false;
    let taken = false;
    try {
      this.host.write(SENDING + sessionId, JSON.stringify(next));
      this.save(sessionId, { ...state, queue: rest, blocked: undefined });
      taken = true;
      await this.host.send(sessionId, { content: next.content, attachments: next.attachments, ...(next.skillId ? { skillId: next.skillId } : {}), ...(next.outside ? { outside: true as const } : {}), ...(next.automatic || (next.resumeOf && this.host.wasAutomatic(next.resumeOf)) ? { automatic: true as const } : {}) }, () => {
        recorded = true;
        this.clearSending(sessionId);
      });
      this.attempts.delete(next.id);
      this.clearSending(sessionId);
    } catch (error) {
      // Capsule quit under the send: what is saved already says whether it went.
      if (this.stopped) return;
      this.putBack(sessionId, next, error, recorded, taken);
    } finally {
      this.sending.delete(sessionId);
    }
  }

  /** The prompt went. A disk that refuses to forget it was being sent must not send it again. */
  private clearSending(sessionId: string): boolean {
    try {
      this.host.remove(SENDING + sessionId);
      this.sent.delete(sessionId);
      return true;
    } catch (error) {
      this.sent.add(sessionId);
      this.host.log(`Could not clear a sent follow-up: ${String(error)}`);
      this.schedule(sessionId, this.options.retryMs ?? 30_000);
      return false;
    }
  }

  /** A disk with no room can refuse the note that it was not sent, too. What is stored still holds the prompt. */
  private putBack(sessionId: string, item: QueuedPrompt, error: unknown, recorded: boolean, taken: boolean): void {
    try {
      if (taken) { this.notSent(sessionId, item, error, recorded); return; }
      // Nothing was sent and the queue is as it was.
      this.host.remove(SENDING + sessionId);
    } catch (failure) {
      this.host.log(`A queued follow-up could not be put back: ${String(failure)}`);
      if (taken) this.unrecorded.set(sessionId, { item, error, recorded });
    }
    this.host.log(`A queued follow-up could not be sent yet: ${String(error)}`);
    this.schedule(sessionId, this.options.retryMs ?? 30_000);
  }

  private notSent(sessionId: string, item: QueuedPrompt, error: unknown, recorded: boolean): void {
    this.host.remove(SENDING + sessionId);
    if (!this.host.sessionExists(sessionId)) return;
    const current = this.get(sessionId);
    const reason = error instanceof Error ? error.message : String(error);
    const others = current.queue.filter((queued) => queued.id !== item.id);
    /*
     * A hook refused this text. Sending it again gets the same answer and
     * runs the hook every retry, so it leaves the queue, and the reason
     * stays until the next turn goes through.
     */
    if (error instanceof Error && error.name === "PromptBlockedError") {
      this.attempts.delete(item.id);
      this.save(sessionId, { ...current, queue: others, blocked: `${reason} The queued message was removed.` });
      return;
    }
    this.host.log(`A queued follow-up could not be sent yet: ${reason}`);
    // The failed turn scheduled its own resume with this same prompt.
    if (recorded && current.resume?.prompt === item.content) {
      this.save(sessionId, { ...current, queue: others });
      return;
    }
    /*
     * Back to the front, never dropped. Refused before a turn was recorded,
     * it is tried again a few times. Once a try leaves a failed turn in the
     * conversation, or the tries run out, it waits for the person: repeating
     * it would add the same message and the same failure every retry.
     */
    const attempts = (this.attempts.get(item.id) ?? 0) + 1;
    if (recorded || attempts >= SEND_ATTEMPT_LIMIT) {
      this.attempts.delete(item.id);
      const { resumeOf: _spent, ...kept } = item;
      this.save(sessionId, { ...current, queue: [kept, ...others], blocked: undefined, held: `Paused because the next message could not be sent: ${reason}` });
      return;
    }
    this.attempts.set(item.id, attempts);
    this.save(sessionId, { ...current, queue: [item, ...others], blocked: reason });
    this.schedule(sessionId, this.options.retryMs ?? 30_000);
  }

  /* A turn's review is left out: that turn already says it could not be read, and a later answer would reach nobody. */
  private considerAutoResume(run: Run): void {
    if (!this.host.autoResume() || !run.prompt || goalCommand(run.prompt) || isTurnReview(run.prompt) || this.handledLimits.has(run.id)) return;
    const limit = detectUsageLimit(run.error);
    if (!limit.limited || !limit.resetsAt) return;
    this.handledLimits.add(run.id);
    const state = this.get(run.sessionId);
    if (state.resume) return;
    /*
     * A limit that keeps answering "retry in 5 seconds" would resend forever.
     * Stop after a few limit stops in a row, and never resume sooner than a
     * minute out.
     */
    let streak = 0;
    for (const item of this.host.recentRuns(run.sessionId)) {
      if (item.status !== "failed" || !detectUsageLimit(item.error).limited) break;
      streak += 1;
    }
    if (streak > AUTO_RESUME_LIMIT) {
      this.save(run.sessionId, { ...state, blocked: "Auto-resume stopped after several usage-limit stops in a row. Retry when the limit has lifted." });
      return;
    }
    this.save(run.sessionId, applyFollowUpOp(state, {
      type: "schedule",
      resume: { runId: run.id, prompt: run.prompt, attachments: this.host.attachmentsFor(run.id), ...(run.skillId ? { skillId: run.skillId } : {}), at: Math.max(limit.resetsAt.getTime(), this.now + AUTO_RESUME_MIN_WAIT_MS) },
    }));
  }
}
