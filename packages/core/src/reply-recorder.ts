import type { CapsuleRepositories } from "@capsule/database";
import { cleanReply, createId, nowIso, OUTPUT_LIMIT_ERROR, type ChatMessage, type Run, type TextBudget } from "@capsule/shared";
import { ResultWriter } from "./result-writer.js";
import { isStorageError } from "./storage-errors.js";

/** One row per thread, keyed like the other per-thread settings so a temporary thread's stays in memory. */
const PARTIAL = "partial-reply:";
const RETRY_MS = 1_000;
const RETRY_LIMIT_MS = 30_000;

interface Reply { sessionId: string; runId?: string; content: string; timestamp: number;
  /** Each arrival is a message of its own, even one that repeats an earlier one. */
  repeats?: boolean }

export interface ReplyRecorderHost {
  repos: CapsuleRepositories;
  buffers: TextBudget;
  /** Holds each turn's running result. */
  results: ResultWriter;
  /** The thread and open turn a direct agent's text belongs to right now. */
  target(sessionKey: string): { sessionId: string; runId: string } | undefined;
  onSaved(message: ChatMessage, run?: Run): void;
  onOutputLimit(run: Run): void;
  log(message: string): void;
}

/**
 * Writes agent replies down. A finished message is held until SQLite has it,
 * so a full disk costs a delay and not the reply. An unfinished one from a
 * direct agent exists nowhere else, so what has arrived is saved as it grows
 * and becomes the interrupted turn's reply if Capsule stops without warning.
 */
export class ReplyRecorder {
  private readonly unsaved: Reply[] = [];
  private readonly partials: ResultWriter;
  private timer?: ReturnType<typeof setTimeout>;
  private retryMs = RETRY_MS;

  constructor(private readonly host: ReplyRecorderHost) {
    this.partials = new ResultWriter(host.buffers, (sessionKey, text) => {
      const target = host.target(sessionKey);
      if (target) host.repos.setSetting(PARTIAL + target.sessionId, JSON.stringify({ runId: target.runId, text, at: Date.now() }));
    }, { prefix: "acp:", onError: (error) => host.log(`Could not save a reply in progress: ${String(error)}`) });
  }

  /** More of a direct agent's message. Throws only when the reply is over its size limit. */
  append(sessionKey: string, text: string): void {
    this.partials.append(sessionKey, text);
  }

  /** Take what has arrived for this agent out of memory. */
  take(sessionKey: string): string {
    const text = this.host.buffers.text(`acp:${sessionKey}`);
    this.partials.discard(sessionKey);
    return cleanReply(text);
  }

  record(reply: Reply): void {
    this.unsaved.push(reply);
    this.flush();
  }

  /** Save everything still held, in order. Returns why it could not, if it could not. */
  flush(): unknown {
    while (this.unsaved.length) {
      const reply = this.unsaved[0]!;
      try {
        this.save(reply);
      } catch (error) {
        if (isStorageError(error)) {
          if (!this.timer) this.host.log(`Could not save a reply; it is kept and tried again: ${String(error)}`);
          this.retryLater();
          return error;
        }
        this.unsaved.shift();
        const run = reply.runId ? this.host.repos.getRun(reply.runId) : undefined;
        if (error instanceof Error && error.message === OUTPUT_LIMIT_ERROR) {
          if (run && !run.completedAt) this.host.onOutputLimit(run);
          else this.host.log("Ignored an oversized historical reply; no active turn was cancelled.");
        } else this.host.log(`Could not record a reply: ${String(error)}`);
        continue;
      }
      this.unsaved.shift();
    }
    this.stop();
    this.retryMs = RETRY_MS;
    return undefined;
  }

  /** The turn ended or its thread went: nothing unfinished is left to recover. */
  forget(sessionId: string): void {
    if (this.host.repos.getSetting(PARTIAL + sessionId) !== undefined) this.host.repos.deleteSetting(PARTIAL + sessionId);
  }

  /** Give a turn the last quit cut off the reply it had reached. Returns its result, if that changed. */
  recover(run: Run): string | undefined {
    let partial: { runId?: unknown; text?: unknown; at?: unknown };
    try { partial = JSON.parse(this.host.repos.getSetting(PARTIAL + run.sessionId) ?? "{}") as typeof partial; }
    catch { return undefined; }
    if (partial.runId !== run.id || typeof partial.text !== "string" || !partial.text.trim()) return undefined;
    const content = cleanReply(partial.text).trim();
    if (!content) return undefined;
    this.record({ sessionId: run.sessionId, runId: run.id, content, timestamp: typeof partial.at === "number" ? partial.at : Date.now() });
    this.host.results.discard(run.id);
    return this.host.repos.getRun(run.id)?.result;
  }

  /** What is left after recovery belongs to turns that had already ended. */
  dropPartials(): void {
    for (const key of this.host.repos.listSettingKeys(PARTIAL)) this.host.repos.deleteSetting(key);
  }

  stop(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = undefined;
  }

  private retryLater(): void {
    if (this.timer) return;
    this.timer = setTimeout(() => { this.timer = undefined; this.flush(); }, this.retryMs);
    this.timer.unref?.();
    this.retryMs = Math.min(this.retryMs * 2, RETRY_LIMIT_MS);
  }

  private save({ sessionId, runId, content, timestamp, repeats }: Reply): void {
    const { repos, results } = this.host;
    const run = runId ? repos.getRun(runId) : undefined;
    // The thread was deleted while its reply waited.
    if (runId ? !run : !repos.getSession(sessionId)) return;
    /*
     * The Gateway's replies reach here twice, streamed and then as a snapshot,
     * and a recovered one may already be saved. Only the first becomes a message.
     */
    if (!repeats && repos.hasRecordedReply(sessionId, content, runId)) { this.forget(sessionId); return; }
    /*
     * The reply belongs to the turn that asked for it: without the link the run
     * finished with no result, and the contract's check that it produced output
     * failed every completed turn.
     */
    const message: ChatMessage = {
      id: createId("msg"), sessionId, role: "assistant", content,
      ...(run ? { runId: run.id } : {}), createdAt: new Date(timestamp).toISOString(),
    };
    repos.transaction(() => {
      if (run) {
        run.result = results.recordReply(run.id, content, run.result);
        if (run.completedAt) results.discard(run.id);
        run.updatedAt = nowIso();
        repos.updateRun(run);
      }
      repos.insertMessage(message);
      this.forget(sessionId);
    });
    this.host.onSaved(message, run);
  }
}
