import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, it, vi } from "vitest";
import type { CapsuleRepositories } from "@capsule/database";
import { CapsuleEngine } from "./engine.js";

it("looks up the turns in progress without loading thousands of finished ones", async () => {
  const directory = mkdtempSync(path.join(tmpdir(), "capsule-active-runs-"));
  const engine = new CapsuleEngine({ databasePath: path.join(directory, "state.sqlite"), userDataDir: directory, autoConnect: false });
  try {
    await engine.start();
    const project = engine.createProject({ name: "Long history", workingDirectory: directory });
    const thread = await engine.createSession({ projectId: project.id, mode: "chat" });
    const repos = engine.repos as CapsuleRepositories;
    const at = new Date().toISOString();
    const row = (id: string, status: "completed" | "running") => ({ id, projectId: project.id, sessionId: thread.id, agentId: "grok", prompt: "Work", status, createdAt: at, updatedAt: at });
    repos.transaction(() => { for (let index = 0; index < 5_000; index++) repos.insertRun(row(`done-${index}`, "completed")); });
    repos.insertRun(row("live", "running"));
    const everything = vi.spyOn(repos, "listRuns");
    // What the desktop does on each turn event, and what quitting and updating ask.
    engine.events.on("run", () => { engine.listActiveRuns(); });
    for (let index = 0; index < 100; index++) engine.events.emit("run", repos.getRun("live"));
    expect(engine.listActiveRuns().map((run) => run.id)).toEqual(["live"]);
    await expect(engine.prepareForUpdate()).rejects.toThrow("Finish or stop active turns");
    expect(everything.mock.calls.filter(([sessionId]) => sessionId === undefined)).toEqual([]);
  } finally { await engine.stop(); rmSync(directory, { recursive: true, force: true }); }
});
