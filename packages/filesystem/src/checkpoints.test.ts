import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { parseUnifiedDiff } from "@capsule/shared";
import { previewCheckpoint, CHECKPOINT_PATCH_BYTES } from "./checkpoint-preview.js";
import {
  captureCheckpoint,
  checkpointRef,
  copyCheckpointRef,
  deleteCheckpointRef,
  deleteCheckpoints,
  hasCheckpoint,
  restoreCheckpoint,
  SNAPSHOT_FILE_BYTES,
} from "./checkpoints.js";
import { setGitTrust } from "./git-trust.js";

// These repositories have hooks or filters of their own, in projects the person trusts. git-trust.test.ts covers the others.
setGitTrust({ isTrusted: () => true });

const made: string[] = [];

function git(cwd: string, args: string[]) {
  return spawnSync("git", args, { cwd, encoding: "utf8" });
}

/** A real repository — these functions are git plumbing, so mocks prove nothing. */
function repo(withCommit = true): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "capsule-ckpt-"));
  made.push(dir);
  git(dir, ["init", "-q", "-b", "main"]);
  git(dir, ["config", "user.email", "t@example.com"]);
  git(dir, ["config", "user.name", "Test"]);
  if (withCommit) {
    fs.writeFileSync(path.join(dir, "kept.txt"), "one\n");
    git(dir, ["add", "-A"]);
    git(dir, ["commit", "-qm", "init"]);
  }
  return dir;
}

afterEach(() => {
  for (const dir of made.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

it("leaves a home folder kept in Git alone, and still saves a project inside it", async () => {
  const home = repo();
  const project = path.join(home, "project");
  fs.mkdirSync(project);
  const before = process.env.HOME;
  process.env.HOME = home;
  try {
    expect(await captureCheckpoint(home, checkpointRef("s", 1))).toMatchObject({ ok: false, notRepository: true });
    expect((await captureCheckpoint(project, checkpointRef("s", 1))).ok).toBe(true);
  } finally { process.env.HOME = before; }
});

describe("checkpointRef", () => {
  it("keeps a crafted id inside the checkpoint namespace", () => {
    expect(checkpointRef("../../heads/main", 1)).toBe(
      "refs/capsule/checkpoints/heads-main/turn/1",
    );
    expect(checkpointRef("a b/c", 2)).toBe("refs/capsule/checkpoints/a-b-c/turn/2");
    expect(checkpointRef("ok", -5)).toBe("refs/capsule/checkpoints/ok/turn/0");
  });
});

describe("captureCheckpoint", () => {
  it("waits for a transient ref lock without changing the user's staging area", async () => {
    const dir = repo();
    git(dir, ["config", "core.filesRefLockTimeout", "0"]);
    const ref = checkpointRef("lock-fixture", 1);
    const lock = path.join(dir, ".git", ref + ".lock");
    fs.mkdirSync(path.dirname(lock), { recursive: true });
    fs.writeFileSync(lock, "owned by fixture");
    const before = git(dir, ["write-tree"]).stdout;
    const release = setTimeout(() => fs.rmSync(lock, { force: true }), 250);
    try {
      expect((await captureCheckpoint(dir, ref)).ok).toBe(true);
      expect(git(dir, ["write-tree"]).stdout).toBe(before);
      expect(await hasCheckpoint(dir, ref)).toBe(true);
    } finally { clearTimeout(release); }
  });
  it("captures the worktree without disturbing the user's index", async () => {
    const dir = repo();
    fs.writeFileSync(path.join(dir, "staged.txt"), "s\n");
    git(dir, ["add", "staged.txt"]);
    fs.writeFileSync(path.join(dir, "loose.txt"), "l\n");
    const stagedBefore = git(dir, ["diff", "--cached", "--name-only"]).stdout;

    const ref = checkpointRef("s1", 1);
    expect((await captureCheckpoint(dir, ref)).ok).toBe(true);

    // The index is exactly as the user left it.
    expect(git(dir, ["diff", "--cached", "--name-only"]).stdout).toBe(stagedBefore);
    // Both the staged and the unstaged file are in the checkpoint.
    expect(git(dir, ["cat-file", "-e", `${ref}:staged.txt`]).status).toBe(0);
    expect(git(dir, ["cat-file", "-e", `${ref}:loose.txt`]).status).toBe(0);
  });

  it("leaves no branch, tag or log entry behind", async () => {
    const dir = repo();
    fs.writeFileSync(path.join(dir, "a.txt"), "a\n");
    await captureCheckpoint(dir, checkpointRef("s1", 1));

    expect(git(dir, ["branch", "--list"]).stdout).not.toContain("capsule");
    expect(git(dir, ["tag", "--list"]).stdout.trim()).toBe("");
    expect(git(dir, ["log", "--oneline"]).stdout).not.toContain("checkpoint");
  });

  it("cleans up its temporary index", async () => {
    const dir = repo();
    await captureCheckpoint(dir, checkpointRef("s1", 1));
    const leftovers = fs
      .readdirSync(path.join(dir, ".git"))
      .filter((name) => name.startsWith("capsule-checkpoint-index-"));
    expect(leftovers).toEqual([]);
  });

  it.each(["with a commit", "before the first commit"])("keeps a staged executable bit where Git ignores the one on disk, %s", async (when) => {
    const dir = repo(when === "with a commit");
    git(dir, ["config", "core.filemode", "false"]);
    fs.writeFileSync(path.join(dir, "new [1].sh"), "echo new\n");
    fs.writeFileSync(path.join(dir, "plain.txt"), "plain\n");
    git(dir, ["add", "-A"]);
    git(dir, ["update-index", "--chmod=+x", "new [1].sh"]);
    if (when === "with a commit") git(dir, ["update-index", "--chmod=+x", "kept.txt"]);
    const index = git(dir, ["ls-files", "--stage"]).stdout;
    // An edit after staging is still what is saved.
    fs.writeFileSync(path.join(dir, "new [1].sh"), "echo newer\n");
    const mode = (ref: string, name: string) => git(dir, ["ls-tree", ref, "--", `:(literal)${name}`]).stdout.slice(0, 6);
    const ref = checkpointRef("modes", 1);
    expect((await captureCheckpoint(dir, ref)).ok).toBe(true);
    expect(mode(ref, "new [1].sh")).toBe("100755");
    expect(mode(ref, "plain.txt")).toBe("100644");
    expect(git(dir, ["show", `${ref}:new [1].sh`]).stdout).toBe("echo newer\n");
    if (when === "with a commit") {
      expect(mode(ref, "kept.txt")).toBe("100755");
      git(dir, ["commit", "-qam", "scripts"]);
      git(dir, ["update-index", "--chmod=-x", "kept.txt"]);
      expect((await captureCheckpoint(dir, checkpointRef("modes", 2))).ok).toBe(true);
      expect(mode(checkpointRef("modes", 2), "kept.txt")).toBe("100644");
    } else expect(git(dir, ["ls-files", "--stage"]).stdout).toBe(index);
  });

  it("reports rather than throws outside a repository", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "capsule-plain-"));
    made.push(dir);
    const result = await captureCheckpoint(dir, checkpointRef("s1", 1));
    expect(result).toMatchObject({ ok: false, notRepository: true });
    expect(result.detail).toContain("Not a Git repository");
  });
});

