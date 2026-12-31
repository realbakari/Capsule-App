import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cancellableGit, cancelGit, RepositoryQueue } from "./git-process.js";
import { captureCheckpoint } from "./checkpoints.js";
import { commitChanges, readGitStatus, stageFile } from "./git.js";
import { pullCurrentBranch, pushCurrentBranch } from "./git-sync.js";
import { setGitTrust } from "./git-trust.js";

// These repositories have hooks or filters of their own, in projects the person trusts. git-trust.test.ts covers the others.
setGitTrust({ isTrusted: () => true });

vi.setConfig({ testTimeout: 30_000 });
const roots: string[] = [];
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }); });

function repository() {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), "capsule-cancel-")));
  roots.push(root);
  const work = path.join(root, "work");
  const git = (...args: string[]) => execFileSync("git", args, { cwd: work, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  mkdirSync(work);
  git("init", "-q", "-b", "main"); git("config", "user.name", "Test"); git("config", "user.email", "test@example.test");
  writeFileSync(path.join(work, "app.txt"), "one\n");
  git("add", "."); git("commit", "-qm", "initial");
  /** A hook that starts a program of its own and waits, as a slow linter would. */
  const hook = (name: string, body = "sleep 60") => {
    const file = path.join(work, ".git", "hooks", name);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, `#!/bin/sh\n(${body}) &\necho $! > "${path.join(root, "pid")}"\nwait $!\n`);
    chmodSync(file, 0o755);
  };
  const started = () => expect.poll(() => existsSync(path.join(root, "pid")) && Number(readFileSync(path.join(root, "pid"), "utf8")), { timeout: 10_000 }).toBeGreaterThan(0);
  const alive = () => { try { process.kill(Number(readFileSync(path.join(root, "pid"), "utf8")), 0); return true; } catch { return false; } };
  return { root, work, git, hook, started, alive };
}

describe.skipIf(process.platform === "win32")("cancelling a Git action", () => {
  it("ends a commit stuck in a hook, with what the hook started, and keeps the changes", async () => {
    const { work, git, hook, started, alive } = repository();
    writeFileSync(path.join(work, "app.txt"), "two\n");
    writeFileSync(path.join(work, "new.txt"), "new\n");
    hook("pre-commit");
    const commit = cancellableGit(work, () => commitChanges(work, "Change", { paths: ["app.txt", "new.txt"] }));
    await started();
    expect(cancelGit(work)).toBe(true);
    expect(await commit).toEqual({ ok: false, detail: "Commit cancelled. Nothing was committed, and your changes are still here." });
    await expect.poll(alive).toBe(false);
    expect(git("log", "--format=%s")).toBe("initial");
    expect(git("status", "--porcelain")).toBe("M app.txt\n?? new.txt");
    expect(existsSync(path.join(work, ".git", "index.lock"))).toBe(false);
    expect(cancelGit(work)).toBe(false);
  });

  it("ends a hook that takes no notice of being asked to stop", async () => {
    const { work, hook, started, alive } = repository();
    writeFileSync(path.join(work, "app.txt"), "two\n");
    hook("pre-commit", "trap '' TERM; for _ in 1 2 3 4 5 6 7 8 9 10; do sleep 1; done");
    const commit = cancellableGit(work, () => commitChanges(work, "Change", { paths: ["app.txt"] }));
    await started();
    cancelGit(work);
    expect(await commit).toMatchObject({ ok: false });
    await expect.poll(alive).toBe(false);
  });

  it("says a commit was made when only the hook after it was stopped", async () => {
    const { work, git, hook, started } = repository();
    writeFileSync(path.join(work, "app.txt"), "two\n");
    hook("post-commit");
    const commit = cancellableGit(work, () => commitChanges(work, "Change", { paths: ["app.txt"] }));
    await started();
    cancelGit(work);
    expect(await commit).toMatchObject({ ok: true });
    expect(git("log", "-1", "--format=%s")).toBe("Change");
    expect(git("status", "--porcelain")).toBe("");
  });

  it("ends a push stuck in a hook and keeps the commits", async () => {
    const { root, work, git, hook, started, alive } = repository();
    const bare = path.join(root, "remote.git");
    git("init", "-q", "--bare", "-b", "main", bare); git("remote", "add", "origin", bare);
    hook("pre-push");
    const push = cancellableGit(work, () => pushCurrentBranch(work, { forceWithLease: false }));
    await started();
    expect(cancelGit(work)).toBe(true);
    expect(await push).toEqual({ ok: false, detail: "Push cancelled. Your commits are still here." });
    await expect.poll(alive).toBe(false);
    expect(execFileSync("git", ["for-each-ref"], { cwd: bare, encoding: "utf8" })).toBe("");
  });

  it("ends a pull while it waits for the remote, and changes nothing", async () => {
    const { root, work, git, started, alive } = repository();
    const bare = path.join(root, "remote.git");
    git("init", "-q", "--bare", "-b", "main", bare); git("remote", "add", "origin", bare); git("push", "-qu", "origin", "main");
    const ssh = path.join(root, "ssh");
    writeFileSync(ssh, `#!/bin/sh\necho $$ > "${path.join(root, "pid")}"\nexec sleep 60\n`); chmodSync(ssh, 0o755);
    git("remote", "set-url", "origin", "ssh://host.invalid/repo.git"); git("config", "core.sshCommand", ssh);
    const pull = cancellableGit(work, () => pullCurrentBranch(work, "ff-only"));
    await started();
    expect(cancelGit(work)).toBe(true);
    expect(await pull).toEqual({ ok: false, detail: "Pull cancelled. Nothing changed." });
    await expect.poll(alive).toBe(false);
  });

  it("stops one that is still waiting its turn before it starts", async () => {
    const { work, git, hook, started } = repository();
    writeFileSync(path.join(work, "app.txt"), "two\n");
    hook("pre-commit");
    git("add", ".");
    const first = commitChanges(work, "First", { staged: true });
    await started();
    const linked = path.join(path.dirname(work), "linked");
    git("worktree", "add", "-q", "-b", "side", linked);
    writeFileSync(path.join(linked, "app.txt"), "three\n");
    const second = cancellableGit(linked, () => commitChanges(linked, "Second", { paths: ["app.txt"] }));
    expect(cancelGit(work)).toBe(false);
    expect(cancelGit(linked)).toBe(true);
    process.kill(Number(readFileSync(path.join(path.dirname(work), "pid"), "utf8")));
    await first;
    expect(await second).toMatchObject({ ok: false, detail: expect.stringContaining("Commit cancelled") });
    expect(git("log", "--all", "--format=%s")).toBe("initial");
  });

  it("lets status be read while a hook runs, and nothing else change the repository", async () => {
    const { work, hook, started } = repository();
    writeFileSync(path.join(work, "app.txt"), "two\n");
    writeFileSync(path.join(work, "other.txt"), "x\n");
    hook("pre-commit");
    const commit = cancellableGit(work, () => commitChanges(work, "Change", { paths: ["app.txt"] }));
    await started();
    expect((await readGitStatus(work)).files.map((file) => file.path)).toContain("other.txt");
    let staged = false;
    const stage = stageFile(work, "other.txt").then(() => { staged = true; });
    await readGitStatus(work);
    expect(staged).toBe(false);
    cancelGit(work);
    await commit; await stage;
    expect((await readGitStatus(work)).files.find((file) => file.path === "other.txt")?.code).toBe("A ");
  });
});

