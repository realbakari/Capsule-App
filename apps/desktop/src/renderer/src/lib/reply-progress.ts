import { useSyncExternalStore } from "react";
import type { ChatMessage, ReplyProgress } from "@capsule/shared";

/** A message still being written, and the saved message that has since taken its place. */
export interface LiveReply extends ReplyProgress { finishedBy?: string }

/** Conversations whose unfinished text is kept. Only running ones have any. */
const LIMIT = 32;

/**
 * What agents are writing right now, by conversation. It is kept out of the
 * workspace, because it changes many times a second and only one row shows it.
 */
export class ReplyProgressStore {
  private readonly replies = new Map<string, LiveReply>();
  private readonly heard = new Map<string, number>();
  private readonly listeners = new Set<() => void>();

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  get(sessionId: string | undefined): LiveReply | undefined { return sessionId ? this.replies.get(sessionId) : undefined; }

  /** When text last arrived in this conversation. */
  heardAt(sessionId: string): number | undefined { return this.heard.get(sessionId); }

  receive({ sessionId, runId, text }: ReplyProgress): void {
    this.replies.delete(sessionId);
    this.replies.set(sessionId, { sessionId, runId, text });
    while (this.replies.size > LIMIT) this.replies.delete(this.replies.keys().next().value!);
    this.heard.delete(sessionId);
    this.heard.set(sessionId, Date.now());
    while (this.heard.size > LIMIT) this.heard.delete(this.heard.keys().next().value!);
    this.changed();
  }

  /**
   * The finished message has arrived. The text stays until that message is on
   * screen, or the reply would vanish for a frame and come back.
   */
  finished(message: Pick<ChatMessage, "id" | "sessionId" | "role">): void {
    const reply = this.replies.get(message.sessionId);
    if (!reply || reply.finishedBy || message.role !== "assistant") return;
    this.replies.set(message.sessionId, { ...reply, finishedBy: message.id });
    this.changed();
  }

  /** The turn is over, so nothing of it is still being written. */
  ended(runId: string): void {
    for (const [sessionId, reply] of this.replies) if (reply.runId === runId) { this.replies.delete(sessionId); this.changed(); }
  }

  private changed(): void { for (const listener of this.listeners) listener(); }
}

export const replyProgress = new ReplyProgressStore();

/** The text a turn's agent is writing, unless the finished message is already in `shown`. */
export function useLiveReply(sessionId: string | undefined, runId: string | undefined, shown: Pick<ReadonlyMap<string, unknown>, "has">): LiveReply | undefined {
  const reply = useSyncExternalStore(replyProgress.subscribe, () => replyProgress.get(sessionId));
  return reply && reply.runId === runId && !(reply.finishedBy && shown.has(reply.finishedBy)) ? reply : undefined;
}

/** Whether this turn's agent is writing a message now. */
export function useWriting(sessionId: string, runId: string): boolean {
  return useSyncExternalStore(replyProgress.subscribe, () => { const reply = replyProgress.get(sessionId); return reply?.runId === runId && !reply.finishedBy; });
}
