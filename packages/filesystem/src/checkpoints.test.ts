import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { parseUnifiedDiff } from "@capsule/shared";
import { previewCheckpoint, CHECKPOINT_PATCH_BYTES } from "./checkpoint-preview.js";
import {
  captureCheckpoint,
  checkpointNumstat,
  checkpointRef,
  deleteCheckpoints,
  diffCheckpoints,
  hasCheckpoint,
  restoreCheckpoint,
} from "./checkpoints.js";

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

  it("works before the first commit", async () => {
    const dir = repo(false);
    fs.writeFileSync(path.join(dir, "first.txt"), "1\n");
    const ref = checkpointRef("s1", 1);
    expect((await captureCheckpoint(dir, ref)).ok).toBe(true);
    expect(await hasCheckpoint(dir, ref)).toBe(true);
  });

  it("reports rather than throws outside a repository", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "capsule-plain-"));
    made.push(dir);
    const result = await captureCheckpoint(dir, checkpointRef("s1", 1));
    expect(result.ok).toBe(false);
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
    const legacy = parseUnifiedDiff(await diffCheckpoints(dir, to, from));
    expect(legacy.map((file) => file.path)).toEqual(["binary.dat", "kept.txt", "new empty.txt"]);
    expect(legacy.find((file) => file.path === "new empty.txt")?.oldPath).toBe("removed empty.txt");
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

    const scoped = (await checkpointNumstat(dir, second, first)).map((entry) => entry.path);
    expect(scoped).toEqual(["turn2.txt"]);

    const patch = await diffCheckpoints(dir, second, first);
    expect(patch).toContain("turn2.txt");
    expect(patch).not.toContain("turn1.txt");
  });

  it("counts a binary file as zero rather than NaN", async () => {
    const dir = repo();
    const first = checkpointRef("s1", 1);
    await captureCheckpoint(dir, first);
    fs.writeFileSync(path.join(dir, "blob.bin"), Buffer.from([0, 1, 2, 0, 3]));
    const second = checkpointRef("s1", 2);
    await captureCheckpoint(dir, second);

    const entry = (await checkpointNumstat(dir, second, first)).find((row) => row.path === "blob.bin");
    expect(entry).toBeDefined();
    expect(Number.isNaN(entry!.added)).toBe(false);
    expect(entry!.added).toBe(0);
  });

  it("reports missing checkpoints instead of an authoritative empty diff", async () => {
    const dir = repo();
    await expect(diffCheckpoints(dir, checkpointRef("nope", 9))).rejects.toThrow(/checkpoint is unavailable/);
    await expect(checkpointNumstat(dir, checkpointRef("nope", 9))).rejects.toThrow(/checkpoint is unavailable/);
  });

  it("reports a failed Git diff instead of returning a clean turn", async () => {
    const dir = repo();
    const ref = checkpointRef("failed-read", 1);
    await captureCheckpoint(dir, ref);
    fs.writeFileSync(path.join(dir, "kept.txt"), "changed\n");
    git(dir, ["config", "diff.algorithm", "not-an-algorithm"]);
    await expect(diffCheckpoints(dir, ref)).rejects.toThrow(/Could not read the saved diff/);
    await expect(checkpointNumstat(dir, ref)).rejects.toThrow(/Could not read the changed files/);
  });

  it("never substitutes the live worktree for a missing base checkpoint", async () => {
    const dir = repo();
    const ref = checkpointRef("base", 2);
    await captureCheckpoint(dir, ref);
    fs.writeFileSync(path.join(dir, "kept.txt"), "unrelated live edit\n");
    await expect(diffCheckpoints(dir, ref, checkpointRef("base", 1))).rejects.toThrow(/base checkpoint is unavailable/);
    await expect(checkpointNumstat(dir, ref, checkpointRef("base", 1))).rejects.toThrow(/base checkpoint is unavailable/);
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
    expect((await restoreCheckpoint(dir, ref)).ok).toBe(true);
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

  it("restores an empty checkpoint before the first commit", async () => {
    const dir = repo(false);
    const ref = checkpointRef("empty", 1);
    expect((await captureCheckpoint(dir, ref)).ok).toBe(true);
    fs.writeFileSync(path.join(dir, "new.txt"), "later\n");
    expect((await restoreCheckpoint(dir, ref)).ok).toBe(true);
    expect(fs.existsSync(path.join(dir, "new.txt"))).toBe(false);
  });
  it("puts back an edited file and removes one created afterwards", async () => {
    const dir = repo();
    fs.writeFileSync(path.join(dir, "kept.txt"), "original\n");
    const ref = checkpointRef("s1", 1);
    await captureCheckpoint(dir, ref);

    fs.writeFileSync(path.join(dir, "kept.txt"), "changed by the agent\n");
    fs.writeFileSync(path.join(dir, "added-later.txt"), "new\n");

    expect((await restoreCheckpoint(dir, ref)).ok).toBe(true);
    expect(fs.readFileSync(path.join(dir, "kept.txt"), "utf8")).toBe("original\n");
    expect(fs.existsSync(path.join(dir, "added-later.txt"))).toBe(false);
  });

  it("refuses a missing checkpoint instead of emptying the worktree", async () => {
    const dir = repo();
    fs.writeFileSync(path.join(dir, "kept.txt"), "still here\n");
    const result = await restoreCheckpoint(dir, checkpointRef("gone", 4));
    expect(result.ok).toBe(false);
    expect(fs.readFileSync(path.join(dir, "kept.txt"), "utf8")).toBe("still here\n");
  });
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

  it("says a folder without Git has nothing to save", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "capsule-ckpt-"));
    made.push(dir);
    await expect(captureCheckpoint(dir, checkpointRef("none", 1))).resolves.toMatchObject({ ok: false, notRepository: true });
  });
});
