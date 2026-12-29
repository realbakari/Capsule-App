import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { applyUndoRef, applyWorktreeChanges } from "./apply-to-local.js";
import { captureCheckpoint, checkpointRef, restoreCheckpoint } from "./checkpoints.js";
import { cutLinks, folderLinks } from "./folder-links.js";
import { applyHunk, checkHunks } from "./git-hunks.js";
import { discardFile } from "./git.js";
import { localFiles } from "./worktree-removal.js";
import { createWorktree, setAsideWorktree } from "./worktrees.js";

/*
 * Git for Windows reads a junction as a plain folder, which this computer's Git
 * does with no link. So the folder here is a plain one, and only Capsule is
 * told that it is a link: both then see what they would see on Windows.
 */
const original = { ...folderLinks };
const onWindows = () => { folderLinks.missed = true; folderLinks.isLink = async (file) => path.basename(file) === "shared"; };
const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });

let base: string;
let dir: string;
const write = (name: string, text: string) => { const file = path.join(dir, name); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); };
const read = (name: string) => fs.readFileSync(path.join(dir, name), "utf8");
const [first, second] = [checkpointRef("s", 1), checkpointRef("s", 2)];

beforeEach(() => {
  base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "capsule-links-")));
  dir = path.join(base, "project");
  fs.mkdirSync(dir);
  git(dir, "init", "-q", "-b", "main");
  git(dir, "config", "user.email", "capsule@example.test");
  git(dir, "config", "user.name", "Capsule Test");
  write(".gitignore", "*.key\n");
  write("a.txt", "one\n");
  git(dir, "add", "-A");
  git(dir, "commit", "-qm", "base");
});
afterEach(() => { Object.assign(folderLinks, original); fs.rmSync(base, { recursive: true, force: true }); });

describe("a link that Git takes for a folder", () => {
  it("is left out of snapshots, and a restore to before it leaves its files alone", async () => {
    onWindows();
    expect((await captureCheckpoint(dir, first)).ok).toBe(true);
    write("a.txt", "two\n");
    write("shared/theirs.txt", "elsewhere\n");
    expect(await captureCheckpoint(dir, second)).toMatchObject({ ok: true, revision: { linkedFolders: ["shared"] } });
    expect(git(dir, "ls-tree", "-r", "--name-only", second).trim().split("\n")).toEqual([".gitignore", "a.txt"]);
    expect((await restoreCheckpoint(dir, first)).ok).toBe(true);
    expect([read("a.txt"), read("shared/theirs.txt")]).toEqual(["one\n", "elsewhere\n"]);
  });

  it("is not written through from a snapshot that holds its files", async () => {
    write("shared/theirs.txt", "then\n");
    write("shared/gone.txt", "then\n");
    expect((await captureCheckpoint(dir, first)).ok).toBe(true);
    onWindows();
    write("a.txt", "two\n");
    write("shared/theirs.txt", "now\n");
    fs.rmSync(path.join(dir, "shared/gone.txt"));
    expect(await restoreCheckpoint(dir, first)).toMatchObject({ ok: true, detail: expect.stringContaining("shared is a link to another folder") });
    expect([read("a.txt"), read("shared/theirs.txt"), fs.existsSync(path.join(dir, "shared/gone.txt"))]).toEqual(["one\n", "now\n", false]);
    // Nor does a later snapshot go on holding them.
    expect((await captureCheckpoint(dir, second)).ok).toBe(true);
    expect(git(dir, "ls-tree", "-r", "--name-only", second)).not.toContain("shared");
  });

  it("is not written through where it took the place of committed files", async () => {
    write("shared/own.txt", "committed\n");
    write("shared/later-deleted.txt", "committed\n");
    git(dir, "add", "-A"); git(dir, "commit", "-qm", "own");
    write("shared/own.txt", "changed in the turn\n");
    fs.rmSync(path.join(dir, "shared/later-deleted.txt"));
    expect((await captureCheckpoint(dir, first)).ok).toBe(true);
    onWindows();
    write("shared/own.txt", "elsewhere\n");
    write("shared/later-deleted.txt", "elsewhere\n");
    expect((await restoreCheckpoint(dir, first)).ok).toBe(true);
    expect([read("shared/own.txt"), read("shared/later-deleted.txt")]).toEqual(["elsewhere\n", "elsewhere\n"]);
  });

  it("is not emptied where it took the place of a committed file", async () => {
    write("shared", "a file\n");
    git(dir, "add", "-A"); git(dir, "commit", "-qm", "own");
    write("shared", "changed in the turn\n");
    expect((await captureCheckpoint(dir, first)).ok).toBe(true);
    fs.rmSync(path.join(dir, "shared"));
    onWindows();
    write("shared/theirs.txt", "elsewhere\n");
    expect((await restoreCheckpoint(dir, first)).ok).toBe(true);
    expect(read("shared/theirs.txt")).toBe("elsewhere\n");
  });

  it("is not changed by Discard or Reject", async () => {
    write("shared/own.txt", "committed\n");
    git(dir, "add", "-A"); git(dir, "commit", "-qm", "own");
    write("shared/own.txt", "elsewhere\n");
    write("shared/new.txt", "new\n");
    const reject = { worktree: { patch: git(dir, "diff", "shared/own.txt"), reverse: true } };
    onWindows();
    const trashed: string[] = [];
    for (const name of ["shared/own.txt", "shared/new.txt"]) {
      expect(await discardFile(dir, name, { trash: async (file) => { trashed.push(file); } })).toMatchObject({ ok: false, detail: expect.stringContaining("shared is a link to another folder") });
    }
    expect(trashed).toEqual([]);
    expect(await checkHunks(dir, [reject])).toEqual([false]);
    expect(await applyHunk(dir, reject)).toMatchObject({ ok: false, detail: expect.stringContaining("shared is a link to another folder") });
    expect(read("shared/own.txt")).toBe("elsewhere\n");
  });

  it("stops another worktree's changes from being applied through it", async () => {
    write("shared/own.txt", "committed\n");
    git(dir, "add", "-A"); git(dir, "commit", "-qm", "own");
    const worktree = path.join(base, "thread");
    git(dir, "worktree", "add", "-q", "-b", "thread", worktree);
    fs.writeFileSync(path.join(worktree, "shared/own.txt"), "changed in the thread\n");
    folderLinks.missed = true;
    folderLinks.isLink = async (file) => file === path.join(dir, "shared");
    expect(await applyWorktreeChanges({ worktree, checkout: dir, undoRef: applyUndoRef("s", 1) })).toMatchObject({ applied: false, detail: expect.stringContaining("shared is a link to another folder") });
    expect(read("shared/own.txt")).toBe("committed\n");
  });

  it("keeps the ignored files behind it out of what leaves with a worktree", async () => {
    write("mine.key", "mine\n");
    write("shared/theirs.key", "elsewhere\n");
    write("shared/theirs.txt", "elsewhere\n");
    onWindows();
    expect(await localFiles(dir)).toEqual(["mine.key"]);
  });
});

