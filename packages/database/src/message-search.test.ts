import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { foldText, searchTerms } from "@capsule/shared";
import { afterEach, describe, expect, it } from "vitest";
import { CapsuleDatabase } from "./database.js";
import { indexQuery } from "./message-search.js";
import { CapsuleRepositories } from "./repositories.js";
import { parkRows, unparkRows } from "./transcript-rows.js";

const open: CapsuleDatabase[] = [];
afterEach(() => { for (const db of open.splice(0)) if (db.sqlite.open) db.close(); });

const newFile = () => path.join(mkdtempSync(path.join(tmpdir(), "capsule-search-")), "capsule.sqlite");
function connect(file: string) {
  const db = new CapsuleDatabase(file);
  open.push(db);
  return { db, repos: new CapsuleRepositories(db) };
}

const at = (n: number) => new Date(Date.UTC(2026, 0, 1) + n * 1000).toISOString();
const seedSql = `INSERT INTO workspaces (id, name, created_at, updated_at) VALUES ('w', 'Local', 'x', 'x');
  INSERT INTO projects (id, workspace_id, name, created_at, updated_at) VALUES ('p', 'w', 'Demo', 'x', 'x');
  INSERT INTO sessions (id, workspace_id, project_id, agent_id, title, state, created_at, updated_at) VALUES
    ('s1', 'w', 'p', 'a', 'One', 'active', 'x', 'x'), ('s2', 'w', 'p', 'a', 'Two', 'active', 'x', 'x'),
    ('s3', 'w', 'p', 'a', 'Three', 'active', 'x', 'x'), ('gone', 'w', 'p', 'a', 'Gone', 'archived', 'x', 'x');`;

const PIECES = ["Café", "cafe\u0301", "cafe", "don't", "don’t", "naïve", "ΟΔΟΣ", "ß", "İstanbul", "日本語テスト", "👩‍💻 ship", "a\0hidden word", "src/app.ts", "100%", "\"quoted\"", "go", "Ok", "Straße", "sélection", "the file", "THE FILE", "e\u0301"];
const QUERIES = ["cafe", "CAFÉ", "don't", "don’t", "naive", "οδοσ", "ß", "istanbul", "日本語", "テスト", "本", "👩‍💻", "hidden", "app.ts", "100%", "quoted", "go", "o", "ok the", "the file", '"the file"', '"file cafe"', "strasse", "straße", "selection", "nothing here", "ile caf", "e"];
const texts = (count: number) => {
  let seed = 7;
  const next = (n: number) => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) % n;
  return Array.from({ length: count }, () => Array.from({ length: 1 + next(4) }, () => PIECES[next(PIECES.length)]).join(" "));
};

/** What a search must find: every message read and compared, as search did before the index. */
function expected(db: CapsuleDatabase, query: string): string[] {
  const terms = searchTerms(query);
  const rows = db.sqlite.prepare(`SELECT m.id, m.session_id AS sessionId, m.content FROM messages m JOIN sessions s ON s.id = m.session_id
    WHERE s.state <> 'archived' ORDER BY m.created_at DESC, m.id DESC`).all() as Array<{ id: string; sessionId: string; content: string }>;
  const taken = new Map<string, number>();
  return rows.filter((row) => {
    if (!terms.every((term) => foldText(row.content).includes(term))) return false;
    taken.set(row.sessionId, (taken.get(row.sessionId) ?? 0) + 1);
    return taken.get(row.sessionId)! <= 3;
  }).slice(0, 30).map((row) => row.id);
}
const found = (repos: CapsuleRepositories, query: string) => repos.searchMessages(searchTerms(query)).map((hit) => hit.id);
function agree(db: CapsuleDatabase, repos: CapsuleRepositories) {
  for (const query of QUERIES) expect(found(repos, query), query).toEqual(expected(db, query));
}
const insert = (repos: CapsuleRepositories, n: number, content: string) =>
  repos.insertMessage({ id: `m${String((n * 7919) % 10007)}`, sessionId: ["s1", "s2", "s3", "gone"][n % 4]!, role: "user", content, createdAt: at(Math.floor(n / 3)) });

