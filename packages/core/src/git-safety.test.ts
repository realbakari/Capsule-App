import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { Run } from "@capsule/shared";
import { createRunRecord } from "@capsule/runs";
import { CapsuleEngine } from "./engine.js";

const cleanup: Array<() => Promise<void> | void> = [];
afterEach(async () => { for (const step of cleanup.splice(0).reverse()) await step(); });

async function setup(folder = "") {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), "capsule-git-safety-")));
  cleanup.push(() => rmSync(root, { recursive: true, force: true }));
  const work = path.join(root, "work");
  const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: "pipe" }).trim();
  git(root, "init", "-q", "-b", "main", work);
  git(work, "config", "user.email", "fixture@example.test");
  git(work, "config", "user.name", "Capsule Test");
  mkdirSync(path.join(work, "apps/web"), { recursive: true });
  writeFileSync(path.join(work, "README.md"), "initial\n");
  writeFileSync(path.join(work, "apps/web/index.ts"), "export {}\n");
  writeFileSync(path.join(work, ".gitignore"), ".env\n");
  git(work, "add", "."); git(work, "commit", "-qm", "initial"); git(work, "branch", "other");
  const trash = path.join(root, "trash");
  mkdirSync(trash);
  const removing: string[] = [];
  const engine = new CapsuleEngine({ databasePath: ":memory:", userDataDir: path.join(root, "profile"), autoConnect: false,
    onWorktreeRemoving: (folder) => removing.push(folder),
    moveToTrash: async (item) => renameSync(item, path.join(trash, path.basename(item))) });
  await engine.start();
  cleanup.push(() => engine.stop());
  const project = engine.createProject({ name: "Fixture", workingDirectory: path.join(work, folder) });
  const work_ = (sessionId: string, cwd: string): Run => {
    const run: Run = { ...createRunRecord({ projectId: project.id, sessionId, agentId: "codex", prompt: "x" }), status: "running", workingDirectory: cwd };
    engine.repos.insertRun(run);
    return run;
  };
  return { engine, project, work, git, trash, removing, running: work_ };
}

describe("changing the branch of a folder in use", () => {
  it("refuses while another conversation works there, and names it", async () => {
    const { engine, project, work, git, running } = await setup();
    const busy = await engine.createSession({ projectId: project.id, title: "Fix the login" });
    const run = running(busy.id, work);
    for (const change of [() => engine.checkoutBranch(project.id, "other"), () => engine.gitPull(project.id), () => engine.gitOperation(project.id, "abort")]) {
      await expect(change()).rejects.toThrow("“Fix the login” is still working in this folder");
    }
    expect(git(work, "branch", "--show-current")).toBe("main");
    engine.repos.updateRun({ ...run, status: "completed" });
    expect((await engine.checkoutBranch(project.id, "other")).branch).toBe("other");
  });

  it("refuses for a project elsewhere in the same checkout, and not for a worktree", async () => {
    const { engine, project, work, running } = await setup("apps/web");
    const isolated = await engine.createSession({ projectId: project.id, title: "Apart", workspaceMode: "worktree" });
    running(isolated.id, isolated.workingDirectory!);
    expect((await engine.checkoutBranch(project.id, "other")).branch).toBe("other");
    const shared = await engine.createSession({ projectId: project.id, title: "Whole repository" });
    running(shared.id, work);
    await expect(engine.checkoutBranch(project.id, "main")).rejects.toThrow("“Whole repository”");
  });

  it("refuses while an action runs there, and works once it stops", async () => {
    const { engine, project } = await setup();
    engine.updateProject(project.id, { actions: [{ id: "dev", name: "Dev server", command: process.platform === "win32" ? "Start-Sleep 30" : "sleep 30" }] });
    engine.runProjectAction(project.id, "dev");
    await expect(engine.checkoutBranch(project.id, "other")).rejects.toThrow("The action “Dev server” is still running");
    engine.stopProjectAction(project.id, "dev");
    await expect.poll(() => engine.listProjectActionRuns(project.id)[0]?.status, { timeout: 5000 }).toBe("stopped");
    expect((await engine.checkoutBranch(project.id, "other")).branch).toBe("other");
  });

  it("changes nothing in a folder that is being restored", async () => {
    const { engine, project, work } = await setup();
    writeFileSync(path.join(work, "README.md"), "edited\n");
    const release = (engine as unknown as { folderActivity: { restore(cwd: string): () => void } }).folderActivity.restore(work);
    try {
      for (const change of [() => engine.checkoutBranch(project.id, "other"), () => engine.gitDiscard(project.id, "README.md"), () => engine.gitCreateBranch(project.id, "new")]) {
        await expect(change()).rejects.toThrow("being restored");
      }
    } finally { release(); }
    expect(readFileSync(path.join(work, "README.md"), "utf8")).toBe("edited\n");
  });
});

