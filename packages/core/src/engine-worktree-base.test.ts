import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, it, vi } from "vitest";
import { parseGitRefName } from "@capsule/shared";
import { CapsuleEngine } from "./engine.js";

function git(cwd: string, ...args: string[]) {
  return execFileSync("git", ["-c", "user.name=Capsule Test", "-c", "user.email=fixture@example.test", ...args], { cwd, encoding: "utf8" }).trim();
}

function commitFile(cwd: string, file: string, text: string) {
  writeFileSync(path.join(cwd, file), text);
  git(cwd, "add", file);
  git(cwd, "commit", "-qm", file);
}

it("starts worktree threads from the project's base and from a pull request", { timeout: 60_000 }, async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "capsule-pr-thread-"));
  const origin = path.join(dir, "origin.git");
  const seed = path.join(dir, "seed");
  git(dir, "init", "--bare", "-b", "main", origin);
  git(dir, "init", "-b", "main", seed);
  git(seed, "config", "user.email", "fixture@example.test");
  git(seed, "config", "user.name", "Capsule Test");
  commitFile(seed, "README.md", "base\n");
  git(seed, "remote", "add", "origin", origin);
  git(seed, "push", "-q", "origin", "main");
  git(seed, "switch", "-qc", "release");
  commitFile(seed, "RELEASE.md", "release\n");
  git(seed, "push", "-q", "origin", "release");
  git(seed, "switch", "-qc", "contributor", "main");
  commitFile(seed, "pr.txt", "pull request\n");
  git(seed, "push", "-q", "origin", "HEAD:refs/pull/1/head");
  const clone = path.join(dir, "clone");
  git(dir, "clone", "-q", origin, clone);

  const engine = new CapsuleEngine({ databasePath: path.join(dir, "capsule.sqlite"), userDataDir: dir, autoConnect: false });
  await engine.start();
  try {
    const project = engine.createProject({ name: "Fixture", workingDirectory: clone });
    expect((await engine.listWorktreeBases(project.id)).defaultRef).toBe("origin/main");

    engine.updateProject(project.id, { defaultWorktreeBaseRef: "origin/release" });
    expect(engine.getProject(project.id)?.defaultWorktreeBaseRef).toBe("origin/release");
    expect(() => engine.updateProject(project.id, { defaultWorktreeBaseRef: "--evil" })).toThrow();
    const fromDefault = await engine.createSession({ projectId: project.id, title: "Don't lose release work", workspaceMode: "worktree" });
    expect(fromDefault.worktreeBranch).toContain("dont-lose-release-work-");
    expect(fromDefault.worktreeBaseRef).toBe("origin/release");
    expect(readFileSync(path.join(fromDefault.workingDirectory!, "RELEASE.md"), "utf8")).toBe("release\n");

    const moved = await engine.setSessionWorktreeBase(fromDefault.id, parseGitRefName("origin/main")!);
    expect(moved.worktreeBaseRef).toBe("origin/main");
    expect(engine.listSessions(project.id).find((item) => item.id === fromDefault.id)?.worktreeBaseRef).toBe("origin/main");

    const pr = { projectId: project.id, number: 1, title: "Add a file", url: "https://example.test/acme/app/pull/1" };
    const started = await engine.startPullRequestThread({ ...pr, headRefName: "contributor", target: "worktree" });
    expect(started.session.workspaceMode).toBe("worktree");
    expect(started.session.worktreeBranch).toBe("capsule/pr-1");
    expect(readFileSync(path.join(started.session.workingDirectory!, "pr.txt"), "utf8")).toBe("pull request\n");
    expect(started.draft).toContain("#1: Add a file");
    expect(started.draft).toContain(pr.url);
    expect(git(clone, "branch", "--show-current")).toBe("main");

    // Review measures a worktree from the branch it was started from.
    engine.updateProject(project.id, { defaultWorktreeBaseRef: "origin/release" });
    const release = await engine.createSession({ projectId: project.id, title: "More release work", workspaceMode: "worktree" });
    commitFile(release.workingDirectory!, "mine.txt", "mine\n");
    expect(await engine.gitReviewTargets(project.id, release.id)).toMatchObject({ base: "origin/release", commits: [{ subject: "mine.txt" }] });
    expect(await engine.gitScopedDiff(project.id, "branch", undefined, release.id)).toMatchObject({ base: "origin/release", patch: expect.not.stringContaining("RELEASE.md") });
    expect((await engine.gitReviewTargets(project.id, release.id, "origin/main")).base).toBe("origin/main");
    engine.updateProject(project.id, { defaultWorktreeBaseRef: "origin/main" });

    const again = await engine.startPullRequestThread({ ...pr, target: "worktree" });
    expect(again.session.worktreeBranch).toBe("capsule/pr-1-2");

    const local = await engine.startPullRequestThread({ ...pr, target: "local" });
    expect(local.session.workspaceMode).toBe("local");
    expect(git(clone, "branch", "--show-current")).toBe("capsule/pr-1-3");
    expect(readFileSync(path.join(clone, "pr.txt"), "utf8")).toBe("pull request\n");

    // Someone else's code starts with the stricter of the project's permission and the person's own.
    mkdirSync(path.join(clone, ".capsule"));
    const permission = async (own: "strict" | "approve-all", projects: "strict" | "approve-all") => {
      writeFileSync(path.join(clone, ".capsule", "settings.json"), JSON.stringify({ defaultPermission: projects }));
      await engine.updateSettings({ defaultPermission: own });
      engine.reloadConfig();
      return (await engine.startPullRequestThread({ ...pr, target: "worktree" })).session.permissionProfile;
    };
    expect(await permission("approve-all", "strict")).toBe("strict");
    expect(await permission("strict", "approve-all")).toBe("strict");

    await expect(engine.startPullRequestThread({ ...pr, number: 404, target: "worktree" })).rejects.toThrow(/#404/);
  } finally {
    await engine.stop();
  }
});

