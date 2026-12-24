/*
 * A write SQLite refused for want of room or access, as opposed to a mistake in
 * what was written. These clear on their own once the disk does, so the same
 * write is worth trying again.
 */
const RETRYABLE = /^SQLITE_(?:FULL|IOERR|BUSY|LOCKED|READONLY|CANTOPEN)/u;

const code = (error: unknown): string => {
  const value = (error as { code?: unknown } | null | undefined)?.code;
  return typeof value === "string" ? value : "";
};

export function isStorageError(error: unknown): boolean {
  return RETRYABLE.test(code(error));
}

/** What to tell the person when a turn could not be written down. */
export function storageMessage(error: unknown): string {
  const kind = code(error);
  if (kind.startsWith("SQLITE_FULL")) return "Capsule could not save: the disk is full.";
  if (kind.startsWith("SQLITE_READONLY")) return "Capsule could not save: its database is read-only.";
  return `Capsule could not save: ${error instanceof Error ? error.message : String(error)}`;
}
