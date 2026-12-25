import type { SDKUserMessage } from "@anthropic-ai/claude-agent-sdk";

/** Which messages may go in, and when, is the session's to decide; closing also wakes an idle SDK. */
export class ClaudeInput implements AsyncIterableIterator<SDKUserMessage> {
  private pending?: (item: IteratorResult<SDKUserMessage>) => void;
  private queued: SDKUserMessage[] = [];
  private closed = false;
  [Symbol.asyncIterator]() { return this; }
  next(): Promise<IteratorResult<SDKUserMessage>> {
    const value = this.queued.shift();
    if (value) return Promise.resolve({ value, done: false });
    if (this.closed) return Promise.resolve({ value: undefined, done: true });
    return new Promise((resolve) => { this.pending = resolve; });
  }
  push(value: SDKUserMessage): void {
    if (this.closed || this.queued.length >= 64) throw new Error("The agent cannot accept another prompt.");
    const pending = this.pending; this.pending = undefined;
    if (pending) pending({ value, done: false }); else this.queued.push(value);
  }
  close(): void {
    this.closed = true; this.queued = [];
    this.pending?.({ value: undefined, done: true }); this.pending = undefined;
  }
}