describe("a worktree conversation in a project subfolder", () => {
  it("works in that subfolder, and is removed whole", async () => {
    const { engine, project } = await setup("apps/web");
    const session = await engine.createSession({ projectId: project.id, title: "Web", workspaceMode: "worktree" });
    expect(session.workingDirectory!.endsWith(path.join(project.id, session.id, "apps", "web"))).toBe(true);
    expect(existsSync(path.join(session.workingDirectory!, "index.ts"))).toBe(true);
    const top = path.dirname(path.dirname(session.workingDirectory!));
    await engine.deleteSession(session.id);
    expect(existsSync(top)).toBe(false);
  });

  it("still removes and pauses one stored with the worktree's top as its folder", async () => {
    const { engine, project } = await setup("apps/web");
    const session = await engine.createSession({ projectId: project.id, title: "Older", workspaceMode: "worktree" });
    const top = path.dirname(path.dirname(session.workingDirectory!));
    engine.repos.updateSession({ ...session, workingDirectory: top });
    await engine.pauseSession(session.id);
    expect((await engine.resumeSession(session.id)).session.paused).toBeUndefined();
    await engine.deleteSession(session.id);
    expect(existsSync(top)).toBe(false);
  });

  it("brings back a paused worktree that was removed, with the conversation in its subfolder", async () => {
    const { engine, project, work, git } = await setup("apps/web");
    const session = await engine.createSession({ projectId: project.id, title: "Paused", workspaceMode: "worktree" });
    writeFileSync(path.join(session.workingDirectory!, "index.ts"), "export const a = 1\n");
    await engine.pauseSession(session.id);
    git(work, "worktree", "remove", "--force", path.dirname(path.dirname(session.workingDirectory!)));
    await engine.resumeSession(session.id);
    expect(readFileSync(path.join(session.workingDirectory!, "index.ts"), "utf8")).toBe("export const a = 1\n");
  });

  it("applies to the project's own subfolder, and undoes it", async () => {
    const { engine, project, work } = await setup("apps/web");
    const session = await engine.createSession({ projectId: project.id, title: "Apply", workspaceMode: "worktree" });
    writeFileSync(path.join(session.workingDirectory!, "index.ts"), "export const a = 1\n");
    writeFileSync(path.join(session.workingDirectory!, "../../README.md"), "outside the project\n");
    const applied = await engine.applyWorktreeToLocal(session.id);
    expect(applied).toMatchObject({ applied: true });
    expect(applied.files.map((file) => typeof file === "string" ? file : (file as { path: string }).path).sort()).toEqual(["README.md", "apps/web/index.ts"]);
    expect(readFileSync(path.join(work, "apps/web/index.ts"), "utf8")).toBe("export const a = 1\n");
    const { lastApply } = await engine.worktreeApplyStatus(session.id);
    expect(await engine.undoApplyToLocal(session.id, lastApply!.undoRef)).toMatchObject({ ok: true });
    expect(readFileSync(path.join(work, "apps/web/index.ts"), "utf8")).toBe("export {}\n");
  });
});

