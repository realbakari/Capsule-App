import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { CapsuleEngine } from "./engine.js";

vi.setConfig({ testTimeout: 60_000 });

const cleanups: Array<() => Promise<void> | void> = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

async function fixture() {
  const dir = mkdtempSync(path.join(tmpdir(), "capsule-side-"));
  const folder = path.join(dir, "project");
  mkdirSync(folder);
  const engine = new CapsuleEngine({ databasePath: path.join(dir, "state.sqlite"), userDataDir: dir, autoConnect: false });
  cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
  cleanups.push(() => engine.stop());
  await engine.start();
  const project = engine.createProject({ name: "Fixture", workingDirectory: folder });
  const main = await engine.createSession({ projectId: project.id, title: "Parser work", agentId: "claude", mode: "code", permissionProfile: "approve-all" });
  const send = async (sessionId: string, content: string) => {
    const { run } = await engine.sendMessage({ sessionId, content, agentId: "claude", mode: "code" });
    await vi.waitFor(() => expect(["completed", "failed"]).toContain(engine.getRun(run.id)?.status), { timeout: 20_000 });
    return run;
  };
  return { engine, project, main, send };
}

const shared = (engine: CapsuleEngine, runId: string) => engine.listRunEvents(runId).some((event) => event.message.includes("main conversation's latest activity"));

it("answers beside a conversation without touching it or joining any list", async () => {
  const { engine, main, send } = await fixture();
  await send(main.id, "Make the parser stricter");
  const before = engine.listMessages(main.id);
  const side = engine.startSideChat(main.id);
  expect(side).toMatchObject({ temporary: true, origin: { kind: "side", sessionId: main.id }, harnessId: "claude", permissionProfile: "strict" });
  expect(engine.startSideChat(main.id).id).toBe(side.id);
  expect(() => engine.startSideChat(side.id)).toThrow("cannot have one of its own");

  const first = await send(side.id, "Which marmalade rule changed?");
  expect(shared(engine, first.id)).toBe(true);
  // Nothing new happened in the conversation, so the next question carries nothing.
  expect(shared(engine, (await send(side.id, "And why?")).id)).toBe(false);
  await send(main.id, "Now add tests");
  expect(shared(engine, (await send(side.id, "What changed since?")).id)).toBe(true);

  expect(engine.listMessages(main.id).slice(0, before.length)).toEqual(before);
  expect(engine.listMessages(main.id).some((message) => message.content.includes("marmalade"))).toBe(false);
  expect(engine.listSessions().map((session) => session.id)).toEqual([main.id]);
  expect(engine.listLatestRuns().map((run) => run.sessionId)).toEqual([main.id]);
  expect(engine.listLatestRunStates().map((run) => run.sessionId)).toEqual([main.id]);
  expect(engine.search("marmalade")).toMatchObject({ sessions: [], runs: [], messages: [] });
  expect(engine.getSideChat(main.id)?.id).toBe(side.id);
});

it("asks while the conversation's agent is still working", async () => {
  const { engine, main, send } = await fixture();
  const { run } = await engine.sendMessage({ sessionId: main.id, content: "[approval] Change the parser", agentId: "claude", mode: "code" });
  await vi.waitFor(() => expect(engine.getRun(run.id)?.status).toBe("approval_required"), { timeout: 20_000 });
  const side = engine.startSideChat(main.id);
  expect((await send(side.id, "What is it doing?")).id).not.toBe(run.id);
  expect(engine.getRun(run.id)?.status).toBe("approval_required");
  await engine.stopRun(run.id);
});

it("closes only side chats, goes with its conversation, and becomes ordinary once kept", async () => {
  const { engine, main, send } = await fixture();
  await expect(engine.endSideChat(main.id)).rejects.toThrow("not a side chat");
  const closed = engine.startSideChat(main.id);
  await engine.endSideChat(closed.id);
  expect(engine.getSideChat(main.id)).toBeUndefined();

  const kept = engine.startSideChat(main.id);
  await send(kept.id, "Is this worth keeping?");
  engine.keepSession(kept.id);
  expect(engine.getSideChat(main.id)).toBeUndefined();
  expect(engine.listSessions().find((session) => session.id === kept.id)?.origin).toEqual({ kind: "side", sessionId: main.id });
  await expect(engine.endSideChat(kept.id)).rejects.toThrow("not a side chat");
  expect(engine.listMessages(kept.id).some((message) => message.content === "Is this worth keeping?")).toBe(true);

  const last = engine.startSideChat(main.id);
  await engine.deleteSession(main.id);
  expect(engine.repos.getSession(last.id)).toBeUndefined();
  expect(engine.repos.getSession(kept.id)).toBeDefined();
});
