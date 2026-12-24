import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import { nowIso } from "@capsule/shared";
import { MIGRATIONS } from "./schema.js";

/** The file is there but Capsule will not open it. The message says what to do, and nothing was written. */
export class DatabaseRefusedError extends Error {
  override readonly name = "DatabaseRefusedError";
}

const NEWEST = Math.max(...MIGRATIONS.map((migration) => migration.version));

const isDamage = (error: unknown): boolean => /^SQLITE_(?:CORRUPT|NOTADB)/u.test(String((error as { code?: unknown } | null)?.code));

const damaged = (filePath: string, cause: unknown) => new DatabaseRefusedError(
  `Capsule's database is damaged and can't be read: ${path.basename(filePath)}. Nothing was changed. Put back a copy from a backup such as Time Machine, then reopen Capsule.`, { cause });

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
    if (left) throw new DatabaseRefusedError(`Capsule's database ${name} is missing, but its latest changes are still in ${path.basename(left)}. Nothing was changed. Put ${name} back in the same folder, then reopen Capsule.`);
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
      this.migrate();
    } catch (error) {
      this.sqlite.close();
      throw isDamage(error) ? damaged(filePath, error) : error;
    }
  }

  private migrate(): void {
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
    for (const migration of MIGRATIONS) {
      if (applied.has(migration.version) && (!migration.present || migration.present(this.sqlite))) continue;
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

  close(): void {
    this.sqlite.close();
  }
}
