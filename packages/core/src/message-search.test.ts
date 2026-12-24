import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, it } from "vitest";
import { CapsuleEngine } from "./engine.js";

it("leaves an archived conversation's messages out of search until it is restored", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "capsule-search-"));
  const engine = new CapsuleEngine({ databasePath: path.join(dir, "capsule.sqlite"), userDataDir: dir, autoConnect: false });
  await engine.start();
  try {
    const project = engine.createProject({ name: "Search", defaultMode: "chat" });
    const session = await engine.createSession({ projectId: project.id, title: "Thread", mode: "chat", agentId: "general" });
    await engine.sendMessage({ sessionId: session.id, content: "a findable marmalade", agentId: "general", mode: "chat" });
    const hits = () => engine.search("marmalade").messages.filter((message) => message.sessionId === session.id).length;
    await expect.poll(() => engine.listRuns(session.id).every((run) => run.status === "completed"), { timeout: 8_000 }).toBe(true);
    expect(hits()).toBeGreaterThan(0);
    await engine.archiveSession(session.id);
    expect(hits()).toBe(0);
    await engine.restoreSession(session.id);
    expect(hits()).toBeGreaterThan(0);
  } finally {
    await engine.stop();
    rmSync(dir, { recursive: true, force: true });
  }
}, 15_000);