describe("diff between checkpoints", () => {
  // These integration scenarios create two real snapshots and issue many Git
  // reads (one also writes 18 MB). Their total runtime is not a unit benchmark;
  // keep a bounded budget without racing five seconds on a loaded CI runner.
  it.each(["diff.noprefix", "diff.mnemonicPrefix"])("keeps metadata-only file identities when %s is enabled", { timeout: 20_000 }, async (setting) => {
    const dir = repo();
    git(dir, ["config", setting, "true"]);
    git(dir, ["config", "core.filemode", "true"]);
    const from = checkpointRef("prefixes", 1);
    const to = checkpointRef("prefixes", 2);
    fs.writeFileSync(path.join(dir, "removed empty.txt"), "");
    await captureCheckpoint(dir, from);
    fs.unlinkSync(path.join(dir, "removed empty.txt"));
    fs.writeFileSync(path.join(dir, "new empty.txt"), "");
    fs.writeFileSync(path.join(dir, "binary.dat"), Buffer.from([0, 1, 2, 0]));
    fs.chmodSync(path.join(dir, "kept.txt"), 0o755);
    await captureCheckpoint(dir, to);
    const expected = ["binary.dat", "kept.txt", "new empty.txt", "removed empty.txt"];
    const summary = await previewCheckpoint(dir, to, from, { summaryOnly: true });
    expect(summary.files.map((file) => file.path)).toEqual(expected);
    const all = await previewCheckpoint(dir, to, from);
    expect(parseUnifiedDiff(all.patch).map((file) => file.path)).toEqual(expected);
    for (const relative of expected) {
      const preview = await previewCheckpoint(dir, to, from, { relative });
      expect(parseUnifiedDiff(preview.patch)).toHaveLength(1);
      expect(parseUnifiedDiff(preview.patch)[0]?.path).toBe(relative);
    }
    expect(git(dir, ["config", "--get", setting]).stdout.trim()).toBe("true");
  });

  it("keeps large saved changes readable with bounded, lazy file previews", { timeout: 20_000 }, async () => {
    const dir = repo();
    const from = checkpointRef("large", 1);
    const to = checkpointRef("large", 2);
    await captureCheckpoint(dir, from);
    // Larger than the old 16 MB exec buffer; the list must not need this patch.
    fs.writeFileSync(path.join(dir, "a-large.txt"), "a line of generated text\n".repeat(750_000));
    fs.writeFileSync(path.join(dir, "z [literal].ts"), "export const answer = 42;\n");
    await captureCheckpoint(dir, to);
    const summary = await previewCheckpoint(dir, to, from, { summaryOnly: true });
    expect(summary.patch).toBe("");
    expect(summary.files).toContainEqual({ path: "z [literal].ts", added: 1, removed: 0, status: "added" });
    const all = await previewCheckpoint(dir, to, from);
    expect(all.patchTruncated).toBe(true);
    expect(Buffer.byteLength(all.patch)).toBeLessThanOrEqual(CHECKPOINT_PATCH_BYTES);
    expect(all.patch.endsWith("\n")).toBe(true);
    const file = await previewCheckpoint(dir, to, from, { relative: "z [literal].ts" });
    expect(file.patchTruncated).toBe(false);
    expect(file.patch).toContain("export const answer = 42;");
    expect(file.patch).not.toContain("a-large.txt");
    fs.writeFileSync(path.join(dir, "z [literal].ts"), "unrelated later edit\n");
    expect((await previewCheckpoint(dir, to, from, { relative: "z [literal].ts" })).patch).toEqual(file.patch);
    await expect(previewCheckpoint(dir, to, from, { relative: "../outside" })).rejects.toThrow("inside this saved turn");
  });

  it("scopes to one turn, excluding earlier changes", async () => {
    const dir = repo();
    fs.writeFileSync(path.join(dir, "turn1.txt"), "one\n");
    const first = checkpointRef("s1", 1);
    await captureCheckpoint(dir, first);

    fs.writeFileSync(path.join(dir, "turn2.txt"), "two\n");
    const second = checkpointRef("s1", 2);
    await captureCheckpoint(dir, second);

    const { files, patch } = await previewCheckpoint(dir, second, first);
    expect(files.map((file) => file.path)).toEqual(["turn2.txt"]);
    expect(patch).toContain("turn2.txt");
    expect(patch).not.toContain("turn1.txt");
  });

  it("leaves the counts of a binary file out", async () => {
    const dir = repo();
    const first = checkpointRef("s1", 1);
    await captureCheckpoint(dir, first);
    fs.writeFileSync(path.join(dir, "blob.bin"), Buffer.from([0, 1, 2, 0, 3]));
    const second = checkpointRef("s1", 2);
    await captureCheckpoint(dir, second);

    const entry = (await previewCheckpoint(dir, second, first)).files.find((file) => file.path === "blob.bin");
    expect(entry).toBeDefined();
    expect(entry!.added).toBeUndefined();
    expect(entry!.removed).toBeUndefined();
  });

  it("reports missing checkpoints instead of an authoritative empty diff", async () => {
    const dir = repo();
    const ref = checkpointRef("nope", 1);
    await captureCheckpoint(dir, ref);
    await expect(previewCheckpoint(dir, checkpointRef("nope", 9), ref)).rejects.toThrow(/checkpoint could not be read/);
  });

  it("reports a failed Git diff instead of returning a clean turn", async () => {
    const dir = repo();
    const from = checkpointRef("failed-read", 1);
    const to = checkpointRef("failed-read", 2);
    await captureCheckpoint(dir, from);
    fs.writeFileSync(path.join(dir, "kept.txt"), "changed\n");
    await captureCheckpoint(dir, to);
    git(dir, ["config", "diff.algorithm", "not-an-algorithm"]);
    await expect(previewCheckpoint(dir, to, from)).rejects.toThrow(/algorithm/);
    await expect(previewCheckpoint(dir, to, from, { summaryOnly: true })).rejects.toThrow(/algorithm/);
  });

  it("never substitutes the live worktree for a missing base checkpoint", async () => {
    const dir = repo();
    const ref = checkpointRef("base", 2);
    await captureCheckpoint(dir, ref);
    fs.writeFileSync(path.join(dir, "kept.txt"), "unrelated live edit\n");
    await expect(previewCheckpoint(dir, ref, checkpointRef("base", 1))).rejects.toThrow(/checkpoint could not be read/);
  });
});

