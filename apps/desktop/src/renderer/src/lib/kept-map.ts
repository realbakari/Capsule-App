/**
 * A small map of drafts kept in this window's storage, so closing a panel or
 * reloading the app does not lose them. The oldest entries go first once
 * there are too many. When storage is denied it still works for the window.
 */
export class KeptMap<T> {
  private readonly entries = new Map<string, T>();

  constructor(private readonly storageKey: string, private readonly limit: number, valid: (value: unknown) => value is T) {
    try {
      const saved: unknown = JSON.parse(localStorage.getItem(storageKey) ?? "[]");
      if (!Array.isArray(saved)) return;
      for (const entry of saved) {
        if (Array.isArray(entry) && typeof entry[0] === "string" && valid(entry[1])) this.entries.set(entry[0], entry[1]);
      }
    } catch { /* Unreadable storage starts empty. */ }
  }

  get(key: string): T | undefined {
    return this.entries.get(key);
  }

  set(key: string, value: T | undefined): void {
    this.entries.delete(key);
    if (value !== undefined) this.entries.set(key, value);
    while (this.entries.size > this.limit) this.entries.delete(this.entries.keys().next().value!);
    try { localStorage.setItem(this.storageKey, JSON.stringify([...this.entries])); }
    catch { /* As above. */ }
  }
}