it.skipIf(process.platform === "win32")("gives a stranger's pull request no private files, no hook and no setup", { timeout: 60_000 }, async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "capsule-pr-stranger-"));
  const origin = path.join(dir, "origin.git"), clone = path.join(dir, "clone");
  git(dir, "init", "--bare", "-b", "main", origin);
  git(dir, "clone", "-q", origin, clone);
  git(clone, "switch", "-qc", "main");
  commitFile(clone, ".gitignore", ".env.local\n");
  git(clone, "push", "-q", "-u", "origin", "main");
  // Pull request 1 is a branch of this repository. 2 is a commit from somewhere else.
  git(clone, "switch", "-qc", "ours"); commitFile(clone, "ours.txt", "ours\n");
  git(clone, "push", "-q", "origin", "ours", "HEAD:refs/pull/1/head");
  git(clone, "switch", "-qc", "theirs", "main"); commitFile(clone, "theirs.txt", "theirs\n");
  git(clone, "push", "-q", "origin", "HEAD:refs/pull/2/head");
  git(clone, "switch", "-q", "main"); git(clone, "branch", "-qD", "ours", "theirs");
  writeFileSync(path.join(clone, ".env.local"), "KEY=private\n");
  writeFileSync(path.join(clone, ".worktreeinclude"), ".env.local\n");
  const hooked = path.join(dir, "hooked");
  writeFileSync(path.join(clone, ".git", "hooks", "post-checkout"), `#!/bin/sh\npwd >> '${hooked}'\n`, { mode: 0o755 });
  const engine = new CapsuleEngine({ databasePath: path.join(dir, "capsule.sqlite"), userDataDir: dir, autoConnect: false });
  await engine.start();
  try {
    const project = engine.createProject({ name: "Fixture", workingDirectory: clone });
    // The hook is one of the programs a yes has to name.
    const { pending } = (await engine.getConfigDiagnostics(project.id)).trust!;
    await engine.trustProject(project.id, true, pending.flatMap((item) => item.ids ?? []));
    engine.updateProject(project.id, { actions: [{ id: "setup", name: "Set up", command: "echo ready > set-up.txt", runOnWorktreeCreate: true }] });
    const open = async (number: number, headRefName: string) => {
      const { session, detail } = await engine.startPullRequestThread({ projectId: project.id, number, title: headRefName, url: `https://example.test/acme/app/pull/${number}`, headRefName, target: "worktree" });
      return { session, detail, has: (file: string) => existsSync(path.join(session.workingDirectory!, file)) };
    };
    const ours = await open(1, "ours");
    expect(ours.has(".env.local")).toBe(true);
    await vi.waitFor(() => expect(ours.has("set-up.txt")).toBe(true), { timeout: 10_000 });
    const before = readFileSync(hooked, "utf8");

    const theirs = await open(2, "theirs");
    expect(theirs.has("theirs.txt")).toBe(true);
    expect(theirs.has(".env.local")).toBe(false);
    expect(readFileSync(hooked, "utf8")).toBe(before);
    expect(engine.listProjectActionRuns(project.id, theirs.session.id)).toEqual([]);
    expect(theirs.detail).toContain("Read it before you run Set up.");
    // The person can still start it.
    engine.runProjectAction(project.id, "setup", theirs.session.id);
    await vi.waitFor(() => expect(theirs.has("set-up.txt")).toBe(true), { timeout: 10_000 });
  } finally {
    await engine.stop();
  }
});