describe("restoreCheckpoint", () => {
  it("preserves partially staged content, odd filenames and ignored files", async () => {
    const dir = repo();
    const odd = 'tab\tline\nquote".txt';
    fs.writeFileSync(path.join(dir, odd), "checkpoint\n");
    fs.writeFileSync(path.join(dir, ".gitignore"), "ignored.txt\n");
    const ref = checkpointRef("restore-index", 1);
    expect((await captureCheckpoint(dir, ref)).ok).toBe(true);
    fs.writeFileSync(path.join(dir, "kept.txt"), "staged\n");
    fs.writeFileSync(path.join(dir, "created.txt"), "created later\n");
    git(dir, ["add", "kept.txt", "created.txt"]);
    fs.writeFileSync(path.join(dir, "kept.txt"), "unstaged\n");
    fs.writeFileSync(path.join(dir, "ignored.txt"), "do not change\n");
    fs.unlinkSync(path.join(dir, odd));
    const staged = git(dir, ["diff", "--cached", "--binary"]).stdout;
    expect((await restoreCheckpoint(dir, ref)).ok).toBe(true);
    expect(git(dir, ["diff", "--cached", "--binary"]).stdout).toBe(staged);
    expect(fs.readFileSync(path.join(dir, "kept.txt"), "utf8")).toBe("one\n");
    expect(fs.readFileSync(path.join(dir, odd), "utf8")).toBe("checkpoint\n");
    expect(fs.readFileSync(path.join(dir, "ignored.txt"), "utf8")).toBe("do not change\n");
    expect(fs.existsSync(path.join(dir, "created.txt"))).toBe(false);
  });

  it("keeps ignored files when a restore crosses a .gitignore change, in both directions", async () => {
    const dir = repo();
    const before = checkpointRef("ignore-rules", 1);
    const after = checkpointRef("ignore-rules", 2);
    await captureCheckpoint(dir, before);
    fs.writeFileSync(path.join(dir, ".gitignore"), ".env\ncache/\n");
    fs.writeFileSync(path.join(dir, ".env"), "SECRET=1\n");
    fs.mkdirSync(path.join(dir, "cache"));
    fs.writeFileSync(path.join(dir, "cache", "local.db"), "rows\n");
    await captureCheckpoint(dir, after);
    expect((await restoreCheckpoint(dir, before)).ok).toBe(true);
    expect(fs.existsSync(path.join(dir, ".gitignore"))).toBe(false);
    // Nothing ignores these now, so they look like new files the older turn did not have.
    const redone = await restoreCheckpoint(dir, after);
    expect(redone).toMatchObject({ ok: true });
    expect(redone.detail).toContain("2 ignored files were left as they are");
    expect(fs.readFileSync(path.join(dir, ".env"), "utf8")).toBe("SECRET=1\n");
    expect(fs.readFileSync(path.join(dir, "cache", "local.db"), "utf8")).toBe("rows\n");
    expect(fs.existsSync(path.join(dir, ".gitignore"))).toBe(true);
  });

  it("never overwrites a file ignored since the checkpoint", async () => {
    const dir = repo();
    fs.writeFileSync(path.join(dir, ".env"), "OLD=1\n");
    fs.writeFileSync(path.join(dir, "[a]*.txt"), "old\n");
    const ref = checkpointRef("ignored-since", 1);
    await captureCheckpoint(dir, ref);
    fs.writeFileSync(path.join(dir, ".gitignore"), ".env\n");
    fs.writeFileSync(path.join(dir, ".env"), "NEW=1\n");
    fs.writeFileSync(path.join(dir, "[a]*.txt"), "new\n");
    expect((await restoreCheckpoint(dir, ref)).ok).toBe(true);
    expect(fs.readFileSync(path.join(dir, ".env"), "utf8")).toBe("NEW=1\n");
    expect(fs.readFileSync(path.join(dir, "[a]*.txt"), "utf8")).toBe("old\n");
  });

  it("leaves ignored files alone where a file and a folder trade places", async () => {
    const dir = repo();
    fs.writeFileSync(path.join(dir, ".gitignore"), "*.db\n/env\n");
    fs.writeFileSync(path.join(dir, "data"), "a file\n");
    fs.writeFileSync(path.join(dir, "plain"), "a file\n");
    const ref = checkpointRef("swap", 1);
    fs.mkdirSync(path.join(dir, "env"));
    fs.writeFileSync(path.join(dir, ".gitignore"), "*.db\n");
    fs.writeFileSync(path.join(dir, "env", "x"), "tracked\n");
    await captureCheckpoint(dir, ref);
    fs.writeFileSync(path.join(dir, ".gitignore"), "*.db\n/env\n");
    fs.rmSync(path.join(dir, "env"), { recursive: true });
    fs.writeFileSync(path.join(dir, "env"), "SECRET=1\n");
    for (const name of ["data", "plain"]) {
      fs.rmSync(path.join(dir, name));
      fs.mkdirSync(path.join(dir, name));
      fs.writeFileSync(path.join(dir, name, "x.txt"), "later\n");
    }
    fs.writeFileSync(path.join(dir, "data", "local.db"), "rows\n");
    expect(await restoreCheckpoint(dir, ref)).toEqual({ ok: true, detail: expect.stringContaining("Restored the folder.") });
    expect(fs.readFileSync(path.join(dir, "data", "local.db"), "utf8")).toBe("rows\n");
    expect(fs.readFileSync(path.join(dir, "env"), "utf8")).toBe("SECRET=1\n");
    // A folder holding only saved files gives way.
    expect(fs.readFileSync(path.join(dir, "plain"), "utf8")).toBe("a file\n");
  });

  it("never writes into a repository made where the checkpoint had files", async () => {
    const dir = repo();
    fs.mkdirSync(path.join(dir, "lib"));
    fs.writeFileSync(path.join(dir, "lib", "f"), "old\n");
    fs.writeFileSync(path.join(dir, "tool"), "a file\n");
    const ref = checkpointRef("became-repo", 1);
    await captureCheckpoint(dir, ref);
    fs.rmSync(path.join(dir, "tool"));
    fs.mkdirSync(path.join(dir, "tool"));
    for (const name of ["lib", "tool"]) {
      const inner = path.join(dir, name);
      git(inner, ["init", "-q"]);
      git(inner, ["-c", "user.email=a@example.test", "-c", "user.name=A", "commit", "-q", "--allow-empty", "-m", "inner"]);
      fs.writeFileSync(path.join(inner, "f"), "precious\n");
    }
    const restored = await restoreCheckpoint(dir, ref);
    expect(restored).toMatchObject({ ok: true, detail: expect.stringContaining("lib, tool are separate Git repositories") });
    for (const name of ["lib", "tool"]) {
      expect(fs.readFileSync(path.join(dir, name, "f"), "utf8")).toBe("precious\n");
      expect(fs.existsSync(path.join(dir, name, ".git"))).toBe(true);
    }
  });

  it("restores a file renamed only by case, and one behind a folder that became a link", async () => {
    const dir = repo();
    fs.writeFileSync(path.join(dir, "Button.tsx"), "upper\n");
    fs.mkdirSync(path.join(dir, "data"));
    fs.writeFileSync(path.join(dir, "data", "x"), "real\n");
    const ref = checkpointRef("case", 1);
    await captureCheckpoint(dir, ref);
    fs.rmSync(path.join(dir, "Button.tsx"));
    fs.writeFileSync(path.join(dir, "button.tsx"), "lower\n");
    git(dir, ["add", "-A"]);
    git(dir, ["commit", "-qm", "rename"]);
    fs.renameSync(path.join(dir, "data"), path.join(dir, "moved"));
    fs.symlinkSync("moved", path.join(dir, "data"));
    expect(await restoreCheckpoint(dir, ref)).toMatchObject({ ok: true });
    expect(fs.readFileSync(path.join(dir, "Button.tsx"), "utf8")).toBe("upper\n");
    expect(fs.lstatSync(path.join(dir, "data")).isDirectory()).toBe(true);
    expect(fs.readFileSync(path.join(dir, "data", "x"), "utf8")).toBe("real\n");
  });

  it("still saves and restores a folder holding a repository with no commits", async () => {
    const dir = repo();
    for (const name of ["it's sub", "other"]) {
      fs.mkdirSync(path.join(dir, name));
      git(path.join(dir, name), ["init", "-q"]);
      fs.writeFileSync(path.join(dir, name, "inner.txt"), "inner\n");
    }
    const ref = checkpointRef("nested", 1);
    expect(await captureCheckpoint(dir, ref)).toMatchObject({ ok: true });
    fs.writeFileSync(path.join(dir, "kept.txt"), "later\n");
    const restored = await restoreCheckpoint(dir, ref);
    expect(restored).toMatchObject({ ok: true, detail: expect.stringContaining("separate Git repositories") });
    expect(fs.readFileSync(path.join(dir, "kept.txt"), "utf8")).toBe("one\n");
    expect(fs.readFileSync(path.join(dir, "other", "inner.txt"), "utf8")).toBe("inner\n");
  });

  it("writes only the files that differ from the checkpoint", async () => {
    const dir = repo();
    const file = (name: string) => path.join(dir, name);
    const settled = new Date(Date.now() - 60_000);
    fs.writeFileSync(file(".gitattributes"), "*.local filter=blank\n");
    git(dir, ["config", "filter.blank.clean", "sed s/secret/hidden/"]);
    fs.writeFileSync(file("settings.local"), "secret\n");
    fs.writeFileSync(file("changed [1].txt"), "one\n");
    git(dir, ["add", "-A"]);
    git(dir, ["commit", "-qm", "files"]);
    // Set after the commit, so the folder holds line endings a checkout would not write.
    git(dir, ["config", "core.autocrlf", "true"]);
    for (const name of ["kept.txt", "settings.local"]) fs.utimesSync(file(name), settled, settled);
    const ref = checkpointRef("s", 1);
    expect((await captureCheckpoint(dir, ref)).ok).toBe(true);
    fs.writeFileSync(file("changed [1].txt"), "two\n");
    fs.writeFileSync(file("later.txt"), "new\n");

    expect((await restoreCheckpoint(dir, ref)).ok).toBe(true);
    expect(fs.readFileSync(file("changed [1].txt"), "utf8")).toBe("one\r\n");
    expect(fs.existsSync(file("later.txt"))).toBe(false);
    expect(fs.readFileSync(file("settings.local"), "utf8")).toBe("secret\n");
    expect(fs.readFileSync(file("kept.txt"), "utf8")).toBe("one\n");
    expect(fs.statSync(file("kept.txt")).mtimeMs).toBe(settled.getTime());
  });

  it("follows the project's rules for a file it writes, whether or not those rules changed too", async () => {
    const dir = repo();
    const file = (name: string) => path.join(dir, name);
    fs.writeFileSync(file(".gitattributes"), "*.bat text eol=crlf\n");
    fs.writeFileSync(file("run.bat"), "one\r\n");
    git(dir, ["add", "-A"]);
    git(dir, ["commit", "-qm", "files"]);
    const ref = checkpointRef("s", 1);
    await captureCheckpoint(dir, ref);
    fs.writeFileSync(file("run.bat"), "two\r\n");
    expect((await restoreCheckpoint(dir, ref)).ok).toBe(true);
    expect(fs.readFileSync(file("run.bat"), "utf8")).toBe("one\r\n");
    fs.writeFileSync(file("run.bat"), "three\n");
    fs.writeFileSync(file(".gitattributes"), "*.bat text eol=lf\n");
    expect((await restoreCheckpoint(dir, ref)).ok).toBe(true);
    expect(fs.readFileSync(file("run.bat"), "utf8")).toBe("one\r\n");
  });

  it.skipIf(process.platform === "win32")("replaces a read-only file, and changes nothing it cannot when the folder is read-only", async () => {
    const dir = repo();
    const file = (name: string) => path.join(dir, name);
    fs.mkdirSync(file("locked"));
    for (const name of ["a.txt", "locked/b.txt"]) fs.writeFileSync(file(name), "one\n");
    const [turn, before] = [checkpointRef("s", 1), checkpointRef("s", 2)];
    await captureCheckpoint(dir, turn);
    for (const name of ["a.txt", "locked/b.txt"]) { fs.writeFileSync(file(name), "two\n"); fs.chmodSync(file(name), 0o444); }
    await captureCheckpoint(dir, before);
    fs.chmodSync(file("locked"), 0o555);
    try {
      const result = await restoreCheckpoint(dir, turn);
      expect(result).toMatchObject({ ok: false, detail: expect.stringContaining("locked/b.txt") });
      expect(fs.readFileSync(file("locked/b.txt"), "utf8")).toBe("two\n");
    } finally { fs.chmodSync(file("locked"), 0o755); }
    expect((await restoreCheckpoint(dir, before)).ok).toBe(true);
    expect(["a.txt", "locked/b.txt"].map((name) => fs.readFileSync(file(name), "utf8"))).toEqual(["two\n", "two\n"]);
    expect((await restoreCheckpoint(dir, turn)).ok).toBe(true);
    expect(["a.txt", "locked/b.txt"].map((name) => fs.readFileSync(file(name), "utf8"))).toEqual(["one\n", "one\n"]);
  });

  it("restores only the project's folder when the repository is larger", async () => {
    const dir = repo();
    const project = path.join(dir, "app");
    fs.mkdirSync(project);
    fs.writeFileSync(path.join(project, "a.txt"), "one\n");
    const ref = checkpointRef("s", 1);
    await captureCheckpoint(project, ref);
    fs.writeFileSync(path.join(project, "a.txt"), "two\n");
    fs.writeFileSync(path.join(dir, "kept.txt"), "outside\n");
    expect((await restoreCheckpoint(project, ref)).ok).toBe(true);
    expect(fs.readFileSync(path.join(project, "a.txt"), "utf8")).toBe("one\n");
    expect(fs.readFileSync(path.join(dir, "kept.txt"), "utf8")).toBe("outside\n");
  });

  it("restores more files than a command line can name", { timeout: 60_000 }, async () => {
    const dir = repo();
    const folder = path.join(dir, "a-folder-with-a-rather-long-name-".repeat(5));
    fs.mkdirSync(folder);
    const names = Array.from({ length: 3_000 }, (_, index) => path.join(folder, `${"x".repeat(180)}-${index}.txt`));
    for (const name of names) fs.writeFileSync(name, "one\n");
    const ref = checkpointRef("s", 1);
    await captureCheckpoint(dir, ref);
    for (const name of names) fs.writeFileSync(name, "two\n");
    expect(await restoreCheckpoint(dir, ref)).toMatchObject({ ok: true });
    expect(names.every((name) => fs.readFileSync(name, "utf8") === "one\n")).toBe(true);
  });

  it("restores an empty checkpoint before the first commit", async () => {
    const dir = repo(false);
    const ref = checkpointRef("empty", 1);
    expect((await captureCheckpoint(dir, ref)).ok).toBe(true);
    fs.writeFileSync(path.join(dir, "new.txt"), "later\n");
    expect((await restoreCheckpoint(dir, ref)).ok).toBe(true);
    expect(fs.existsSync(path.join(dir, "new.txt"))).toBe(false);
  });

  it("refuses a missing checkpoint instead of emptying the worktree", async () => {
    const dir = repo();
    fs.writeFileSync(path.join(dir, "kept.txt"), "still here\n");
    const result = await restoreCheckpoint(dir, checkpointRef("gone", 4));
    expect(result.ok).toBe(false);
    expect(fs.readFileSync(path.join(dir, "kept.txt"), "utf8")).toBe("still here\n");
  });
});

