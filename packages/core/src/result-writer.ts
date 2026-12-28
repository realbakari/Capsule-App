import { cleanReply, TextBudget } from "@capsule/shared";

const SAVE_STEP_BYTES = 64 * 1024;
const SAVE_INTERVAL_MS = 1000;

/** Save on meaningful growth, not on each token; completion always flushes. */
export class ResultWriter {
  private readonly savedBytes = new Map<string, number>();
  private readonly pending = new Set<string>();
  private readonly authoritativeReplies = new Set<string>();
  /** Saves that failed wait for the timer: a full disk must not be tried again on every token. */
  private readonly failed = new Set<string>();
  private readonly prefix: string;
  private timer?: ReturnType<typeof setTimeout>;
  constructor(private readonly buffers: TextBudget, private readonly save: (id: string, result: string) => void,
    private readonly options: { prefix?: string; onError?: (error: unknown) => void } = {}) {
    this.prefix = options.prefix ?? "run:";
  }

  append(id: string, text: string): void {
    // The Gateway can deliver both token events and completed ACP messages.
    // Once a message arrives, that channel owns the result for this turn.
    if (this.authoritativeReplies.has(id)) return;
    const key = `${this.prefix}${id}`;
    this.buffers.append(key, text);
    this.pending.add(id);
    const bytes = this.buffers.sizeOf(key);
    if (bytes - (this.savedBytes.get(id) ?? 0) >= SAVE_STEP_BYTES && !this.failed.has(id)) this.trySave(id, bytes);
    this.scheduleSave();
  }

  recordReply(id: string, content: string, previous = ""): string {
    const result = !previous || content.startsWith(previous) ? content
      : previous.endsWith(content) ? previous : `${previous}\n\n${content}`;
    this.buffers.append(`${this.prefix}${id}`, result, true);
    this.authoritativeReplies.add(id);
    this.pending.add(id);
    this.save(id, result);
    this.savedBytes.set(id, this.buffers.sizeOf(`${this.prefix}${id}`));
    return result;
  }

  private trySave(id: string, bytes: number): void {
    try {
      this.save(id, this.buffers.text(`${this.prefix}${id}`));
      this.savedBytes.set(id, bytes);
      this.failed.delete(id);
    } catch (error) {
      if (!this.failed.has(id)) this.options.onError?.(error);
      this.failed.add(id);
    }
  }

  private scheduleSave(): void {
    if (this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = undefined;
      for (const id of this.pending) {
        const bytes = this.buffers.sizeOf(`${this.prefix}${id}`);
        if (bytes === this.savedBytes.get(id)) continue;
        this.trySave(id, bytes);
      }
      if (this.failed.size) this.scheduleSave();
    }, SAVE_INTERVAL_MS);
    this.timer.unref();
  }

  finishAll(): void {
    for (const id of this.pending) this.finish(id);
  }

  finish(id: string): string | undefined {
    const key = `${this.prefix}${id}`;
    const present = this.buffers.sizeOf(key) > 0;
    const result = cleanReply(this.buffers.text(key));
    // Saved first: a write that fails leaves the text here for the next try.
    if (present) this.save(id, result);
    this.discard(id);
    return present ? result : undefined;
  }

  discard(id: string): void {
    this.buffers.delete(`${this.prefix}${id}`);
    this.savedBytes.delete(id);
    this.release(id);
  }

  private release(id: string): void {
    this.pending.delete(id);
    this.failed.delete(id);
    this.authoritativeReplies.delete(id);
    if (!this.pending.size && this.timer) {
      clearTimeout(this.timer);
      this.timer = undefined;
    }
  }
}
