import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { GitRefName } from "@capsule/shared";
import { createWorktree, rebaseFreshWorktree, removeWorktree, restoreWorktree, setAsideWorktree } from "./worktrees.js";
import { setGitTrust } from "./git-trust.js";

// These repositories have hooks or filters of their own, in projects the person trusts. git-trust.test.ts covers the others.
setGitTrust({ isTrusted: () => true });

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) for (const made of [root, `${root}-thread`, `${root}-other`]) fs.rmSync(made, { recursive: true, force: true });
});

function git(cwd: string, ...args: string[]) {
  return execFileSync("git", args, { cwd, encoding: "utf8" });
}

describe("Git worktrees", () => {
  it("creates an isolated branch and removes it only while clean", async () => {
    const { root, destination } = await threadWorktree();
    expect(fs.readFileSync(path.join(destination, "README.md"), "utf8")).toBe("base\n");

    fs.writeFileSync(path.join(destination, "README.md"), "changed\n");
    expect((await removeWorktree(root, destination)).ok).toBe(false);
    expect(fs.existsSync(destination)).toBe(true);

    git(destination, "restore", "README.md");
    expect((await removeWorktree(root, destination)).ok).toBe(true);
    expect(fs.existsSync(destination)).toBe(false);
  });

  it("copies the ignored files a project names, but never one the branch would commit, replace or send elsewhere", async () => {
    const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "capsule-worktree-")));
    const outside = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "capsule-outside-")));
    roots.push(root, outside);
    const write = (file: string, text: string) => { fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true }); fs.writeFileSync(path.join(root, file), text); };
    git(root, "init", "-q", "-b", "main");
    git(root, "config", "user.email", "capsule@example.test");
    git(root, "config", "user.name", "Capsule Test");
    write(".gitignore", ".env*\nlocal/\n");
    write(".worktreeinclude", ".env*\nlocal/\nnotes.txt\n");
    fs.symlinkSync(outside, path.join(root, "linked"));
    write("data", "a file on the branch");
    git(root, "add", ".");
    git(root, "commit", "-qm", "initial");
    for (const name of ["linked", "data"]) fs.unlinkSync(path.join(root, name));
    for (const file of [".env", "app/.env.local", "local/data.txt", "linked/.env", "data/deep/.env", "notes.txt"]) write(file, file);
    const destination = `${root}-thread`;
    expect((await createWorktree(root, destination, "capsule/thread")).note).toBeUndefined();
    const has = (file: string) => fs.existsSync(path.join(destination, file));
    expect([".env", "app/.env.local", "local/data.txt"].map(has)).toEqual([true, true, true]);
    expect([has("notes.txt"), fs.readdirSync(outside)]).toEqual([false, []]);
    expect(git(destination, "status", "--porcelain")).toBe("");
  });

  async function threadWorktree() {
    const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "capsule-worktree-")));
    roots.push(root);
    git(root, "init", "-q", "-b", "main");
    git(root, "config", "user.email", "capsule@example.test");
    git(root, "config", "user.name", "Capsule Test");
    fs.writeFileSync(path.join(root, "README.md"), "base\n");
    git(root, "add", ".");
    git(root, "commit", "-qm", "initial");
    const destination = `${root}-thread`;
    expect((await createWorktree(root, destination, "capsule/thread")).ok).toBe(true);
    return { root, destination, ref: "refs/capsule/test/set-aside" };
  }

  it("keeps a worktree whose new files the user's Git config hides", async () => {
    const { root, destination } = await threadWorktree();
    git(root, "config", "status.showUntrackedFiles", "no");
    fs.writeFileSync(path.join(destination, "new.txt"), "work\n");
    expect((await removeWorktree(root, destination)).ok).toBe(false);
    expect(fs.existsSync(path.join(destination, "new.txt"))).toBe(true);
  });

  it("keeps a worktree with commits on no branch", async () => {
    const { root, destination } = await threadWorktree();
    git(destination, "checkout", "-q", "--detach");
    git(destination, "commit", "-q", "--allow-empty", "-m", "loose");
    const result = await removeWorktree(root, destination);
    expect(result).toMatchObject({ ok: false, detail: expect.stringContaining("on no branch") });
    expect(fs.existsSync(destination)).toBe(true);
  });

  it("refuses to set aside a nested repository it cannot save", async () => {
    const { root, destination, ref } = await threadWorktree();
    const nested = path.join(destination, "vendor");
    fs.mkdirSync(nested);
    git(nested, "init", "-q");
    git(nested, "-c", "user.email=a@example.test", "-c", "user.name=A", "commit", "-q", "--allow-empty", "-m", "inner");
    const result = await setAsideWorktree(root, destination, ref);
    expect(result).toMatchObject({ ok: false, detail: expect.stringContaining("vendor") });
    expect(fs.existsSync(path.join(nested, ".git"))).toBe(true);
  });

  it("refuses to set aside a repository that has no commits yet", async () => {
    const { root, destination, ref } = await threadWorktree();
    fs.mkdirSync(path.join(destination, "fresh"));
    git(path.join(destination, "fresh"), "init", "-q");
    fs.writeFileSync(path.join(destination, "fresh", "a.txt"), "work\n");
    expect(await setAsideWorktree(root, destination, ref)).toMatchObject({ ok: false, detail: expect.stringContaining("fresh") });
    expect(fs.existsSync(path.join(destination, "fresh", "a.txt"))).toBe(true);
  });

  it("keeps detached commits and an earlier snapshot reachable when setting aside", async () => {
    const { root, destination, ref } = await threadWorktree();
    git(destination, "checkout", "-q", "--detach");
    git(destination, "commit", "-q", "--allow-empty", "-m", "loose");
    const loose = git(destination, "rev-parse", "HEAD").trim();
    git(root, "update-ref", ref, "HEAD");
    fs.writeFileSync(path.join(destination, "new.txt"), "work\n");
    expect((await setAsideWorktree(root, destination, ref)).ok).toBe(true);
    expect(git(root, "rev-parse", `${ref}^`).trim()).toBe(loose);
    expect(git(root, "for-each-ref", "--format=%(refname)", "refs/capsule/test").trim().split("\n")).toHaveLength(2);
    const restored = await restoreWorktree(root, destination, "capsule/thread", ref);
    expect(restored.ok).toBe(true);
    expect(fs.readFileSync(path.join(destination, "new.txt"), "utf8")).toBe("work\n");
    expect(git(root, "merge-base", "--is-ancestor", loose, /kept at (\S+)\.$/.exec(restored.detail)![1]!)).toBe("");
  });

  it("brings back a file that was staged although ignored", async () => {
    const { root, destination, ref } = await threadWorktree();
    fs.writeFileSync(path.join(destination, ".gitignore"), "*.key\n");
    fs.writeFileSync(path.join(destination, "x.key"), "work\n");
    git(destination, "add", "-f", "x.key");
    expect((await setAsideWorktree(root, destination, ref)).ok).toBe(true);
    expect((await restoreWorktree(root, destination, "capsule/thread", ref)).ok).toBe(true);
    expect(fs.readFileSync(path.join(destination, "x.key"), "utf8")).toBe("work\n");
  });

  it("does not take a failing post-checkout hook for a failed or a finished restore", async () => {
    const { root, destination, ref } = await threadWorktree();
    fs.writeFileSync(path.join(destination, "new.txt"), "work\n");
    expect((await setAsideWorktree(root, destination, ref)).ok).toBe(true);
    fs.mkdirSync(path.join(root, ".git", "hooks"), { recursive: true });
    fs.writeFileSync(path.join(root, ".git", "hooks", "post-checkout"), "#!/bin/sh\nexit 2\n", { mode: 0o755 });
    expect(await restoreWorktree(root, destination, "capsule/thread", ref)).toMatchObject({ ok: true });
    expect(fs.readFileSync(path.join(destination, "new.txt"), "utf8")).toBe("work\n");
    const other = `${root}-other`;
    expect((await createWorktree(root, other, "capsule/other")).ok).toBe(true);
    expect(git(other, "status", "--porcelain")).toBe("");
  });

  it("finishes an interrupted restore only where nothing would be replaced", async () => {
    const { root, destination, ref } = await threadWorktree();
    fs.writeFileSync(path.join(destination, "new.txt"), "work\n");
    expect((await setAsideWorktree(root, destination, ref)).ok).toBe(true);
    git(root, "worktree", "add", "-q", destination, "capsule/thread");
    fs.writeFileSync(path.join(destination, "mine.txt"), "mine\n");
    expect(await restoreWorktree(root, destination, "capsule/thread", ref)).toMatchObject({ ok: false, detail: expect.stringContaining(ref) });
    fs.rmSync(path.join(destination, "mine.txt"));
    expect((await restoreWorktree(root, destination, "capsule/thread", ref)).ok).toBe(true);
    expect(fs.readFileSync(path.join(destination, "new.txt"), "utf8")).toBe("work\n");
  });

  it("carries saved files onto commits the branch gained, and keeps both when they conflict", { timeout: 20_000 }, async () => {
    for (const conflict of [false, true]) {
      const { root, destination, ref } = await threadWorktree();
      fs.writeFileSync(path.join(destination, conflict ? "README.md" : "new.txt"), "work\n");
      expect((await setAsideWorktree(root, destination, ref)).ok).toBe(true);
      git(root, "checkout", "-q", "capsule/thread");
      fs.writeFileSync(path.join(root, "README.md"), "newer\n");
      git(root, "commit", "-qam", "newer");
      git(root, "checkout", "-q", "main");
      const restored = await restoreWorktree(root, destination, "capsule/thread", ref);
      expect(restored.ok).toBe(true);
      expect(fs.readFileSync(path.join(destination, "README.md"), "utf8")).toBe("newer\n");
      if (conflict) expect(git(root, "show", `${/kept at (\S+)\.$/.exec(restored.detail)![1]}:README.md`)).toBe("work\n");
      else expect(git(destination, "status", "--porcelain")).toBe("?? new.txt\n");
    }
  });

  it("never moves another branch when the worktree switched to it", async () => {
    const { root, destination } = await threadWorktree();
    git(destination, "checkout", "-qb", "feature");
    git(destination, "commit", "-q", "--allow-empty", "-m", "local only");
    const tip = git(root, "rev-parse", "feature");
    expect((await rebaseFreshWorktree(root, destination, "capsule/thread", "main" as GitRefName)).ok).toBe(false);
    expect(git(root, "rev-parse", "feature")).toBe(tip);
  });
});