/** A workspace from before the index, with rows deleted along the way. */
function older(messages: readonly string[]): string {
  const file = newFile();
  const { db, repos } = connect(file);
  db.sqlite.exec(seedSql);
  messages.forEach((content, n) => insert(repos, n, content));
  db.sqlite.exec(`DELETE FROM messages WHERE rowid % 5 = 0;
    DROP TRIGGER message_search_insert; DROP TRIGGER message_search_delete; DROP TRIGGER message_search_update;
    DROP TABLE message_search; DROP TABLE message_search_backlog; DROP INDEX idx_messages_newest;
    DELETE FROM schema_migrations WHERE version = 145;`);
  db.close();
  return file;
}

describe("message search", () => {
  it("reads archived conversations only when asked, and says so", () => {
    const { db, repos } = connect(newFile());
    db.sqlite.exec(seedSql);
    for (const n of [0, 3]) insert(repos, n, "the lantern");
    const sessions = (archived: boolean) => repos.searchMessages(["lantern"], { archived }).map((hit) => [hit.sessionId, hit.archived]);
    expect(sessions(false)).toEqual([["s1", undefined]]);
    expect(sessions(true)).toEqual([["gone", true]]);
  });

  it("finds what reading every message finds, through adding, changing, removing and undoing", () => {
    const { db, repos } = connect(newFile());
    db.sqlite.exec(seedSql);
    texts(160).forEach((content, n) => insert(repos, n, content));
    expect(db.searchBacklog.finished).toBe(true);
    agree(db, repos);
    db.sqlite.exec("UPDATE messages SET content = 'Café the file' WHERE rowid % 6 = 0");
    agree(db, repos);
    db.sqlite.exec("DELETE FROM messages WHERE rowid % 4 = 1");
    agree(db, repos);
    expect(() => db.sqlite.transaction(() => { db.sqlite.exec("DELETE FROM messages; "); throw new Error("undo"); })()).toThrow("undo");
    agree(db, repos);
    const parked = parkRows(db.sqlite, repos.listMessages("s1").slice(-20).map((message) => message.id), []);
    agree(db, repos);
    unparkRows(db.sqlite, parked);
    agree(db, repos);
    repos.deleteSession("s2");
    agree(db, repos);
  });

  it("asks the index only for what could match", () => {
    const { db, repos } = connect(newFile());
    db.sqlite.exec(seedSql);
    texts(80).forEach((content, n) => insert(repos, n, content));
    const candidates = (query: string) => db.sqlite.prepare("SELECT count(*) FROM message_search WHERE message_search MATCH ?").pluck().get(indexQuery(searchTerms(query))!);
    expect(candidates("istanbul")).toBe(db.sqlite.prepare("SELECT count(*) FROM messages WHERE instr(content, 'İstanbul')").pluck().get());
    expect(candidates("nothing here")).toBe(0);
    expect(indexQuery(["ab", "c"])).toBeUndefined();
    expect(indexQuery(["x".repeat(3) + "y".repeat(9000)])!.length).toBeLessThan(1000);
  });

  it("opens an older workspace at once and finds the same before, during and after its messages are added", () => {
    const file = older(texts(160));
    const { db, repos } = connect(file);
    expect(db.searchBacklog.finished).toBe(false);
    agree(db, repos);
    db.searchBacklog.work(0);
    expect(db.searchBacklog.finished).toBe(false);
    insert(repos, 400, "Café during");
    db.sqlite.exec("UPDATE messages SET content = 'the file, changed' WHERE rowid IN (3, 160); DELETE FROM messages WHERE rowid IN (7, 158)");
    agree(db, repos);
    db.close();
    // Closing part way through goes on from the same place.
    const again = connect(file);
    expect(again.db.searchBacklog.finished).toBe(false);
    again.db.searchBacklog.work(60_000);
    expect(again.db.searchBacklog.finished).toBe(true);
    agree(again.db, again.repos);
    expect(again.db.sqlite.prepare("SELECT count(*) FROM message_search").pluck().get()).toBe(again.db.sqlite.prepare("SELECT count(*) FROM messages").pluck().get());
  });

  it("still finds everything after the file is rewritten, and in a copy of it", () => {
    const file = newFile();
    const { db, repos } = connect(file);
    db.sqlite.exec(seedSql);
    texts(160).forEach((content, n) => insert(repos, n, content));
    // Gaps in the row numbers are where a rewrite could renumber them.
    db.sqlite.exec("DELETE FROM messages WHERE rowid % 3 = 0");
    db.sqlite.prepare("VACUUM INTO ?").run(`${file}.copy`);
    db.compact();
    agree(db, repos);
    const copy = connect(`${file}.copy`);
    agree(copy.db, copy.repos);
  });
});
