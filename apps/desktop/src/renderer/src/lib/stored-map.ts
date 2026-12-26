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