describe("reads beside a long step", () => {
  const gate = () => { let open!: () => void; const promise = new Promise<void>((resolve) => { open = resolve; }); return { promise, open }; };

  it("go by only while the step allows it", async () => {
    const queue = new RepositoryQueue();
    const [early, slow, late] = [gate(), gate(), gate()];
    const order: string[] = [];
    const write = queue.run("a", async () => { await early.promise; await queue.letReadsBy(() => slow.promise); order.push("rest"); await late.promise; });
    const read = queue.run("a", async () => { order.push("read"); }, "status");
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(order).toEqual([]);
    early.open(); await read;
    expect(order).toEqual(["read"]);
    slow.open(); await new Promise((resolve) => setTimeout(resolve, 5));
    const after = queue.run("a", async () => { order.push("after"); }, "status");
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(order).toEqual(["read", "rest"]);
    late.open(); await write; await after;
    expect(order).toEqual(["read", "rest", "after"]);
  });

  it("finish before the next write starts, and never answer a read asked for after the step", async () => {
    const queue = new RepositoryQueue();
    const [slow, reading] = [gate(), gate()];
    const order: string[] = [];
    const write = queue.run("a", () => queue.letReadsBy(() => slow.promise));
    const read = queue.run("a", async () => { await reading.promise; order.push("read"); return "old"; }, "status");
    const next = queue.run("a", async () => { order.push("write"); });
    await new Promise((resolve) => setTimeout(resolve, 5));
    slow.open(); await write;
    const fresh = queue.run("a", async () => "new", "status");
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(order).toEqual([]);
    reading.open();
    expect(await read).toBe("old");
    await next;
    expect(order).toEqual(["read", "write"]);
    expect(await fresh).toBe("new");
  });

  it("let a snapshot of another worktree by, never one of the same worktree", async () => {
    const queue = new RepositoryQueue();
    const slow = gate();
    const order: string[] = [];
    const write = queue.run("a", () => queue.letReadsBy(() => slow.promise), undefined, { worktree: "one" });
    const same = queue.run("a", async () => { order.push("same"); }, undefined, { worktree: "one", snapshot: true });
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(order).toEqual([]);
    // The one ahead belongs to another worktree, and so does the step: neither can change these files.
    await queue.run("a", async () => { order.push("other"); }, undefined, { worktree: "two", snapshot: true });
    expect(order).toEqual(["other"]);
    const change = queue.run("a", async () => { order.push("change"); }, undefined, { worktree: "two" });
    const after = queue.run("a", async () => { order.push("after"); }, undefined, { worktree: "two", snapshot: true });
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(order).toEqual(["other"]);
    slow.open(); await Promise.all([write, same, change, after]);
    expect(order).toEqual(["other", "same", "change", "after"]);
  });

  it("save another worktree's files while a commit hook runs", async () => {
    const { root, work, git, hook, started } = repository();
    const other = path.join(root, "other");
    git("worktree", "add", "-q", "-b", "other", other);
    writeFileSync(path.join(work, "app.txt"), "two\n");
    writeFileSync(path.join(other, "app.txt"), "elsewhere\n");
    hook("pre-commit");
    const commit = cancellableGit(work, () => commitChanges(work, "Change", { paths: ["app.txt"] }));
    let committed = false;
    void commit.then(() => { committed = true; });
    await started();
    const saved = await captureCheckpoint(other, "refs/capsule/checkpoints/test");
    expect(saved.ok).toBe(true);
    expect(committed).toBe(false);
    cancelGit(work); await commit;
    expect(git("show", "refs/capsule/checkpoints/test:app.txt")).toBe("elsewhere");
  });
});
