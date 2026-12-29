/**
 * One choice for each project, kept on this device. Each write starts from what
 * is saved at that moment, since another tab may have written since. Where
 * nothing can be saved, the choices last for this window.
 */
export class StoredMap<T> {
  private map: Record<string, T> | undefined;
  private unsaved = false;

  constructor(private readonly key: string, private readonly valid: (value: unknown) => value is T) {}

  get(project: string | undefined): T | undefined {
    return project ? (this.map ??= readStoredMap(this.key, this.valid))[project] : undefined;
  }

  set(project: string, value: T | undefined): void {
    const { [project]: _previous, ...rest } = this.unsaved && this.map ? this.map : readStoredMap(this.key, this.valid);
    this.map = value === undefined ? rest : { ...rest, [project]: value };
    try { localStorage.setItem(this.key, JSON.stringify(this.map)); this.unsaved = false; }
    catch { this.unsaved = true; }
  }
}

/** A map by project, kept in this device's local storage. Entries that are not `valid` are left out. */
export function readStoredMap<T>(key: string, valid: (value: unknown) => value is T): Record<string, T> {
  const map: Record<string, T> = {};
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(key) ?? "{}");
    if (parsed && typeof parsed === "object") {
      for (const [project, value] of Object.entries(parsed)) if (valid(value)) map[project] = value;
    }
  } catch { /* Storage can be unavailable or hold an older shape. */ }
  return map;
}
