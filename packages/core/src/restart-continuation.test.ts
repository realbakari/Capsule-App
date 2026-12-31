import { describe, expect, it } from "vitest";
import { continuationsAfterRestart, RESTART_PREAMBLE } from "./restart-continuation.js";

const now = Date.parse("2026-11-14T12:00:00.000Z");
const turn = (id: string, sessionId: string, createdAt: string, route: "direct" | "gateway" | "local" = "direct") =>
  ({ run: { id, sessionId, prompt: `prompt ${id}`, createdAt }, route });

describe("continuing threads after a restart", () => {
  it("sends each thread's latest interrupted turn again, with its files", () => {
    const plan = continuationsAfterRestart(
      [turn("r1", "a", "2026-11-14T10:00:00.000Z"), turn("r2", "a", "2026-11-14T11:00:00.000Z"), turn("r3", "b", "2026-11-14T11:30:00.000Z", "local")],
      [{ id: "a", state: "active" }, { id: "b", state: "active" }],
      (runId) => (runId === "r2" ? [{ name: "spec.md", path: "/tmp/spec.md" }] as never : []),
      now,
    );
    expect(plan.map((item) => item.sessionId)).toEqual(["a", "b"]);
    expect(plan[0]!.prompt.content).toBe(`${RESTART_PREAMBLE}\n\nprompt r2`);
    expect(plan[0]!.prompt.attachments).toHaveLength(1);
  });

  it("keeps a command at the start, keeps the skill, and does not continue a continuation", () => {
    const cut = (sessionId: string, prompt: string) => ({ run: { id: sessionId, sessionId, prompt, skillId: "owner/repo/skill", createdAt: "2026-11-14T11:00:00.000Z" }, route: "direct" as const });
    const sessions = ["a", "b", "c", "d"].map((id) => ({ id, state: "active" as const }));
    const wake = "New in the channel #launch:\n\n**The person** (message 2, already read):\n> @claude check billing";
    const [command, continuedWake, ...others] = continuationsAfterRestart(
      [cut("a", "/fix the parser"), cut("b", `${RESTART_PREAMBLE}\n\nprompt`), cut("c", wake), cut("d", `${wake}\n\n${RESTART_PREAMBLE}`)],
      sessions, () => [], now,
    );
    expect(others).toEqual([]);
    expect(command).toMatchObject({ runId: "a", prompt: { content: `/fix the parser\n\n${RESTART_PREAMBLE}`, skillId: "owner/repo/skill" } });
    expect(continuedWake).toMatchObject({ runId: "c", prompt: { content: `${wake}\n\n${RESTART_PREAMBLE}` } });
  });

  it("sends an agent's own command again as it was, and not a third time", () => {
    const cut = (sessionId: string, prompt: string, more = {}) => ({ run: { id: sessionId, sessionId, prompt, createdAt: "2026-11-14T11:00:00.000Z" }, route: "direct" as const, ...more });
    const turns = [cut("a", "/compact"), cut("b", "/compact keep the API notes"), cut("c", "/init", { command: true }), cut("d", "/fix the parser", { command: false }), cut("e", "/compact", { again: true })];
    const plan = continuationsAfterRestart(turns, turns.map(({ run }) => ({ id: run.sessionId, state: "active" as const })), () => [], now);
    expect(plan.map((item) => item.prompt.content)).toEqual(["/compact", "/compact keep the API notes", "/init", `/fix the parser\n\n${RESTART_PREAMBLE}`]);
  });

  it("leaves Gateway turns, archived threads and old turns alone", () => {
    const plan = continuationsAfterRestart(
      [turn("g", "gw", "2026-11-14T11:00:00.000Z", "gateway"), turn("x", "gone", "2026-11-14T11:00:00.000Z"), turn("o", "old", "2026-11-12T11:00:00.000Z")],
      [{ id: "gw", state: "active" }, { id: "gone", state: "archived" }, { id: "old", state: "active" }],
      () => [],
      now,
    );
    expect(plan).toEqual([]);
  });
});

describe("the engine after a restart", () => {
  it("queues an agent's own command unchanged, adds the note to one of Capsule's, and stops after a second quit", async () => {
    const { mkdirSync, mkdtempSync, writeFileSync } = await import("node:fs");
    const { tmpdir } = await import("node:os");
    const path = await import("node:path");
    const { CapsuleEngine } = await import("./engine.js");
    const dir = mkdtempSync(path.join(tmpdir(), "capsule-restart-"));
    const configDir = path.join(dir, "config");
    mkdirSync(path.join(configDir, "commands"), { recursive: true });
    writeFileSync(path.join(configDir, "commands", "fix.md"), "Fix $ARGUMENTS");
    const open = () => new CapsuleEngine({ databasePath: path.join(dir, "capsule.sqlite"), userDataDir: dir, configDir, autoConnect: false });
    let engine = open();
    await engine.start();
    await engine.updateSettings({ continueAfterRestart: true });
    const project = engine.createProject({ name: "Restart", defaultMode: "chat" });
    const session = await engine.createSession({ projectId: project.id, title: "Cut off", mode: "chat", agentId: "general" });
    const quitDuring = async (id: string, prompt: string) => {
      const at = new Date().toISOString();
      engine.repos.insertRun({ id, sessionId: session.id, projectId: project.id, agentId: "general", status: "running", prompt, createdAt: at, updatedAt: at });
      await engine.stop();
      engine = open();
      await engine.start();
      const queue = engine.getFollowUps(session.id).queue.map((item) => item.content);
      for (const item of engine.getFollowUps(session.id).queue) engine.updateFollowUps(session.id, { type: "remove", id: item.id });
      return queue;
    };
    try {
      expect(await quitDuring("run_fix", "/fix the parser")).toEqual([expect.stringContaining("Capsule restarted")]);
      expect(await quitDuring("run_init", "/init")).toEqual(["/init"]);
      expect(await quitDuring("run_compact", "/compact")).toEqual(["/compact"]);
      expect(await quitDuring("run_compact_again", "/compact")).toEqual([]);
    } finally { await engine.stop(); }
  });

  it("queues the interrupted turn when the setting is on", async () => {
    const { mkdtempSync } = await import("node:fs");
    const { tmpdir } = await import("node:os");
    const path = await import("node:path");
    const { CapsuleEngine } = await import("./engine.js");
    const dir = mkdtempSync(path.join(tmpdir(), "capsule-restart-"));
    const open = () => new CapsuleEngine({ databasePath: path.join(dir, "capsule.sqlite"), userDataDir: dir, autoConnect: false });
    const first = open();
    await first.start();
    await first.updateSettings({ continueAfterRestart: true });
    const project = first.createProject({ name: "Restart", defaultMode: "chat" });
    const session = await first.createSession({ projectId: project.id, title: "Cut off", mode: "chat", agentId: "general" });
    const internal = first as unknown as { repos: { insertRun(run: unknown): void } };
    const at = new Date().toISOString();
    internal.repos.insertRun({ id: "run_cut", sessionId: session.id, projectId: project.id, agentId: "general", status: "running", prompt: "Refactor the parser", createdAt: at, updatedAt: at });
    await first.stop();

    const second = open();
    await second.start();
    try {
      expect(second.getRun("run_cut")?.status).toBe("cancelled");
      const queue = second.getFollowUps(session.id).queue;
      expect(queue).toHaveLength(1);
      expect(queue[0]!.content).toContain("Refactor the parser");
    } finally {
      await second.stop();
    }
  });
});
