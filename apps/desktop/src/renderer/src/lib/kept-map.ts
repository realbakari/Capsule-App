/**
 * A small map of drafts kept in this window's storage, so closing a panel or
 * reloading the app does not lose them. The oldest entries go first once
 * there are too many. Each write starts from what is saved at that moment,
 * since another tab may have written since. When storage is denied it still
 * works for the window.
 */
export class KeptMap<T> {
  private entries: Map<string, T>;
  private unsaved = false;

  constructor(private readonly storageKey: string, private readonly limit: number, private readonly valid: (value: unknown) => value is T) {
    this.entries = this.read();
  }

  private read(): Map<string, T> {
    const entries = new Map<string, T>();
    try {
      const saved: unknown = JSON.parse(localStorage.getItem(this.storageKey) ?? "[]");
      if (!Array.isArray(saved)) return entries;
      for (const entry of saved) {
        if (Array.isArray(entry) && typeof entry[0] === "string" && this.valid(entry[1])) entries.set(entry[0], entry[1]);
      }
    } catch { /* Unreadable storage starts empty. */ }
    return entries;
  }

  get(key: string): T | undefined {
    return this.entries.get(key);
  }

  set(key: string, value: T | undefined): void {
    if (!this.unsaved) this.entries = this.read();
    this.entries.delete(key);
    if (value !== undefined) this.entries.set(key, value);
    while (this.entries.size > this.limit) this.entries.delete(this.entries.keys().next().value!);
    try { localStorage.setItem(this.storageKey, JSON.stringify([...this.entries])); this.unsaved = false; }
    catch { this.unsaved = true; }
  }
}
