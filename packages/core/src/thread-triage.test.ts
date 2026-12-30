import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { isThreadQuiet, isThreadUnread, type Session } from "@capsule/shared";
import { CapsuleEngine } from "./engine.js";

const finished = (engine: CapsuleEngine, runId: string) =>
  vi.waitFor(() => expect(["completed", "failed", "cancelled"]).toContain(engine.getRun(runId)?.status), { timeout: 5000 });

async function withEngine(test: (engine: CapsuleEngine, session: Session) => Promise<void>) {
  const dir = mkdtempSync(path.join(tmpdir(), "capsule-triage-"));
  const engine = new CapsuleEngine({ databasePath: path.join(dir, "capsule.sqlite"), userDataDir: dir, autoConnect: false });
  await engine.start();
  try {
    const project = engine.createProject({ name: "Triage", defaultMode: "chat" });
    const session = await engine.createSession({ projectId: project.id, title: "Thread", mode: "chat", agentId: "general" });
    await test(engine, session);
  } finally {
    await engine.stop();
  }
}

const reread = (engine: CapsuleEngine, id: string) => engine.listSessions().find((session) => session.id === id)!;
const latest = (engine: CapsuleEngine, id: string) => engine.listRuns(id).sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))[0];

describe("thread triage", () => {
  it("reads, marks unread, and never reorders the thread list", async () => {
    await withEngine(async (engine, session) => {
      const { run } = await engine.sendMessage({ sessionId: session.id, content: "hello", agentId: "general", mode: "chat" });
      await finished(engine, run.id);
      expect(isThreadUnread(reread(engine, session.id), latest(engine, session.id))).toBe(true);

      const before = reread(engine, session.id).updatedAt;
      engine.triageSession(session.id, { kind: "viewed" });
      expect(isThreadUnread(reread(engine, session.id), latest(engine, session.id))).toBe(false);
      expect(reread(engine, session.id).updatedAt).toBe(before);

      engine.triageSession(session.id, { kind: "unread" });
      expect(isThreadUnread(reread(engine, session.id), latest(engine, session.id))).toBe(true);
      // An older view time does not undo a newer one.
      engine.triageSession(session.id, { kind: "viewed" });
      engine.triageSession(session.id, { kind: "viewed", at: "2020-01-01T00:00:00.000Z" });
      expect(isThreadUnread(reread(engine, session.id), latest(engine, session.id))).toBe(false);
    });
  });

  it("keeps a conversation muted through new turns, and says it is quiet", async () => {
    await withEngine(async (engine, session) => {
      expect(isThreadQuiet(reread(engine, session.id))).toBe(false);
      engine.triageSession(session.id, { kind: "mute" });
      const { run } = await engine.sendMessage({ sessionId: session.id, content: "more", agentId: "general", mode: "chat" });
      await finished(engine, run.id);
      expect(isThreadQuiet(reread(engine, session.id))).toBe(true);
      engine.triageSession(session.id, { kind: "unmute" });
      expect(isThreadQuiet(reread(engine, session.id))).toBe(false);
    });
  });

  it("refuses mark unread before anything finished", async () => {
    await withEngine(async (engine, session) => {
      expect(() => engine.triageSession(session.id, { kind: "unread" })).toThrow(/no finished turn/);
    });
  });

  it("brings a settled or snoozed thread back when a turn starts", async () => {
    await withEngine(async (engine, session) => {
      engine.triageSession(session.id, { kind: "settle" });
      expect(reread(engine, session.id).settledAt).toBeTruthy();
      const { run } = await engine.sendMessage({ sessionId: session.id, content: "more", agentId: "general", mode: "chat" });
      expect(reread(engine, session.id).settledAt).toBeUndefined();
      await finished(engine, run.id);

      engine.triageSession(session.id, { kind: "snooze", until: new Date(Date.now() + 3_600_000).toISOString() });
      expect(reread(engine, session.id).snoozedUntil).toBeTruthy();
      const second = await engine.sendMessage({ sessionId: session.id, content: "again", agentId: "general", mode: "chat" });
      expect(reread(engine, session.id).snoozedUntil).toBeUndefined();
      await finished(engine, second.run.id);
    });
  });

  it("wakes a snoozed thread at its time, unread, and says so", async () => {
    await withEngine(async (engine, session) => {
      const { run } = await engine.sendMessage({ sessionId: session.id, content: "hello", agentId: "general", mode: "chat" });
      await finished(engine, run.id);
      engine.triageSession(session.id, { kind: "viewed" });
      const woke = new Promise<Session>((resolve) => engine.events.once("session-woke", resolve));
      const until = new Date(Date.now() + 31_000).toISOString();
      engine.triageSession(session.id, { kind: "snooze", until });
      // Pull the time in under the timer instead of waiting half a minute.
      engine.repos.updateSessionTriage({
        id: session.id, snoozedUntil: new Date(Date.now() + 50).toISOString(),
      });
      engine.triageSession(session.id, { kind: "unsettle" });
      expect((await woke).id).toBe(session.id);
      expect(reread(engine, session.id).snoozedUntil).toBeUndefined();
      expect(isThreadUnread(reread(engine, session.id), latest(engine, session.id))).toBe(true);
    });
  });

  it("settles and finishes a conversation as one thing, from either place", async () => {
    await withEngine(async (engine, session) => {
      const { run } = await engine.sendMessage({ sessionId: session.id, content: "hello", agentId: "general", mode: "chat" });
      await finished(engine, run.id);
      const both = () => { const { settledAt, doneAt } = reread(engine, session.id); return [Boolean(settledAt), Boolean(doneAt)]; };

      engine.triageSession(session.id, { kind: "settle" });
      expect(both()).toEqual([true, true]);
      await engine.updateBoardCard(session.id, { type: "reopen" });
      expect(both()).toEqual([false, false]);
      await engine.updateBoardCard(session.id, { type: "done" });
      expect(both()).toEqual([true, true]);
      engine.triageSession(session.id, { kind: "unsettle" });
      expect(both()).toEqual([false, false]);

      // Snoozing something finished means it is not finished.
      await engine.updateBoardCard(session.id, { type: "done" });
      engine.triageSession(session.id, { kind: "snooze", until: new Date(Date.now() + 3_600_000).toISOString() });
      expect(both()).toEqual([false, false]);
      await engine.updateBoardCard(session.id, { type: "done" });
      expect(reread(engine, session.id).snoozedUntil).toBeUndefined();
      // New work reopens both.
      const again = await engine.sendMessage({ sessionId: session.id, content: "more", agentId: "general", mode: "chat" });
      expect(both()).toEqual([false, false]);
      await finished(engine, again.run.id);
    });
  });

  it("starts a card waiting on a conversation once that is settled, and never finishes a draft", async () => {
    await withEngine(async (engine, session) => {
      const { run } = await engine.sendMessage({ sessionId: session.id, content: "hello", agentId: "general", mode: "chat" });
      await finished(engine, run.id);
      const next = await engine.createBoardCard({ projectId: session.projectId, title: "Next", prompt: "Carry on", dependsOn: [session.id], autoStart: true });
      const draft = await engine.createBoardCard({ projectId: session.projectId, title: "Idea", prompt: "Someday", dependsOn: [], autoStart: false });
      engine.triageSession(draft.id, { kind: "settle" });
      expect(reread(engine, draft.id)).toMatchObject({ settledAt: expect.any(String), pendingStart: expect.anything() });
      expect(reread(engine, draft.id).doneAt).toBeUndefined();
      expect(engine.listRuns(next.id)).toHaveLength(0);

      engine.triageSession(session.id, { kind: "settle" });
      await expect.poll(() => engine.listRuns(next.id).length, { timeout: 5000 }).toBe(1);
      await finished(engine, latest(engine, next.id)!.id);
    });
  });
});