describe("a new file too large for a snapshot", () => {
  it("stays out of the repository and in place through a restore, and is named", async () => {
    const dir = repo();
    const ref = "refs/capsule/checkpoints/large";
    fs.writeFileSync(path.join(dir, "small.txt"), "one");
    fs.writeFileSync(path.join(dir, "data[1].db"), "x");
    // Sparse, so it takes no real space.
    fs.truncateSync(path.join(dir, "data[1].db"), SNAPSHOT_FILE_BYTES + 1);
    const saved = await captureCheckpoint(dir, ref, { skipLarge: true });
    expect(saved.revision?.unsavedFiles).toEqual(["data[1].db"]);
    expect(git(dir, ["ls-tree", "-r", "--name-only", ref]).stdout).toContain("small.txt");
    expect(git(dir, ["ls-tree", "-r", "--name-only", ref]).stdout).not.toContain("data[1].db");
    fs.writeFileSync(path.join(dir, "small.txt"), "two");
    const restored = await restoreCheckpoint(dir, ref);
    expect(restored.ok).toBe(true);
    expect(restored.detail).toContain("data[1].db is too large for a snapshot and stayed as it is.");
    expect(fs.readFileSync(path.join(dir, "small.txt"), "utf8")).toBe("one");
    expect(fs.statSync(path.join(dir, "data[1].db")).size).toBe(SNAPSHOT_FILE_BYTES + 1);
  });

  it("is saved when the snapshot stands in for the folder", async () => {
    const dir = repo();
    fs.writeFileSync(path.join(dir, "data.db"), "x");
    fs.truncateSync(path.join(dir, "data.db"), SNAPSHOT_FILE_BYTES + 1);
    const saved = await captureCheckpoint(dir, "refs/capsule/checkpoints/whole");
    expect(saved.revision?.unsavedFiles).toBeUndefined();
    expect(git(dir, ["ls-tree", "-r", "--name-only", "refs/capsule/checkpoints/whole"]).stdout).toContain("data.db");
  });
});