describe.skipIf(process.platform === "win32")("removing a worktree that holds links", () => {
  // A symbolic link stands in for the junction here: what matters is what Node does with it.
  let outside: string;
  let worktree: string;
  beforeEach(async () => {
    outside = path.join(base, "outside");
    worktree = path.join(base, "threads", "one");
    fs.mkdirSync(outside);
    fs.writeFileSync(path.join(outside, "theirs.txt"), "elsewhere\n");
    expect((await createWorktree(dir, worktree, "capsule/one")).ok).toBe(true);
    fs.mkdirSync(path.join(worktree, "node_modules/deep"), { recursive: true });
    fs.symlinkSync(outside, path.join(worktree, "node_modules/deep/link"));
    fs.symlinkSync(outside, path.join(worktree, "link"));
    folderLinks.missed = true;
  });

  it("takes out the links first, and never what they lead to", async () => {
    git(worktree, "add", "link");
    const undo = await cutLinks(worktree);
    expect(fs.existsSync(path.join(worktree, "node_modules/deep/link"))).toBe(false);
    // Git tracks this one, and removes it as a link by itself.
    expect(fs.readlinkSync(path.join(worktree, "link"))).toBe(outside);
    await undo();
    expect(fs.readlinkSync(path.join(worktree, "node_modules/deep/link"))).toBe(outside);
    expect(await setAsideWorktree(dir, worktree, "refs/capsule/test/set-aside", { trash: async () => undefined })).toMatchObject({ ok: true });
    expect([fs.existsSync(worktree), fs.readFileSync(path.join(outside, "theirs.txt"), "utf8")]).toEqual([false, "elsewhere\n"]);
  });

  it("puts them back when Git refuses", async () => {
    git(dir, "worktree", "lock", worktree);
    expect((await setAsideWorktree(dir, worktree, "refs/capsule/test/set-aside", { trash: async () => undefined })).ok).toBe(false);
    expect(fs.readlinkSync(path.join(worktree, "node_modules/deep/link"))).toBe(outside);
    expect(fs.readlinkSync(path.join(worktree, "link"))).toBe(outside);
  });
});
