import type Database from "better-sqlite3";
import { foldText } from "@capsule/shared";

/*
 * Finding the messages that could hold a search without reading them all. The
 * index keeps which three-letter runs each message has and nothing else, so it
 * only narrows: `searchMessages` still reads what is left to decide.
 *
 * It holds text folded by `foldText`. A change to what that folds needs a
 * migration that fills the index again.
 */
export const MESSAGE_SEARCH_SCHEMA = `
  CREATE INDEX IF NOT EXISTS idx_messages_newest ON messages(created_at, id, session_id);
  CREATE VIRTUAL TABLE IF NOT EXISTS message_search USING fts5(
    content, content='', contentless_delete=1, detail=none, tokenize='trigram case_sensitive 1');
  CREATE TRIGGER IF NOT EXISTS message_search_insert AFTER INSERT ON messages BEGIN
    INSERT INTO message_search(rowid, content) VALUES (new.rowid, capsule_search_text(new.content));
  END;
  CREATE TRIGGER IF NOT EXISTS message_search_delete AFTER DELETE ON messages BEGIN
    DELETE FROM message_search WHERE rowid = old.rowid;
  END;
  CREATE TRIGGER IF NOT EXISTS message_search_update AFTER UPDATE OF content ON messages BEGIN
    DELETE FROM message_search WHERE rowid = old.rowid;
    INSERT INTO message_search(rowid, content) VALUES (new.rowid, capsule_search_text(new.content));
  END;
  -- Messages older than the index, up to this row, are still to be added.
  CREATE TABLE IF NOT EXISTS message_search_backlog (upto INTEGER NOT NULL);
  DELETE FROM message_search_backlog;
  INSERT INTO message_search_backlog SELECT max(rowid) FROM messages HAVING max(rowid) IS NOT NULL;`;

/** The index stops reading at a NUL, which a message can hold. */
const searchText = (text: string): string => foldText(text).replaceAll("\0", " ");

/** The triggers above call these, so they are registered before anything writes. */
export function registerSearchFunctions(db: Database.Database): void {
  db.function("capsule_fold", { deterministic: true }, (text) => foldText(String(text ?? "")));
  db.function("capsule_search_text", { deterministic: true }, (text) => searchText(String(text ?? "")));
}

/** Enough runs to narrow any search. A pasted page has thousands. */
const MAX_RUNS = 48;

/** What the index is asked for: every three-letter run of the terms. Undefined when no term is that long. */
export function indexQuery(terms: readonly string[]): string | undefined {
  const runs = new Set<string>();
  for (const term of terms) {
    const letters = [...searchText(term)];
    for (let at = 0; at + 3 <= letters.length && runs.size < MAX_RUNS; at++) runs.add(letters.slice(at, at + 3).join(""));
  }
  return runs.size ? [...runs].map((run) => `"${run.replaceAll('"', '""')}"`).join(" AND ") : undefined;
}

/** After opening, so a large workspace appears as fast as it did before. */
const START_AFTER_MS = 2_000;
/** Short turns with rests between them: this is the thread every window waits on. */
const WORK_MS = 8;
const REST_MS = 25;

/** Adds the messages that were there before the index. Until it is done, a search reads every message. */
export class MessageSearchBacklog {
  private timer?: ReturnType<typeof setTimeout>;
  private done: boolean;

  constructor(private readonly db: Database.Database) {
    this.done = this.upto() === undefined;
    if (!this.done) this.schedule(START_AFTER_MS);
  }

  get finished(): boolean { return this.done; }

  stop(): void { clearTimeout(this.timer); }

  /** Adds messages for about `ms`, newest first. */
  work(ms = WORK_MS): void {
    if (this.done) return;
    const until = performance.now() + ms;
    // The trigger may have added a row whose number was used again.
    const add = this.db.prepare("INSERT OR REPLACE INTO message_search(rowid, content) SELECT rowid, capsule_search_text(content) FROM messages WHERE rowid = ?");
    const next = this.db.prepare("SELECT max(rowid) FROM messages WHERE rowid <= ?").pluck();
    this.done = this.db.transaction(() => {
      let upto: number | null = this.upto() ?? null;
      while (upto !== null && (upto = next.get(upto) as number | null) !== null) {
        add.run(upto);
        upto -= 1;
        if (performance.now() >= until) {
          this.db.prepare("UPDATE message_search_backlog SET upto = ?").run(upto);
          return false;
        }
      }
      this.db.exec("DELETE FROM message_search_backlog");
      return true;
    })();
  }

  private upto(): number | undefined {
    return this.db.prepare("SELECT upto FROM message_search_backlog").pluck().get() as number | undefined;
  }

  private schedule(after: number): void {
    this.timer = setTimeout(() => {
      if (!this.db.open) return;
      try { this.work(); }
      catch { return; /* A full disk, say. Searches keep reading every message, and the next launch goes on from here. */ }
      if (!this.done) this.schedule(REST_MS);
    }, after);
    this.timer.unref();
  }
}