it("removes an index an earlier crash left behind, never one that may be in use", async () => {
  const dir = repo();
  const id = "123e4567-e89b-42d3-a456-426614174000";
  const [old, recent, other] = [`capsule-checkpoint-index-${id}`, `capsule-restore-index-${id}`, "capsule-notes"].map((name) => path.join(dir, ".git", name));
  for (const file of [old!, recent!, other!]) fs.writeFileSync(file, "");
  const past = new Date(Date.now() - 2 * 60 * 60_000);
  fs.utimesSync(old!, past, past); fs.utimesSync(other!, past, past);
  await captureCheckpoint(dir, "refs/capsule/checkpoints/tidy");
  expect([old!, recent!, other!].map((file) => fs.existsSync(file))).toEqual([false, true, true]);
});

describe("deleteCheckpoints", () => {
  it("removes only the named session's refs", async () => {
    const dir = repo();
    await captureCheckpoint(dir, checkpointRef("keep", 1));
    await captureCheckpoint(dir, checkpointRef("drop", 1));
    await captureCheckpoint(dir, checkpointRef("drop", 2));

    expect(await deleteCheckpoints(dir, "drop")).toBe(2);
    expect(await hasCheckpoint(dir, checkpointRef("drop", 1))).toBe(false);
    expect(await hasCheckpoint(dir, checkpointRef("keep", 1))).toBe(true);
  });
});

