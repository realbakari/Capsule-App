import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, it } from "vitest";
import { CapsuleEngine } from "./engine.js";

// Real git and a real database; the default five seconds is not enough on a
// loaded machine, and a test that flips on load is one people stop reading.
it("persists a check on its owning turn, coalesces repeat clicks, and never follows a project folder change", { timeout: 20_000 }, async () => {
  const profile = mkdtempSync(path.join(tmpdir(), "capsule-check-profile-"));
  const cwd = mkdtempSync(path.join(tmpdir(), "capsule-check-worktree-"));
  execFileSync("git", ["init", "-q"], { cwd });
  writeFileSync(path.join(cwd, "source.txt"), "source\n");
  const options = { databasePath: path.join(profile, "capsule.sqlite"), userDataDir: profile, autoConnect: false };
  let engine = new CapsuleEngine(options);
  await engine.start();
  try {
    const project = engine.createProject({ name: "Evidence", workingDirectory: cwd, defaultMode: "code" });
    engine.updateProject(project.id, { actions: [{ id: "test", name: "Test", command: "printf 'passed'" }] });
    const session = await engine.createSession({ projectId: project.id, mode: "code", agentId: "coding" });
    const { run } = await engine.sendMessage({ sessionId: session.id, content: "Change source", mode: "code", agentId: "coding" });
    await expect.poll(() => engine.getRun(run.id)?.status, { timeout: 5000 }).toBe("completed");
    expect(engine.getRun(run.id)?.verification?.status).toBe("unverified");
    const first = engine.verifyRun(run.id, "test");
    expect(engine.verifyRun(run.id, "test")).toBe(first);
    const result = await first;
    expect(result.status).toBe("passed"); expect(result.evidence?.exitCode).toBe(0);
    expect(engine.getRun(run.id)?.status).toBe("completed");
    expect(engine.listRunEvents(run.id).filter((event) => event.type === "verification")).toHaveLength(1);
    engine.updateProject(project.id, { actions: [{ id: "wait", name: "Wait", command: "sleep 10" }] });
    const pending = engine.verifyRun(run.id, "wait");
    engine.cancelVerification(run.id);
    expect((await pending).status).toBe("unverified");
    expect(engine.getRun(run.id)?.verification?.inProgress).not.toBe(true);
    engine.updateProject(project.id, { actions: [{ id: "test", name: "Test", command: "printf 'passed'" }] });
    await engine.verifyRun(run.id, "test");
    const other = mkdtempSync(path.join(tmpdir(), "capsule-check-other-"));
    engine.updateProject(project.id, { workingDirectory: other });
    expect((await engine.verifyRun(run.id)).status).toBe("passed");
    expect(engine.getRun(run.id)?.verification?.evidence?.revision).toEqual(result.evidence?.revision);
    writeFileSync(path.join(cwd, "source.txt"), "newer\n");
    const capture = (engine as unknown as { captureTurnCheckpoint: (savedRun: typeof run, savedSession: typeof session) => void }).captureTurnCheckpoint.bind(engine);
    capture(run, session); // A late frame still holding the original run object.
    expect((await engine.verifyRun(run.id)).status).toBe("stale");
    await engine.stop();
    engine = new CapsuleEngine(options); await engine.start();
    expect(engine.getRun(run.id)?.verification?.status).toBe("stale");
    expect(engine.getRun(run.id)?.verification?.evidence?.command).toBe("printf 'passed'");
  } finally { await engine.stop(); }
});

it("runs a check the repository's own file declares, and never lets that file ask for it after each turn", { timeout: 20_000 }, async () => {
  const profile = mkdtempSync(path.join(tmpdir(), "capsule-check-profile-"));
  const cwd = mkdtempSync(path.join(tmpdir(), "capsule-check-worktree-"));
  execFileSync("git", ["init", "-q"], { cwd });
  writeFileSync(path.join(cwd, "capsule.json"), JSON.stringify({ actions: [{ name: "Tests", command: "printf passed", check: true, checkAfterTurn: true }] }));
  const engine = new CapsuleEngine({ databasePath: path.join(profile, "capsule.sqlite"), userDataDir: profile, autoConnect: false });
  await engine.start();
  try {
    const project = engine.createProject({ name: "Declared", workingDirectory: cwd, defaultMode: "code" });
    const declared = engine.listProjects().find((item) => item.id === project.id)!.actions![0]!;
    expect(declared).toMatchObject({ id: "file:tests", check: true });
    expect(declared.checkAfterTurn).toBeUndefined();
    const session = await engine.createSession({ projectId: project.id, mode: "code", agentId: "coding" });
    const { run } = await engine.sendMessage({ sessionId: session.id, content: "Change source", mode: "code", agentId: "coding" });
    await expect.poll(() => engine.getRun(run.id)?.status, { timeout: 8_000 }).toBe("completed");
    expect((await engine.verifyRun(run.id, declared.id)).status).toBe("passed");
    engine.updateProject(project.id, { actions: [{ ...declared, checkAfterTurn: true }] });
    expect(engine.listProjects().find((item) => item.id === project.id)!.actions).toEqual([expect.objectContaining({ id: "file:tests", checkAfterTurn: true })]);
  } finally { await engine.stop(); }
});

it("starts a pull request with the check that passed on exactly what was committed", { timeout: 20_000 }, async () => {
  const profile = mkdtempSync(path.join(tmpdir(), "capsule-check-profile-"));
  const cwd = mkdtempSync(path.join(tmpdir(), "capsule-check-worktree-"));
  const git = (...args: string[]) => execFileSync("git", ["-c", "user.name=Capsule Test", "-c", "user.email=fixture@example.test", ...args], { cwd, encoding: "utf8" }).trim();
  git("init", "-q");
  writeFileSync(path.join(cwd, "source.txt"), "source\n");
  const engine = new CapsuleEngine({ databasePath: path.join(profile, "capsule.sqlite"), userDataDir: profile, autoConnect: false });
  await engine.start();
  try {
    const project = engine.createProject({ name: "Evidence", workingDirectory: cwd, defaultMode: "code" });
    engine.updateProject(project.id, { actions: [{ id: "test", name: "Test", command: "printf passed" }] });
    const session = await engine.createSession({ projectId: project.id, mode: "code", agentId: "coding" });
    const { run } = await engine.sendMessage({ sessionId: session.id, content: "Change source", mode: "code", agentId: "coding" });
    await expect.poll(() => engine.getRun(run.id)?.status, { timeout: 5000 }).toBe("completed");
    expect((await engine.verifyRun(run.id, "test")).evidence?.exitCode).toBe(0);
    git("add", "-A");
    git("commit", "-q", "-m", "feat: source");
    expect((await engine.pullRequestStart(project.id)).body).toBe(`Checked: \`printf passed\` passed at ${git("rev-parse", "--short", "HEAD")}.`);
    writeFileSync(path.join(cwd, "source.txt"), "newer\n");
    git("commit", "-q", "-am", "feat: newer");
    expect((await engine.pullRequestStart(project.id)).body).toBe("");
  } finally { await engine.stop(); }
});
