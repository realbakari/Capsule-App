import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import { nowIso } from "@capsule/shared";
import { MessageSearchBacklog, registerSearchFunctions } from "./message-search.js";
import { MIGRATIONS } from "./schema.js";

/** The file is there but Capsule will not open it. The message says what to do, and nothing was written. */
export class DatabaseRefusedError extends Error {
  override readonly name = "DatabaseRefusedError";
}

const NEWEST = Math.max(...MIGRATIONS.map((migration) => migration.version));

const isDamage = (error: unknown): boolean => /^SQLITE_(?:CORRUPT|NOTADB)/u.test(String((error as { code?: unknown } | null)?.code));

/** The workspace as it was before the last update changed how it is stored. */
const copyPath = (filePath: string): string => `${filePath}.before-update`;
/** By then an update has proved itself, and conversations deleted since should not live on in a copy. */
const COPY_KEPT_MS = 14 * 24 * 60 * 60_000;

function damaged(filePath: string, cause: unknown): DatabaseRefusedError {
  const copy = size(copyPath(filePath)) > 0 ? ` Capsule also kept ${path.basename(copyPath(filePath))} beside it, from before the last update.` : "";
  return new DatabaseRefusedError(
    `Capsule's database is damaged and can't be read: ${path.basename(filePath)}. Nothing was changed. Put back a copy from a backup such as Time Machine, then choose Retry.${copy}`, { cause });
}

const size = (file: string): number => fs.statSync(file, { throwIfNoEntry: false })?.size ?? 0;

/*
 * Looked at through a read-only connection before anything can write: opening
 * normally switches the journal mode, migrates, and on close folds the log
 * into the file, all of which would change a file Capsule should leave alone.
 */
function refuseUnusable(filePath: string): void {
  const name = path.basename(filePath);
  if (!size(filePath)) {
    // SQLite discards a log whose database is gone, and with it whatever had not been folded in.
    const left = [`${filePath}-wal`, `${filePath}-journal`].find((file) => size(file) > 0);
    if (left) throw new DatabaseRefusedError(`Capsule's database ${name} is missing, but its latest changes are still in ${path.basename(left)}. Nothing was changed. Put ${name} back in the same folder, then choose Retry.`);
    return;
  }
  let probe: Database.Database | undefined;
  const hadLog = fs.existsSync(`${filePath}-wal`);
  try {
    probe = new Database(filePath, { readonly: true, fileMustExist: true });
    refuseNewer(probe);
    // Reads the whole schema, which a damaged first page cannot give.
    probe.prepare("SELECT count(*) FROM sqlite_master").get();
  } catch (error) {
    if (error instanceof DatabaseRefusedError) throw error;
    if (isDamage(error)) throw damaged(filePath, error);
    // Read-only access can be refused for a file that opens normally, e.g. one an interrupted write left to recover.
  } finally {
    probe?.close();
    // Even a read-only look leaves an empty log behind. Take back only what this look made.
    if (!hadLog && size(`${filePath}-wal`) === 0) for (const suffix of ["-wal", "-shm"]) fs.rmSync(`${filePath}${suffix}`, { force: true });
  }
}

function refuseNewer(db: Database.Database): void {
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'schema_migrations'").get()) return;
  const { version } = db.prepare("SELECT max(version) AS version FROM schema_migrations").get() as { version: number | null };
  if (version !== null && version > NEWEST) {
    throw new DatabaseRefusedError("This workspace was last opened by a newer version of Capsule. Nothing was changed. Update Capsule to open it.");
  }
}

export class CapsuleDatabase {
  readonly sqlite: Database.Database;
  readonly searchBacklog: MessageSearchBacklog;

  constructor(filePath: string) {
    const dir = path.dirname(filePath);
    if (dir && dir !== "." && filePath !== ":memory:") {
      fs.mkdirSync(dir, { recursive: true });
    }
    if (filePath && filePath !== ":memory:") refuseUnusable(filePath);
    this.sqlite = new Database(filePath);
    try {
      refuseNewer(this.sqlite);
      this.sqlite.pragma("journal_mode = WAL");
      this.sqlite.pragma("foreign_keys = ON");
      registerSearchFunctions(this.sqlite);
      this.migrate(filePath);
      this.searchBacklog = new MessageSearchBacklog(this.sqlite);
    } catch (error) {
      this.sqlite.close();
      throw isDamage(error) ? damaged(filePath, error) : error;
    }
  }

  private migrate(filePath: string): void {
    this.sqlite.exec(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version INTEGER PRIMARY KEY,
        applied_at TEXT NOT NULL
      );
    `);
    const applied = new Set(
      this.sqlite
        .prepare("SELECT version FROM schema_migrations")
        .all()
        .map((row) => (row as { version: number }).version),
    );
    const pending = MIGRATIONS.filter((migration) => !applied.has(migration.version) || migration.present && !migration.present(this.sqlite));
    if (filePath && filePath !== ":memory:") {
      if (applied.size && pending.length) this.keepCopy(filePath);
      else if (Date.now() - (fs.statSync(copyPath(filePath), { throwIfNoEntry: false })?.mtimeMs ?? Date.now()) > COPY_KEPT_MS) fs.rmSync(copyPath(filePath), { force: true });
    }
    for (const migration of pending) {
      const tx = this.sqlite.transaction(() => {
        if (migration.sql) this.sqlite.exec(migration.sql);
        migration.run?.(this.sqlite);
        this.sqlite
          .prepare("INSERT OR REPLACE INTO schema_migrations (version, applied_at) VALUES (?, ?)")
          .run(migration.version, nowIso());
      });
      tx();
    }
  }

  /** One copy, replaced by the next update. Without room for it the update still goes ahead, as it always has. */
  private keepCopy(filePath: string): void {
    const copy = copyPath(filePath);
    const part = `${copy}.part`;
    try {
      fs.rmSync(part, { force: true });
      const room = fs.statfsSync(path.dirname(filePath));
      if (room.bavail * room.bsize < 2 * (size(filePath) + size(`${filePath}-wal`)) + 200 * 1024 * 1024) return;
      this.sqlite.prepare("VACUUM INTO ?").run(part);
      fs.chmodSync(part, 0o600);
      fs.renameSync(part, copy);
    } catch (error) {
      fs.rmSync(part, { force: true });
      if (isDamage(error)) throw error;
    }
  }

  storageUse(): { database: number; reclaimable: number } {
    const read = (name: string) => Number(this.sqlite.pragma(name, { simple: true }));
    const page = read("page_size");
    return { database: read("page_count") * page, reclaimable: read("freelist_count") * page };
  }

  /** Rewrites the file without the space deleted conversations left in it. Needs room for a second copy while it runs. */
  compact(): void {
    if (this.sqlite.memory) return;
    const room = fs.statfsSync(path.dirname(this.sqlite.name));
    if (room.bavail * room.bsize < 2 * this.storageUse().database) throw new Error("There is not enough free space on this disk to do that. Make some room first.");
    // Lets go of what the search index still holds of deleted messages.
    this.sqlite.exec("INSERT INTO message_search(message_search) VALUES ('optimize')");
    this.sqlite.exec("VACUUM");
    this.sqlite.pragma("wal_checkpoint(TRUNCATE)");
  }

  close(): void {
    this.searchBacklog.stop();
    this.sqlite.close();
  }
}