describe("deleting a worktree conversation", () => {
  it("says beforehand what stays, and afterwards where it is", async () => {
    const { engine, project } = await setup();
    const session = await engine.createSession({ projectId: project.id, title: "Unfinished", workspaceMode: "worktree" });
    writeFileSync(path.join(session.workingDirectory!, "README.md"), "work\n");
    expect(await engine.inspectSessionRemoval(session.id)).toMatchObject({ path: session.workingDirectory, uncommitted: ["README.md"], keeps: expect.any(String) });
    expect(await engine.deleteSession(session.id)).toEqual({ kept: { path: session.workingDirectory, reason: "It has 1 uncommitted file." } });
    expect(readFileSync(path.join(session.workingDirectory!, "README.md"), "utf8")).toBe("work\n");
  });

  it("moves ignored files to the Trash, and stops terminals only when the folder goes", async () => {
    const { engine, project, trash, removing } = await setup();
    const session = await engine.createSession({ projectId: project.id, title: "Done", workspaceMode: "worktree" });
    writeFileSync(path.join(session.workingDirectory!, ".env"), "TOKEN=x\n");
    expect(await engine.inspectSessionRemoval(session.id)).toMatchObject({ localFiles: [".env"] });
    expect(await engine.deleteSession(session.id)).toEqual({ localFiles: { count: 1 } });
    expect(removing).toEqual([session.workingDirectory]);
    expect(existsSync(session.workingDirectory!)).toBe(false);
    expect(execFileSync("ls", ["-A", path.join(trash, execFileSync("ls", [trash], { encoding: "utf8" }).trim())], { encoding: "utf8" }).trim()).toBe(".env");
  });

  it("says nothing about a conversation in the project folder, or one whose worktree is shared", async () => {
    const { engine, project, removing } = await setup();
    const local = await engine.createSession({ projectId: project.id, title: "Local" });
    expect(await engine.inspectSessionRemoval(local.id)).toBeUndefined();
    const first = await engine.createSession({ projectId: project.id, title: "First", workspaceMode: "worktree" });
    const second = await engine.createSession({ projectId: project.id, title: "Second" });
    engine.repos.updateSession({ ...second, workspaceMode: "worktree", workingDirectory: first.workingDirectory });
    expect(await engine.inspectSessionRemoval(first.id)).toMatchObject({ keeps: "“Second” uses it too." });
    await engine.deleteSession(first.id);
    expect(removing).toEqual([]);
    expect(existsSync(first.workingDirectory!)).toBe(true);
  });
});

it("takes a staged file back out of the next commit", async () => {
  const { engine, project, work, git } = await setup();
  writeFileSync(path.join(work, "logo.bin"), Buffer.from([0, 1]));
  git(work, "add", "logo.bin");
  expect((await engine.gitUnstage(project.id, "logo.bin")).files).toMatchObject([{ path: "logo.bin", code: "??" }]);
});

describe("what still runs in a worktree that goes", () => {
  const server = process.platform === "win32" ? "Start-Sleep 30" : "trap 'sleep 0.6; echo late > late.txt; exit 0' TERM; echo ready; while :; do sleep 0.1; done";

  it("is stopped and has ended before the folder is removed", async () => {
    const { engine, project } = await setup();
    engine.updateProject(project.id, { actions: [{ id: "dev", name: "Dev server", command: server }] });
    const session = await engine.createSession({ projectId: project.id, title: "Apart", workspaceMode: "worktree" });
    const run = engine.runProjectAction(project.id, "dev", session.id);
    await expect.poll(() => run.output, { timeout: 5000 }).toContain("ready");
    const outcome = await engine.deleteSession(session.id);
    expect(run.status).toBe("stopped");
    // It wrote a file on its way out. That is found, not deleted with the folder.
    expect(outcome.kept?.reason).toMatch(/uncommitted|not committed|changes/i);
    expect(existsSync(path.join(session.workingDirectory!, "late.txt"))).toBe(true);
  });
});