describe("previewCheckpoint whitespace", () => {
  it("leaves whitespace-only edits out of a saved turn when asked", { timeout: 20_000 }, async () => {
    const dir = repo();
    const from = checkpointRef("spaces", 1);
    const to = checkpointRef("spaces", 2);
    fs.writeFileSync(path.join(dir, "code.ts"), "if (a) {\nreturn 1;\n}\n");
    await captureCheckpoint(dir, from);
    fs.writeFileSync(path.join(dir, "code.ts"), "if (a) {\n  return 1;\n}\n");
    fs.writeFileSync(path.join(dir, "kept.txt"), "two\n");
    await captureCheckpoint(dir, to);
    const plain = parseUnifiedDiff((await previewCheckpoint(dir, to, from)).patch);
    expect(plain.find((file) => file.path === "code.ts")?.additions).toBe(1);
    const ignored = parseUnifiedDiff((await previewCheckpoint(dir, to, from, { ignoreWhitespace: true })).patch);
    expect(ignored.find((file) => file.path === "code.ts")?.hunks ?? []).toHaveLength(0);
    expect(ignored.find((file) => file.path === "kept.txt")?.additions).toBe(1);
  });
});

describe("a folder that matches its last commit", () => {
  it("is captured as the commit's own tree, without hashing its files", async () => {
    const dir = repo();
    // A blob no commit holds would be written by reading the files; the count shows none was.
    const objects = () => git(dir, ["count-objects", "-v"]).stdout.match(/^count: (\d+)/m)![1];
    const before = Number(objects());
    const saved = await captureCheckpoint(dir, checkpointRef("clean", 1));
    expect(saved.revision?.tree).toBe(git(dir, ["rev-parse", "HEAD^{tree}"]).stdout.trim());
    expect(Number(objects())).toBeLessThanOrEqual(before + 1);
  });

  it.each(["changed", "untracked", "told to be ignored"])("is still read in full when a file is %s", async (how) => {
    const dir = repo();
    if (how === "told to be ignored") git(dir, ["update-index", "--assume-unchanged", "kept.txt"]);
    fs.writeFileSync(path.join(dir, how === "untracked" ? "new.txt" : "kept.txt"), "two\n");
    const ref = checkpointRef("dirty", 1);
    const saved = await captureCheckpoint(dir, ref);
    expect(saved.revision?.tree).not.toBe(git(dir, ["rev-parse", "HEAD^{tree}"]).stdout.trim());
    expect(git(dir, ["show", `${ref}:${how === "untracked" ? "new.txt" : "kept.txt"}`]).stdout).toBe("two\n");
  });
});

describe.skipIf(process.platform === "win32")("the repository's own hooks", () => {
  it("does not run them for Capsule's saved turns", async () => {
    const dir = repo();
    const log = path.join(dir, "..", `${path.basename(dir)}-hook.log`);
    made.push(log);
    fs.writeFileSync(path.join(dir, ".git", "hooks", "reference-transaction"), `#!/bin/sh\necho ran >> "${log}"\nexit 1\n`, { mode: 0o755 });
    fs.writeFileSync(path.join(dir, "kept.txt"), "two\n");
    const ref = checkpointRef("hooked", 1);
    expect(await captureCheckpoint(dir, ref)).toMatchObject({ ok: true });
    expect(await copyCheckpointRef(dir, ref, checkpointRef("copy", 1))).toBe(true);
    expect(await deleteCheckpoints(dir, "hooked")).toBe(1);
    await deleteCheckpointRef(dir, checkpointRef("copy", 1));
    expect(await hasCheckpoint(dir, checkpointRef("copy", 1))).toBe(false);
    expect(fs.existsSync(log)).toBe(false);
  });
});

