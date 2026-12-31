import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { CapsuleDatabase } from "@capsule/database";
import { expect, it, vi } from "vitest";
import { CapsuleEngine } from "./engine.js";

/** Rows anywhere in the database file that mention the thread. */
function rowsInFile(databasePath: string, sessionId: string): Record<string, number> {
  const reader = new CapsuleDatabase(databasePath);
  try {
    const count = (sql: string) => (reader.sqlite.prepare(sql).get(sessionId) as { n: number }).n;
    return {
      sessions: count("SELECT COUNT(*) AS n FROM sessions WHERE id = ?"),
      messages: count("SELECT COUNT(*) AS n FROM messages WHERE session_id = ?"),
      runs: count("SELECT COUNT(*) AS n FROM runs WHERE session_id = ?"),
      events: count("SELECT COUNT(*) AS n FROM run_events WHERE run_id IN (SELECT id FROM runs WHERE session_id = ?)"),
      settings: count("SELECT COUNT(*) AS n FROM settings WHERE key LIKE '%' || ?"),
    };
  } finally { reader.sqlite.close(); }
}

const none = { sessions: 0, messages: 0, runs: 0, events: 0, settings: 0 };

it("never writes a temporary thread to the database file, and Keep moves it there", async () => {
  const directory = mkdtempSync(path.join(tmpdir(), "capsule-temporary-"));
  const databasePath = path.join(directory, "capsule.sqlite");
  const open = async () => {
    const engine = new CapsuleEngine({ databasePath, userDataDir: directory, autoConnect: false });
    await engine.start();
    return engine;
  };
  try {
    let engine = await open();
    const project = engine.createProject({ name: "Scratch", workingDirectory: directory });
    const kept = await engine.createSession({ projectId: project.id, temporary: true, workspaceMode: "worktree" });
    const dropped = await engine.createSession({ projectId: project.id, temporary: true });
    expect(kept.temporary).toBe(true);
    expect(kept.workspaceMode).toBe("local");

    const turn = await engine.sendMessage({ sessionId: kept.id, content: "Hello", mode: "chat" });
    await vi.waitFor(() => expect(engine.getRun(turn.run.id)?.completedAt).toBeTruthy(), { timeout: 5000 });
    await engine.sendMessage({ sessionId: dropped.id, content: "Scratch work", mode: "chat" }).then((next) =>
      vi.waitFor(() => expect(engine.getRun(next.run.id)?.completedAt).toBeTruthy(), { timeout: 5000 }));
    engine.setSessionTags(kept.id, ["draft"]);
    engine.renameSession(kept.id, "Worth keeping");

    expect(engine.listSessions(project.id).filter((item) => item.temporary).map((item) => item.id).sort()).toEqual([kept.id, dropped.id].sort());
    expect(engine.listMessages(kept.id).length).toBeGreaterThan(0);
    expect(engine.getRun(turn.run.id)?.checkpointRef).toBeFalsy();
    expect(rowsInFile(databasePath, kept.id)).toEqual(none);
    expect(rowsInFile(databasePath, dropped.id)).toEqual(none);

    const messages = engine.listMessages(kept.id).length;
    // A disk that fills up partway through leaves it the temporary conversation it was.
    const { persistent } = (engine as unknown as { temporary: { persistent: { unparkTranscript(rows: unknown): void } } }).temporary;
    vi.spyOn(persistent, "unparkTranscript").mockImplementationOnce(() => { throw new Error("database or disk is full"); });
    expect(() => engine.keepSession(kept.id)).toThrow("full");
    expect(rowsInFile(databasePath, kept.id)).toEqual(none);
    expect(engine.listMessages(kept.id)).toHaveLength(messages);

    const saved = engine.keepSession(kept.id);
    expect(saved.temporary).toBeUndefined();
    expect(saved.title).toBe("Worth keeping");
    expect(saved.tags).toEqual(["draft"]);
    expect(engine.listMessages(kept.id)).toHaveLength(messages);
    const inFile = rowsInFile(databasePath, kept.id);
    expect(inFile).toMatchObject({ sessions: 1, messages, runs: 1 });
    expect(inFile.events).toBeGreaterThan(0);
    await engine.stop();

    engine = await open();
    expect(engine.listSessions(project.id).map((item) => item.id)).toContain(kept.id);
    expect(engine.listSessions(project.id).map((item) => item.id)).not.toContain(dropped.id);
    expect(engine.listMessages(kept.id)).toHaveLength(messages);
    await engine.stop();
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

it("deleting a temporary thread leaves nothing behind in memory or on disk", async () => {
  const directory = mkdtempSync(path.join(tmpdir(), "capsule-temporary-"));
  const databasePath = path.join(directory, "capsule.sqlite");
  const engine = new CapsuleEngine({ databasePath, userDataDir: directory, autoConnect: false });
  await engine.start();
  try {
    const project = engine.createProject({ name: "Scratch", workingDirectory: directory });
    const thread = await engine.createSession({ projectId: project.id, temporary: true });
    await engine.deleteSession(thread.id);
    expect(engine.listSessions(project.id).some((item) => item.id === thread.id)).toBe(false);
    expect(rowsInFile(databasePath, thread.id)).toEqual(none);
  } finally {
    await engine.stop();
    rmSync(directory, { recursive: true, force: true });
  }
});

async function scratch(test: (engine: CapsuleEngine, projectId: string, databasePath: string) => Promise<void>) {
  const directory = mkdtempSync(path.join(tmpdir(), "capsule-temporary-"));
  const databasePath = path.join(directory, "capsule.sqlite");
  const engine = new CapsuleEngine({ databasePath, userDataDir: directory, autoConnect: false });
  await engine.start();
  try {
    await test(engine, engine.createProject({ name: "Scratch", workingDirectory: directory }).id, databasePath);
  } finally {
    await engine.stop();
    rmSync(directory, { recursive: true, force: true });
  }
}

it("reads all of a long message in a temporary thread, and in a saved one", () => scratch(async (engine, projectId) => {
  for (const temporary of [true, false]) {
    const thread = await engine.createSession({ projectId, temporary });
    const content = `${"long ".repeat(14_000)}${temporary}`;
    engine.repos.insertMessage({ id: `msg-${temporary}`, sessionId: thread.id, role: "user", content, createdAt: "2026-11-01T00:00:00.000Z" });
    expect(engine.repos.listMessagesBefore(thread.id, 5)[0]?.contentTruncated).toBe(true);
    expect(engine.messageText(`msg-${temporary}`)).toBe(content);
  }
  expect(engine.messageText("msg-none")).toBeUndefined();
}));

it("gives the page that holds a message, and says whether more came before", () => scratch(async (engine, projectId) => {
  for (const temporary of [true, false]) {
    const thread = await engine.createSession({ projectId, temporary });
    for (let index = 0; index < 9; index++) engine.repos.insertMessage({ id: `${temporary}-${index}`, sessionId: thread.id, role: "user", content: "x", createdAt: `2026-11-01T00:00:0${index}.000Z` });
    const page = (around: string) => { const { messages, hasMore } = engine.listMessagePage(thread.id, { limit: 4, around }); return [messages.map((message) => Number(message.id.split("-")[1])), hasMore]; };
    expect(page(`${temporary}-4`)).toEqual([[2, 3, 4, 5], true]);
    expect(page(`${temporary}-2`)).toEqual([[0, 1, 2, 3], false]);
    expect(page(`${temporary}-0`)).toEqual([[0, 1], false]);
    expect(page("gone")).toEqual([[5, 6, 7, 8], true]);
  }
}));

it("gives a conversation an agent starts no more freedom than its own has", () => scratch(async (engine, projectId) => {
  engine.updateSettings({ defaultPermission: "approve-all" });
  const strict = await engine.createSession({ projectId, permissionProfile: "strict" });
  expect((await engine.createSession({ projectId })).permissionProfile).toBe("approve-all");
  expect((await engine.createSession({ projectId, startedFrom: strict.id })).permissionProfile).toBe("strict");
  const free = await engine.createSession({ projectId, permissionProfile: "approve-all" });
  expect((await engine.createSession({ projectId, startedFrom: free.id, permissionProfile: "strict" })).permissionProfile).toBe("strict");
}));

it("searches saved and temporary threads together", () => scratch(async (engine, projectId) => {
  const ids: string[] = [];
  for (const temporary of [true, false]) {
    const thread = await engine.createSession({ projectId, temporary });
    ids.push(thread.id);
    engine.repos.insertMessage({ id: `msg-${temporary}`, sessionId: thread.id, role: "user", content: "Orange marmalade", createdAt: "2026-11-01T00:00:00.000Z" });
  }
  expect(engine.search("marmalade").messages.map((hit) => hit.sessionId).sort()).toEqual(ids.sort());
}));

it("keeps what was settled, snoozed, read and set as a goal, before and after Keep", () => scratch(async (engine, projectId, databasePath) => {
  const thread = await engine.createSession({ projectId, temporary: true });
  const row = () => engine.listSessions(projectId).find((item) => item.id === thread.id)!;
  engine.triageSession(thread.id, { kind: "settle" });
  expect(row().settledAt).toBeTruthy();
  const until = new Date(Date.now() + 3_600_000).toISOString();
  engine.triageSession(thread.id, { kind: "viewed", at: "2026-11-01T00:00:00.000Z" });
  engine.triageSession(thread.id, { kind: "snooze", until });
  expect(row()).toMatchObject({ snoozedUntil: until, lastViewedAt: "2026-11-01T00:00:00.000Z" });
  expect(row().settledAt).toBeUndefined();
  const goal = { objective: "The tests pass", status: "paused" as const, setAt: "2026-11-01T00:00:00.000Z", updatedAt: "2026-11-01T00:00:00.000Z" };
  engine.repos.setSessionGoal(thread.id, goal);
  expect(rowsInFile(databasePath, thread.id)).toEqual(none);

  engine.keepSession(thread.id);
  expect(row().temporary).toBeUndefined();
  expect(row()).toMatchObject({ goal, snoozedUntil: until, lastViewedAt: "2026-11-01T00:00:00.000Z" });
}));

it("removes a message from a temporary thread", () => scratch(async (engine, projectId) => {
  const thread = await engine.createSession({ projectId, temporary: true });
  engine.repos.insertMessage({ id: "msg-steer", sessionId: thread.id, role: "user", kind: "steer", content: "Also the tests", createdAt: "2026-11-01T00:00:00.000Z" });
  engine.repos.deleteMessage("msg-steer");
  expect(engine.listMessages(thread.id)).toEqual([]);
}));

it("begins a page at the message that opened its first turn, whatever the page size cuts through", () => scratch(async (engine, projectId) => {
  const thread = await engine.createSession({ projectId });
  const roles = ["user", "assistant", "assistant", "user", "assistant", "assistant", "assistant"] as const;
  roles.forEach((role, index) => engine.repos.insertMessage({ id: `m-${index}`, sessionId: thread.id, role, content: "x", createdAt: `2026-11-01T00:00:0${index}.000Z` }));
  const page = (limit: number, before?: number) => {
    const { messages, hasMore } = engine.listMessagePage(thread.id, { limit, ...(before === undefined ? {} : { before: { id: `m-${before}`, createdAt: `2026-11-01T00:00:0${before}.000Z` } }) });
    return [messages.map((message) => Number(message.id.slice(2))), hasMore];
  };
  expect(page(2)).toEqual([[3, 4, 5, 6], true]);
  expect(page(1, 3)).toEqual([[0, 1, 2], false]);
}));
