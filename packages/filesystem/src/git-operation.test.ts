import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { checkoutBlocker } from "./apply-to-local.js";
import { changeGitOperation, readGitOperation } from "./git-operation.js";
import { commitChanges, readGitStatus, stageFile } from "./git.js";

const made: string[] = [];
afterEach(() => { for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true }); });

/** `feature` changes app.txt twice and `main` once, so joining them any way conflicts. */
function repository() {
  const dir = mkdtempSync(path.join(tmpdir(), "capsule-operation-"));
  made.push(dir);
  const git = (...args: string[]) => spawnSync("git", args, { cwd: dir, encoding: "utf8" }).stdout.trim();
  const write = (text: string, name = "app.txt") => writeFileSync(path.join(dir, name), text);
  git("init", "-q", "-b", "main"); git("config", "user.name", "Test"); git("config", "user.email", "test@example.test");
  write("base\n"); git("add", "."); git("commit", "-qm", "base");
  git("checkout", "-qb", "feature");
  write("feature one\n"); git("commit", "-qam", "one"); write("feature two\n"); git("commit", "-qam", "two");
  git("checkout", "-q", "main"); write("main\n"); git("commit", "-qam", "main");
  git("checkout", "-q", "feature");
  return { dir, git, write, read: () => readFileSync(path.join(dir, "app.txt"), "utf8") };
}

describe("a Git operation left part-way", () => {
  it.each([["merge", ["merge", "main"]], ["cherry-pick", ["cherry-pick", "main"]], ["revert", ["revert", "--no-edit", "HEAD~1"]]] as const)("names a %s, and finishes it once its conflicts are staged", async (kind, start) => {
    const { dir, git, write } = repository();
    git(...start);
    expect((await readGitStatus(dir)).operation).toEqual({ kind });
    expect(await checkoutBlocker(dir)).toContain(`a ${kind} in progress`);
    expect(await changeGitOperation(dir, "continue")).toMatchObject({ ok: false, detail: `Resolve the conflicts and stage each file, then continue the ${kind}.` });
    write("resolved\n"); await stageFile(dir, "app.txt");
    write("other\n", "other.txt");
    expect(await commitChanges(dir, "Part of it", { paths: ["other.txt"] })).toEqual({ ok: false, detail: `A ${kind} is in progress. Continue or abort it before you commit.` });
    expect(await changeGitOperation(dir, "continue")).toMatchObject({ ok: true });
    const after = await readGitStatus(dir);
    expect([after.operation, after.branch, git("show", "HEAD:app.txt")]).toEqual([undefined, "feature", "resolved"]);
    expect(await changeGitOperation(dir, "abort")).toMatchObject({ ok: false, detail: expect.stringContaining("Nothing is in progress") });
  });

  it("follows a rebase from one conflict to the next, naming the branch and the step", async () => {
    const { dir, git, write } = repository();
    git("rebase", "main");
    expect((await readGitStatus(dir)).operation).toEqual({ kind: "rebase", branch: "feature", step: 1, total: 2 });
    write("resolved one\n"); await stageFile(dir, "app.txt");
    expect(await changeGitOperation(dir, "continue")).toMatchObject({ ok: false, stopped: true });
    expect((await readGitStatus(dir)).operation).toMatchObject({ step: 2, total: 2 });
    write("resolved two\n"); await stageFile(dir, "app.txt");
    expect(await changeGitOperation(dir, "continue")).toMatchObject({ ok: true });
    expect([git("branch", "--show-current"), git("log", "--format=%s")]).toEqual(["feature", "two\none\nmain\nbase"]);
  });

  it("puts the branch back when it is aborted", async () => {
    const { dir, git, read } = repository();
    const before = git("rev-parse", "feature");
    git("rebase", "main");
    expect(await changeGitOperation(dir, "abort")).toEqual({ ok: true, detail: "Aborted the rebase." });
    expect([git("rev-parse", "HEAD"), git("branch", "--show-current"), read(), await readGitOperation(dir)]).toEqual([before, "feature", "feature two\n", undefined]);
  });

  it("still knows a cherry-pick of several commits after one was committed by hand", async () => {
    const { dir, git, write } = repository();
    git("checkout", "-q", "main");
    git("cherry-pick", "feature~1", "feature");
    write("resolved\n"); git("commit", "-qam", "by hand");
    expect(await readGitOperation(dir)).toEqual({ kind: "cherry-pick" });
  });

  it("reads a linked worktree's own, not the main folder's", async () => {
    const { dir, git } = repository();
    git("merge", "main");
    const linked = `${dir}-linked`;
    made.push(linked);
    git("worktree", "add", "-q", "-b", "side", linked, "main");
    expect(await readGitOperation(linked)).toBeUndefined();
    expect(await readGitOperation(dir)).toEqual({ kind: "merge" });
  });
});