describe("a snapshot of a folder with changes", () => {
  /** What Git makes of the folder when it reads every file, starting from nothing but the last commit. */
  const readInFull = (dir: string, root = dir) => {
    const env = { ...process.env, GIT_INDEX_FILE: path.join(root, ".git", "full-read") };
    for (const args of [["read-tree", "HEAD"], ["add", "-A", "--", "."]]) spawnSync("git", args, { cwd: dir, env });
    const tree = spawnSync("git", ["write-tree"], { cwd: dir, env, encoding: "utf8" }).stdout.trim();
    fs.rmSync(env.GIT_INDEX_FILE, { force: true });
    return tree;
  };

  const holding = (files: Record<string, string>) => {
    const dir = repo(false);
    for (const [name, text] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true }); fs.writeFileSync(path.join(dir, name), text); }
    git(dir, ["add", "-A"]); git(dir, ["commit", "-qm", "init"]);
    return dir;
  };

  it("reads only the files that changed", async () => {
    const files = Object.fromEntries(Array.from({ length: 12 }, (_, index) => [`f${index}.txt`, `${index}\n`]));
    const dir = holding(files);
    const log = path.join(dir, ".git", "read.log");
    git(dir, ["config", "filter.count.clean", `sh -c 'echo read >> "${log}"; cat'`]);
    fs.writeFileSync(path.join(dir, ".gitattributes"), "*.txt filter=count\n");
    git(dir, ["add", "-A"]); git(dir, ["commit", "-qm", "filter"]);
    const settled = new Date(Date.now() - 60_000);
    for (const name of Object.keys(files)) fs.utimesSync(path.join(dir, name), settled, settled);
    git(dir, ["update-index", "-q", "--refresh"]);
    fs.writeFileSync(path.join(dir, "f3.txt"), "changed\n");
    fs.rmSync(log, { force: true });
    const saved = await captureCheckpoint(dir, checkpointRef("s", 1));
    expect(fs.readFileSync(log, "utf8").trim().split("\n").length).toBeLessThan(6);
    expect(saved.revision?.tree).toBe(readInFull(dir));
  });

  it.each(["staged then changed again", "a conflict", "an edit in the same second", "a new mode, a deletion and a link", "intent to add", "a split index", "a hidden change"])("saves the same as reading everything: %s", async (how) => {
    const dir = holding({ "a.txt": "one\n", "b.txt": "two\n", "gone.txt": "bye\n", "dir/c.txt": "three\n" });
    const file = (name: string) => path.join(dir, name);
    if (how.startsWith("staged")) { fs.writeFileSync(file("a.txt"), "staged\n"); git(dir, ["add", "a.txt"]); fs.writeFileSync(file("a.txt"), "later\n"); }
    if (how === "a conflict") {
      git(dir, ["checkout", "-qb", "side"]); fs.writeFileSync(file("a.txt"), "side\n"); git(dir, ["commit", "-qam", "side"]);
      git(dir, ["checkout", "-q", "main"]); fs.writeFileSync(file("a.txt"), "main\n"); git(dir, ["commit", "-qam", "main"]);
      git(dir, ["merge", "side"]);
      expect(git(dir, ["ls-files", "-u"]).stdout).not.toBe("");
    }
    if (how.startsWith("an edit")) { git(dir, ["update-index", "-q", "--refresh"]); fs.writeFileSync(file("a.txt"), "two\n"); }
    if (how.startsWith("a new mode")) { fs.chmodSync(file("b.txt"), 0o755); fs.rmSync(file("gone.txt")); fs.rmSync(file("dir"), { recursive: true }); fs.symlinkSync("a.txt", file("dir")); }
    if (how === "intent to add") { fs.writeFileSync(file("new.txt"), "new\n"); git(dir, ["add", "-N", "new.txt"]); }
    if (how === "a split index") { git(dir, ["update-index", "--split-index"]); fs.writeFileSync(file("b.txt"), "split\n"); git(dir, ["add", "b.txt"]); fs.writeFileSync(file("a.txt"), "x\n"); }
    if (how === "a hidden change") { git(dir, ["update-index", "--assume-unchanged", "a.txt"]); fs.writeFileSync(file("a.txt"), "hidden\n"); fs.writeFileSync(file("b.txt"), "seen\n"); }
    const staged = git(dir, ["ls-files", "-s", "-v"]).stdout;
    const saved = await captureCheckpoint(dir, checkpointRef("s", 1));
    expect(saved.revision?.tree).toBe(readInFull(dir));
    expect(git(dir, ["ls-files", "-s", "-v"]).stdout).toBe(staged);
    expect(fs.readdirSync(path.join(dir, ".git")).filter((name) => name.startsWith("capsule-"))).toEqual([]);
  });

  /** A folder whose text files go through a filter that notes each one it reads. */
  const counting = (files: Record<string, string>, script = "") => {
    const dir = holding(files);
    const log = path.join(dir, ".git", "read.log");
    git(dir, ["config", "filter.count.clean", `sh -c '${script}echo read >> "${log}"; cat'`]);
    fs.writeFileSync(path.join(dir, ".gitattributes"), "*.txt filter=count\n");
    git(dir, ["add", "-A"]); git(dir, ["commit", "-qm", "filter"]);
    const settled = new Date(Date.now() - 60_000);
    const write = (name: string, text: string) => { fs.writeFileSync(path.join(dir, name), text); fs.utimesSync(path.join(dir, name), settled, settled); };
    for (const [name, text] of Object.entries(files)) write(name, text);
    git(dir, ["update-index", "-q", "--refresh"]);
    fs.rmSync(log, { force: true });
    const reads = () => { const count = fs.existsSync(log) ? fs.readFileSync(log, "utf8").trim().split("\n").length : 0; fs.rmSync(log, { force: true }); return count; };
    return { dir, write, reads };
  };

  it("does not read a changed or a new file again at the next turn", async () => {
    const { dir, write, reads } = counting({ "a.txt": "one\n", "b.txt": "two\n" });
    write("a.txt", "changed\n");
    write("new.txt", "new\n");
    write("staged.txt", "staged\n");
    git(dir, ["add", "staged.txt"]);
    const index = fs.readFileSync(path.join(dir, ".git", "index"));
    reads();
    const first = await captureCheckpoint(dir, checkpointRef("s", 1));
    expect(reads()).toBeGreaterThan(0);
    const second = await captureCheckpoint(dir, checkpointRef("s", 2));
    expect(reads()).toBe(0);
    expect(second.revision?.tree).toBe(first.revision?.tree);
    write("b.txt", "changed too\n");
    const third = await captureCheckpoint(dir, checkpointRef("s", 3));
    expect(reads()).toBe(1);
    expect(third.revision?.tree).toBe(readInFull(dir));
    expect(fs.readFileSync(path.join(dir, ".git", "index")).equals(index)).toBe(true);
  });

  it("lets a read that ran out of time finish, and uses it at the next turn", { timeout: 20_000 }, async () => {
    const { dir, write, reads } = counting({ "a.txt": "one\n" }, "sleep 1; ");
    write("a.txt", "changed\n");
    const late = await captureCheckpoint(dir, checkpointRef("s", 1), { timeout: 400 });
    expect(late).toMatchObject({ ok: false, detail: expect.stringContaining("took longer than") });
    expect(git(dir, ["rev-parse", "--verify", "--quiet", checkpointRef("s", 1)]).status).not.toBe(0);
    const saved = await captureCheckpoint(dir, checkpointRef("s", 1));
    expect(saved.ok).toBe(true);
    expect(reads()).toBe(1);
    expect(saved.revision?.tree).toBe(readInFull(dir));
    expect(fs.readdirSync(path.join(dir, ".git")).filter((name) => name.startsWith("capsule-"))).toEqual([]);
  });

  it("saves and restores the newest files while a read that ran out of time goes on", { timeout: 20_000 }, async () => {
    const { dir, write } = counting({ "a.txt": "one\n", "b.txt": "two\n" }, "sleep 1; ");
    const [turn, redo] = [checkpointRef("s", 1), checkpointRef("s", 2)];
    expect((await captureCheckpoint(dir, turn)).ok).toBe(true);
    write("a.txt", "changed\n");
    expect(await captureCheckpoint(dir, checkpointRef("s", 3), { timeout: 300 })).toMatchObject({ ok: false });
    // Written while Git is still reading the folder for the late snapshot.
    fs.writeFileSync(path.join(dir, "a.txt"), "changed again\n");
    fs.writeFileSync(path.join(dir, "new.md"), "new\n");
    expect((await captureCheckpoint(dir, redo)).ok).toBe(true);
    expect((await restoreCheckpoint(dir, turn)).ok).toBe(true);
    expect([fs.readFileSync(path.join(dir, "a.txt"), "utf8"), fs.existsSync(path.join(dir, "new.md"))]).toEqual(["one\n", false]);
    expect((await restoreCheckpoint(dir, redo)).ok).toBe(true);
    expect([fs.readFileSync(path.join(dir, "a.txt"), "utf8"), fs.readFileSync(path.join(dir, "new.md"), "utf8")]).toEqual(["changed again\n", "new\n"]);
  });

  it("starts over when Git has cleaned up a file only an earlier snapshot held", async () => {
    const dir = holding({ "a.txt": "one\n" });
    fs.writeFileSync(path.join(dir, "a.txt"), "changed\n");
    fs.utimesSync(path.join(dir, "a.txt"), new Date(Date.now() - 60_000), new Date(Date.now() - 60_000));
    const ref = checkpointRef("s", 1);
    const first = await captureCheckpoint(dir, ref);
    git(dir, ["update-ref", "-d", ref]);
    git(dir, ["prune", "--expire=now"]);
    expect(git(dir, ["cat-file", "-e", first.revision!.tree]).status).not.toBe(0);
    const again = await captureCheckpoint(dir, ref);
    expect(again.detail).toMatch(/^[0-9a-f]{40}$/);
    expect(again).toMatchObject({ ok: true, revision: { tree: first.revision!.tree } });
    expect(git(dir, ["show", `${ref}:a.txt`]).stdout).toBe("changed\n");
  });

  it.each([
    "a new file ignored since", "a staged file unstaged and ignored", "a file gone and back, ignored", "a folder that became a repository", "a new file renamed by case",
    "a file and a folder trading places", "a new mode", "a commit", "another branch", "a project folder after the whole", "a new file grown too large",
  ])("saves the same as reading everything after an earlier turn: %s", async (how) => {
    const dir = holding({ "a.txt": "one\n", "b.txt": "two\n", "gone.txt": "bye\n", "dir/c.txt": "three\n" });
    const file = (name: string) => path.join(dir, name);
    const write = (name: string, text: string) => { fs.mkdirSync(path.dirname(file(name)), { recursive: true }); fs.writeFileSync(file(name), text); };
    write("a.txt", "changed\n");
    write("New.txt", "new\n");
    write("later/inner.txt", "inner\n");
    if (how.startsWith("a staged")) { write(".gitignore", "*.key\n"); write("my.key", "key\n"); git(dir, ["add", "-f", "my.key"]); }
    if (how.startsWith("a file gone")) fs.rmSync(file("gone.txt"));
    await captureCheckpoint(dir, checkpointRef("s", 1), { skipLarge: true });
    expect(fs.readdirSync(path.join(dir, ".git", "capsule"))).toHaveLength(1);

    let cwd = dir;
    if (how.startsWith("a new file ignored")) write(".gitignore", "New.txt\nlater/\n");
    if (how.startsWith("a staged")) git(dir, ["rm", "-q", "--cached", "my.key"]);
    if (how.startsWith("a file gone")) { write("gone.txt", "back\n"); write(".gitignore", "gone.txt\n"); }
    if (how.startsWith("a folder that")) { git(file("later"), ["init", "-q"]); git(file("later"), ["-c", "user.email=a@example.test", "-c", "user.name=A", "commit", "-q", "--allow-empty", "-m", "inner"]); }
    if (how.startsWith("a new file renamed")) fs.renameSync(file("New.txt"), file("new.txt"));
    if (how.startsWith("a file and")) { fs.rmSync(file("b.txt")); write("b.txt/inside.txt", "in\n"); fs.rmSync(file("dir"), { recursive: true }); write("dir", "file\n"); }
    if (how === "a new mode") { fs.chmodSync(file("New.txt"), 0o755); fs.chmodSync(file("a.txt"), 0o755); }
    if (how === "a commit") { git(dir, ["add", "a.txt"]); git(dir, ["commit", "-qm", "a"]); write("b.txt", "changed\n"); }
    if (how === "another branch") { git(dir, ["checkout", "-qb", "side"]); git(dir, ["commit", "-qam", "side"]); git(dir, ["checkout", "-q", "main"]); write("b.txt", "changed\n"); }
    if (how.startsWith("a project")) { cwd = file("dir"); write("dir/c.txt", "changed\n"); }
    if (how.endsWith("too large")) fs.truncateSync(file("New.txt"), SNAPSHOT_FILE_BYTES + 1);
    const saved = await captureCheckpoint(cwd, checkpointRef("s", 2), { skipLarge: true });
    if (how.endsWith("too large")) {
      expect(saved.revision?.unsavedFiles).toEqual(["New.txt"]);
      fs.rmSync(file("New.txt"));
    }
    expect(saved.revision?.tree).toBe(readInFull(cwd, dir));
    expect(fs.readdirSync(path.join(dir, ".git", "capsule"))).toHaveLength(1);
    expect(fs.readdirSync(path.join(dir, ".git")).filter((name) => name.startsWith("capsule-"))).toEqual([]);
  });
});