it("pushes to the pull request when its branch is already here", { timeout: 60_000 }, async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "capsule-pr-branch-"));
  const origin = path.join(dir, "origin.git");
  const clone = path.join(dir, "clone");
  git(dir, "init", "--bare", "-b", "main", origin);
  git(dir, "clone", "-q", origin, clone);
  git(clone, "config", "user.email", "fixture@example.test");
  git(clone, "config", "user.name", "Capsule Test");
  git(clone, "switch", "-qc", "main");
  commitFile(clone, "README.md", "base\n");
  git(clone, "push", "-q", "-u", "origin", "main");
  for (const [name, number] of [["behind", 1], ["ahead", 2], ["held", 3]] as const) {
    git(clone, "switch", "-qc", name, "main");
    commitFile(clone, `${name}.txt`, "one\n");
    const first = git(clone, "rev-parse", "HEAD");
    commitFile(clone, `${name}-2.txt`, "two\n");
    git(clone, "push", "-q", "origin", name, `HEAD:refs/pull/${number}/head`);
    if (name === "behind") git(clone, "reset", "-q", "--hard", first);
    if (name === "ahead") commitFile(clone, "own.txt", "own\n");
  }
  const engine = new CapsuleEngine({ databasePath: path.join(dir, "capsule.sqlite"), userDataDir: dir, autoConnect: false });
  await engine.start();
  try {
    const project = engine.createProject({ name: "Fixture", workingDirectory: clone });
    const work = async (number: number, headRefName: string) => {
      const started = await engine.startPullRequestThread({ projectId: project.id, number, title: headRefName, url: `https://example.test/acme/app/pull/${number}`, headRefName, target: "worktree" });
      commitFile(started.session.workingDirectory!, `fix-${number}.txt`, "fix\n");
      const pushed = await engine.gitPush(project.id, started.session.id);
      return { ...started, pushed, reached: git(origin, "log", "-1", "--format=%s", headRefName) };
    };
    // Only behind the pull request: the branch itself is used, brought up to date.
    const behind = await work(1, "behind");
    expect([behind.session.worktreeBranch, behind.reached]).toEqual(["behind", "fix-1.txt"]);
    // It holds work of its own, which stays as it is; a second branch pushes to the same place.
    const own = git(clone, "rev-parse", "ahead");
    const ahead = await work(2, "ahead");
    expect([ahead.session.worktreeBranch, ahead.reached, git(clone, "rev-parse", "ahead")]).toEqual(["capsule/pr-2", "fix-2.txt", own]);
    expect(ahead.detail).toContain("Pushing updates the pull request");
    // Checked out in the project folder, where Git lets no second worktree have it.
    const held = await work(3, "held");
    expect([held.session.worktreeBranch, held.reached]).toEqual(["capsule/pr-3", "fix-3.txt"]);
    expect(git(origin, "branch", "--list", "capsule/*")).toBe("");
  } finally {
    await engine.stop();
  }
});
