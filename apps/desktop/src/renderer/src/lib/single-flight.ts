/**
 * One run at a time per key. A second press while the first is on its way
 * joins it instead of doing the work twice, so a double click on New
 * conversation starts one conversation.
 */
export class SingleFlight {
  private readonly running = new Map<string, Promise<unknown>>();

  run<T>(key: string, work: () => Promise<T>): Promise<T> {
    const current = this.running.get(key);
    if (current) return current as Promise<T>;
    const next = (async () => work())().finally(() => { this.running.delete(key); });
    this.running.set(key, next);
    return next;
  }

  has(key: string): boolean {
    return this.running.has(key);
  }
}
