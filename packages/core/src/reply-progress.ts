import type { ReplyProgress } from "@capsule/shared";

const INTERVAL_MS = 80;
/** Each report carries the whole text, so a long reply is reported less often. */
const CHARS_PER_EXTRA_MS = 100;
/** A saved message is cut at the same length on screen. */
const TEXT_LIMIT = 65_536;

export interface ReplyProgressHost {
  /** What has arrived of the message this agent is writing. */
  text(sessionKey: string): string;
  target(sessionKey: string): { sessionId: string; runId: string } | undefined;
  emit(progress: ReplyProgress): void;
}

/**
 * Tells the window what a direct agent has written before its message is
 * finished. Nothing here is saved, and a message that ends within one interval
 * is only ever shown whole.
 */
export class ReplyProgressFeed {
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>();

  constructor(private readonly host: ReplyProgressHost) {}

  /** More text arrived. */
  touch(sessionKey: string): void {
    if (this.timers.has(sessionKey)) return;
    const length = Math.min(this.host.text(sessionKey).length, TEXT_LIMIT);
    const timer = setTimeout(() => { this.timers.delete(sessionKey); this.report(sessionKey); }, INTERVAL_MS + length / CHARS_PER_EXTRA_MS);
    timer.unref?.();
    this.timers.set(sessionKey, timer);
  }

  stop(): void {
    for (const timer of this.timers.values()) clearTimeout(timer);
    this.timers.clear();
  }

  private report(sessionKey: string): void {
    // Finished since: the message itself has been sent.
    const text = this.host.text(sessionKey).slice(0, TEXT_LIMIT).trimStart();
    const target = text && this.host.target(sessionKey);
    if (target) this.host.emit({ ...target, text });
  }
}
