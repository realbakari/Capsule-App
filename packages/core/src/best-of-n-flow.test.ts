import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import type { CapsuleEngine } from "./engine.js";
import { engineIn, repositoryFixture, temp } from "./test-fixture.js";

async function open() {
  const { dir, repository, git } = repositoryFixture("capsule-best-of-n-");
  const engine = engineIn(dir);
  await engine.start();
  const project = engine.createProject({ name: "Compare", workingDirectory: repository });
  return { engine, project, repository, git };
}

const latest = (engine: CapsuleEngine, sessionId: string) => engine.listRuns(sessionId)[0];

async function settled(engine: CapsuleEngine, sessionIds: string[]) {
  await vi.waitFor(() => {
    for (const id of sessionIds) expect(["completed", "failed"]).toContain(latest(engine, id)?.status);
  }, { timeout: 15_000 });
}

describe("best-of-N on the mock runtime", { timeout: 60_000 }, () => {
  it("sends one prompt to each agent in its own worktree thread, two of the same agent included", async () => {
    const { engine, project } = await open();
    const before = engine.repos.getProject(project.id);
    const { group, sessionIds } = await engine.startBestOfN({
      projectId: project.id,
      prompt: "Add a greeting",
      candidates: [{ harnessId: "claude" }, { harnessId: "codex" }, { harnessId: "claude", model: "second-model" }],
    });
    expect(sessionIds).toHaveLength(3);
    await settled(engine, sessionIds);

    const threads = sessionIds.map((id) => engine.repos.getSession(id)!);
    expect(threads.map((thread) => thread.groupId)).toEqual([group.id, group.id, group.id]);
    expect(threads.every((thread) => thread.workspaceMode === "worktree")).toBe(true);
    expect(new Set(threads.map((thread) => thread.workingDirectory)).size).toBe(3);
    expect(new Set(threads.map((thread) => thread.worktreeBranch)).size).toBe(3);
    expect(new Set(threads.map((thread) => thread.openclawSessionKey)).size).toBe(3);
    expect(threads.map((thread) => thread.harnessId)).toEqual(["claude", "codex", "claude"]);
    expect(threads[2]!.modelOverride).toBe("second-model");
    expect(threads.map((thread) => thread.title)).toEqual(["Add a greeting · Claude Code", "Add a greeting · Codex", "Add a greeting · Claude Code/second-model"]);
    expect(sessionIds.map((id) => engine.listRuns(id).map((run) => run.prompt))).toEqual([["Add a greeting"], ["Add a greeting"], ["Add a greeting"]]);
    expect(engine.listThreadGroups()).toEqual([expect.objectContaining({ id: group.id, prompt: "Add a greeting", candidates: [
      { sessionId: sessionIds[0], harnessId: "claude", model: "" },
      { sessionId: sessionIds[1], harnessId: "codex", model: "" },
      { sessionId: sessionIds[2], harnessId: "claude", model: "second-model" },
    ] })]);
    // Starting each agent made it the project's default; a comparison leaves the default as it was.
    await vi.waitFor(() => expect(engine.repos.getProject(project.id)?.defaultAgentId).toBe(before?.defaultAgentId));
  });

  it("never shows a candidate outside its comparison while the others are made", async () => {
    const { engine, project } = await open();
    const seen: string[][] = [];
    engine.events.on("state", () => {
      const groups = new Map(engine.listThreadGroups().map((group) => [group.id, group]));
      seen.push(engine.listSessions().filter((session) => session.projectId === project.id).map((session) => {
        const candidate = groups.get(session.groupId ?? "")?.candidates.find((item) => item.sessionId === session.id);
        return candidate ? `${candidate.harnessId}:${session.modelOverride ?? ""}` : "on its own";
      }));
    });
    const { sessionIds } = await engine.startBestOfN({ projectId: project.id, prompt: "Go", candidates: [{ harnessId: "claude", model: "second-model" }, { harnessId: "codex" }] });
    expect(new Set(seen.flat())).toEqual(new Set(["claude:second-model", "codex:"]));
    expect(seen.some((shown) => shown.length === 1)).toBe(true);
    await settled(engine, sessionIds);
  });

  it("leaves no comparison behind when a candidate cannot be made", async () => {
    const { engine, project } = await open();
    const create = engine.createSession.bind(engine);
    vi.spyOn(engine, "createSession").mockImplementation(((...args: Parameters<typeof create>) =>
      args[0].agentId === "codex" ? Promise.reject(new Error("No room for a worktree.")) : create(...args)));
    await expect(engine.startBestOfN({ projectId: project.id, prompt: "Go", candidates: [{ harnessId: "claude" }, { harnessId: "codex" }] })).rejects.toThrow(/No room/);
    expect(engine.listSessions().filter((session) => session.projectId === project.id)).toEqual([]);
    expect(engine.listThreadGroups()).toEqual([]);
  });

  it("refuses a project that is not a Git repository, and makes no threads", async () => {
    const dir = temp("capsule-best-of-n-plain-");
    const engine = engineIn(dir);
    await engine.start();
    const project = engine.createProject({ name: "Plain", workingDirectory: dir });
    await expect(engine.startBestOfN({ projectId: project.id, prompt: "Go", candidates: [{ harnessId: "claude" }, { harnessId: "codex" }] })).rejects.toThrow(/Git repository/);
    expect(engine.listSessions().filter((session) => session.projectId === project.id)).toHaveLength(0);
  });

  it("shows a failed candidate in the comparison while the others finish", async () => {
    const { engine, project } = await open();
    const spawn = (engine as unknown as { spawnHarness: (input: { harnessId: string }) => Promise<unknown> }).spawnHarness.bind(engine);
    vi.spyOn(engine as never, "spawnHarness" as never).mockImplementation(((input: { harnessId: string }) =>
      input.harnessId === "codex" ? Promise.reject(new Error("Codex is installed but not signed in.")) : spawn(input)) as never);
    const { group, sessionIds } = await engine.startBestOfN({ projectId: project.id, prompt: "Fix it", candidates: [{ harnessId: "claude" }, { harnessId: "codex" }, { harnessId: "grok" }] });
    await settled(engine, sessionIds);
    const comparison = await engine.compareThreadGroup(group.id);
    expect(comparison.candidates.map((candidate) => candidate.run?.status)).toEqual(["completed", "failed", "completed"]);
    expect(comparison.candidates[1]!.run?.error).toMatch(/not signed in/);
    expect(comparison.candidates[0]!.reply).toBeTruthy();
    expect(comparison.candidates[0]!.diff).toEqual({ files: [], added: 0, removed: 0 });
    expect(comparison.candidates.every((candidate) => candidate.worktree === "present")).toBe(true);
  });

  it("says which agents never started when Capsule quit first", async () => {
    const { dir, repository } = repositoryFixture("capsule-best-of-n-quit-");
    const first = engineIn(dir);
    await first.start();
    const project = first.createProject({ name: "Compare", workingDirectory: repository });
    const send = first.sendMessage.bind(first);
    vi.spyOn(first, "sendMessage").mockImplementation(((input: Parameters<typeof send>[0], ...rest: []) =>
      input.agentId === "codex" ? new Promise(() => {}) : send(input, ...rest)) as never);
    const { group, sessionIds } = await first.startBestOfN({ projectId: project.id, prompt: "Go", candidates: [{ harnessId: "claude" }, { harnessId: "codex" }] });
    await settled(first, [sessionIds[0]!]);
    expect((await first.compareThreadGroup(group.id)).candidates[1]!.startError).toBeUndefined();
    await first.stop();
    const next = engineIn(dir);
    await next.start();
    const [started, never] = (await next.compareThreadGroup(group.id)).candidates;
    expect(started!.startError).toBeUndefined();
    expect(never!.startError).toMatch(/never started/);
  });

  it("keeps a winner by applying it, and undoing the apply undoes the keep", async () => {
    const { engine, project, repository } = await open();
    const { group, sessionIds } = await engine.startBestOfN({ projectId: project.id, prompt: "Write a note", candidates: [{ harnessId: "claude" }, { harnessId: "codex" }] });
    await settled(engine, sessionIds);
    const [winner, other] = sessionIds.map((id) => engine.repos.getSession(id)!);
    writeFileSync(path.join(winner!.workingDirectory!, "note.txt"), "one\ntwo\n");
    writeFileSync(path.join(other!.workingDirectory!, "other.txt"), "other\n");

    const comparison = await engine.compareThreadGroup(group.id);
    expect(comparison.candidates[0]!.diff).toEqual({ files: [{ path: "note.txt", added: 2, removed: 0 }], added: 2, removed: 0 });

    const result = await engine.keepCandidate(group.id, winner!.id);
    expect(result).toMatchObject({ applied: true, files: ["note.txt"], conflicts: [] });
    expect(readFileSync(path.join(repository, "note.txt"), "utf8")).toBe("one\ntwo\n");
    expect(engine.listThreadGroups()[0]).toMatchObject({ winnerSessionId: winner!.id, decidedAt: expect.any(String) });
    expect(await engine.keepCandidate(group.id, other!.id)).toMatchObject({ applied: false, detail: expect.stringMatching(/Another candidate is kept/) });
    expect(existsSync(path.join(repository, "other.txt"))).toBe(false);

    expect((await engine.undoApplyToLocal(winner!.id, result.undoRef!)).ok).toBe(true);
    expect(engine.listThreadGroups()[0]!.winnerSessionId).toBeUndefined();
    await expect(engine.keepCandidate(group.id, "sess_not_here")).rejects.toThrow(/not part of this comparison/);
  });

  it.skipIf(process.platform === "win32")("stops an action in a candidate's folder, and saves what it wrote on its way out", async () => {
    const { engine, project } = await open();
    engine.updateProject(project.id, { actions: [{ id: "dev", name: "Dev server", command: "trap 'sleep 0.4; echo late > late.txt; exit 0' TERM; echo ready; while :; do sleep 0.1; done" }] });
    const { group, sessionIds } = await engine.startBestOfN({ projectId: project.id, prompt: "Try it", candidates: [{ harnessId: "claude" }, { harnessId: "codex" }] });
    await settled(engine, sessionIds);
    const [winner, loser] = sessionIds.map((id) => engine.repos.getSession(id)!);
    writeFileSync(path.join(winner!.workingDirectory!, "kept.txt"), "kept\n");
    const run = engine.runProjectAction(project.id, "dev", loser!.id);
    await vi.waitFor(() => expect(run.output).toContain("ready"), { timeout: 5_000 });
    await engine.keepCandidate(group.id, winner!.id);
    expect(await engine.setAsideCandidates(group.id)).toEqual({ archived: [loser!.id], failed: [] });
    expect(run.status).toBe("stopped");
    expect(existsSync(loser!.workingDirectory!)).toBe(false);
    await engine.restoreSession(loser!.id);
    expect(readFileSync(path.join(loser!.workingDirectory!, "late.txt"), "utf8")).toBe("late\n");
  });

  it("sets the others aside with their work saved, and restoring one brings its worktree back", async () => {
    const { engine, project, git } = await open();
    const { group, sessionIds } = await engine.startBestOfN({ projectId: project.id, prompt: "Try it", candidates: [{ harnessId: "claude" }, { harnessId: "codex" }, { harnessId: "grok" }] });
    await settled(engine, sessionIds);
    const [winner, loser, other] = sessionIds.map((id) => engine.repos.getSession(id)!);
    await expect(engine.setAsideCandidates(group.id)).rejects.toThrow(/Keep one candidate first/);
    writeFileSync(path.join(winner!.workingDirectory!, "kept.txt"), "kept\n");
    writeFileSync(path.join(loser!.workingDirectory!, "README.md"), "changed by the loser\n");
    writeFileSync(path.join(loser!.workingDirectory!, "untracked.txt"), "new file\n");
    await engine.keepCandidate(group.id, winner!.id);

    const { archived, failed } = await engine.setAsideCandidates(group.id);
    expect(failed).toEqual([]);
    expect(archived.sort()).toEqual([loser!.id, other!.id].sort());
    expect(existsSync(loser!.workingDirectory!)).toBe(false);
    expect(engine.repos.getSession(loser!.id)?.state).toBe("archived");
    expect(engine.repos.getSession(winner!.id)?.state).toBe("active");
    expect(git("branch", "--list", loser!.worktreeBranch!).trim()).not.toBe("");
    const aside = await engine.compareThreadGroup(group.id);
    expect(aside.candidates.map((candidate) => [candidate.archived, candidate.worktree])).toEqual([[false, "present"], [true, "set-aside"], [true, "set-aside"]]);

    const restored = await engine.restoreSession(loser!.id);
    expect(restored.state).toBe("active");
    expect(readFileSync(path.join(loser!.workingDirectory!, "README.md"), "utf8")).toBe("changed by the loser\n");
    expect(readFileSync(path.join(loser!.workingDirectory!, "untracked.txt"), "utf8")).toBe("new file\n");
    expect((await engine.compareThreadGroup(group.id)).candidates[1]).toMatchObject({ archived: false, worktree: "present", diff: { added: 2 } });
  });
});
