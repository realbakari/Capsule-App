import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { applyUndoRef, applyWorktreeChanges, latestApplyRecord, undoWorktreeApply } from "./apply-to-local.js";
import { commitChanges } from "./git.js";
import { git as runGit } from "./git-process.js";

// Thousands of files with long names: more text than a command line may hold.
vi.setConfig({ testTimeout: 120_000, hookTimeout: 60_000 });
const FOLDER = Array.from({ length: 4 }, (_, i) => `${"generated-output-folder-with-a-long-name-".repeat(1)}${i}`).join("/");
const NAMES = Array.from({ length: 6000 }, (_, i) => `${FOLDER}/file-${String(i).padStart(5, "0")}.txt`);

const roots: string[] = [];
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }); });

function repository() {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), "capsule-large-")));
  roots.push(root);
  const checkout = path.join(root, "project");
  mkdirSync(checkout);
  const git = (...args: string[]) => execFileSync("git", args, { cwd: checkout, encoding: "utf8", maxBuffer: 64 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"] });
  git("init", "-q", "-b", "main"); git("config", "user.name", "Test"); git("config", "user.email", "test@example.test");
  writeFileSync(path.join(checkout, "readme.md"), "one\n");
  git("add", "."); git("commit", "-qm", "initial");
  const fill = (folder: string) => { mkdirSync(path.join(folder, FOLDER), { recursive: true }); for (const name of NAMES) writeFileSync(path.join(folder, name), "x\n"); };
  return { root, checkout, git, fill };
}

it("commits more files than a command line can name", async () => {
  const { checkout, git, fill } = repository();
  fill(checkout);
  writeFileSync(path.join(checkout, "aside.txt"), "staged for later\n");
  git("add", "aside.txt");
  expect(await commitChanges(checkout, "Add generated files", { paths: NAMES })).toMatchObject({ ok: true });
  expect(git("show", "--name-only", "--format=", "HEAD").trim().split("\n")).toHaveLength(NAMES.length);
  expect(git("diff", "--cached", "--name-only").trim()).toBe("aside.txt");
});

it("applies that many files and can undo it", async () => {
  const { root, checkout, git, fill } = repository();
  const worktree = path.join(root, "thread");
  git("worktree", "add", "-q", "-b", "capsule/thread", worktree);
  fill(worktree);
  const result = await applyWorktreeChanges({ worktree, checkout, undoRef: applyUndoRef("s1", 1) });
  expect(result).toMatchObject({ applied: true, undoRef: applyUndoRef("s1", 1), conflicts: [] });
  expect((await latestApplyRecord(checkout, "s1"))?.paths).toHaveLength(NAMES.length);
  expect(await undoWorktreeApply(checkout, result.undoRef!)).toMatchObject({ ok: true });
  expect(git("status", "--porcelain").trim()).toBe("");
});

it("applies nothing when the undo point cannot be saved", async () => {
  const { root, checkout, git } = repository();
  const worktree = path.join(root, "thread");
  git("worktree", "add", "-q", "-b", "capsule/thread", worktree);
  writeFileSync(path.join(worktree, "readme.md"), "two\n");
  // A ref in the undo point's folder position makes writing the undo point fail.
  git("update-ref", applyUndoRef("s1", 1).replace(/\/[^/]+$/, ""), "HEAD");
  const result = await applyWorktreeChanges({ worktree, checkout, undoRef: applyUndoRef("s1", 1) });
  expect(result).toMatchObject({ applied: false, files: [] });
  expect(result.detail).toContain("Nothing was applied");
  expect(git("status", "--porcelain").trim()).toBe("");
});

it("reports a conflict with a new file of the same name", async () => {
  const { root, checkout, git } = repository();
  const worktree = path.join(root, "thread");
  git("worktree", "add", "-q", "-b", "capsule/thread", worktree);
  writeFileSync(path.join(worktree, "new.txt"), "from the thread\n");
  writeFileSync(path.join(checkout, "new.txt"), "already here\n");
  const result = await applyWorktreeChanges({ worktree, checkout, undoRef: applyUndoRef("s1", 1) });
  expect(result).toMatchObject({ applied: true, conflicts: ["new.txt"] });
});

it("leaves no undo point behind when Git refuses the changes", async () => {
  const { root, checkout, git } = repository();
  const worktree = path.join(root, "thread");
  git("worktree", "add", "-q", "-b", "capsule/thread", worktree);
  mkdirSync(path.join(worktree, "new"));
  writeFileSync(path.join(worktree, "new", "a.txt"), "from the thread\n");
  // A file where the change needs a folder.
  writeFileSync(path.join(checkout, "new"), "already here\n");
  const result = await applyWorktreeChanges({ worktree, checkout, undoRef: applyUndoRef("s1", 1) });
  expect(result).toMatchObject({ applied: false, files: [], conflicts: [] });
  expect(await latestApplyRecord(checkout, "s1")).toBeUndefined();
});

it("answers instead of throwing when a command line is too long to start", async () => {
  const { checkout } = repository();
  // One name longer than any system accepts: Linux allows a longer command line than a Mac.
  const result = await runGit(checkout, ["status", "--", "x".repeat(5_000_000)]);
  expect(result.ok).toBe(false);
  expect(result.stderr).toBe("`git status` could not start: too many files were named at once.");
});
