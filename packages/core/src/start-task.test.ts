import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, it } from "vitest";
import { CapsuleEngine } from "./engine.js";

it("starts a conversation with its first message, and leaves none behind when that cannot be sent", async () => {
  const directory = mkdtempSync(path.join(tmpdir(), "capsule-start-task-"));
  const engine = new CapsuleEngine({ databasePath: path.join(directory, "state.sqlite"), userDataDir: path.join(directory, "data"), autoConnect: false });
  try {
    await engine.start();
    const project = engine.createProject({ name: "Orders", workingDirectory: directory });
    const session = await engine.startTask({ projectId: project.id, content: "Fix the weekly rounding" });
    expect(session.agentId).toBe(engine.usualAgent(project));
    expect(engine.listMessages(session.id)[0]).toMatchObject({ role: "user", content: "Fix the weekly rounding" });
    expect(engine.listSessions().find((item) => item.id === session.id)?.title).toBe("Fix the weekly rounding");

    const gone = { name: "notes.md", path: path.join(directory, "not-here.md"), size: 1 };
    await expect(engine.startTask({ projectId: project.id, content: "Read this", attachments: [gone] })).rejects.toThrow();
    expect(engine.listSessions().map((item) => item.id)).toEqual([session.id]);
  } finally { await engine.stop(); rmSync(directory, { recursive: true, force: true }); }
});
