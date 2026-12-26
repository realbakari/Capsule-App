import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { commitChanges, discardFile, readGitStatus, stageFile, unstageFile } from "./git.js";
import { applyHunk } from "./git-hunks.js";

let root: string;
let project: string;
const git = (...args: string[]) => execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
const read = (name: string) => readFileSync(path.join(root, name), "utf8");
const write = (name: string, text: string) => writeFileSync(path.join(root, name), text);

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), "capsule-file-actions-"));
  project = path.join(root, "sub");
  mkdirSync(project);
  git("init", "-q"); git("config", "user.name", "Test"); git("config", "user.email", "test@example.test");
  write("README.md", "root\n"); write("sub/README.md", "nested\n");
  git("add", "."); git("commit", "-qm", "initial");
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

it("says where a nested project sits, so its own files can be told from the repository's", async () => {
  write("sub/README.md", "nested edit\n");
  expect(await readGitStatus(project)).toMatchObject({ prefix: "sub/", files: [{ path: "sub/README.md" }] });
  expect(await readGitStatus(root)).not.toHaveProperty("prefix");
});

it("discards the file Review names, not its namesake in the project's subfolder", async () => {
  write("README.md", "root edit\n"); write("sub/README.md", "nested edit\n");
  expect((await readGitStatus(project)).files.map((file) => file.path)).toEqual(["README.md", "sub/README.md"]);
  expect(await discardFile(project, "README.md")).toMatchObject({ ok: true });
  expect(read("README.md")).toBe("root\n");
  expect(read("sub/README.md")).toBe("nested edit\n");
  expect(await discardFile(project, "sub/README.md")).toMatchObject({ ok: true });
  expect(read("sub/README.md")).toBe("nested\n");
});

it("deletes only the untracked file that was named", async () => {
  write("notes.txt", "root\n"); write("sub/notes.txt", "nested\n");
  expect(await discardFile(project, "notes.txt")).toMatchObject({ ok: true });
  expect(existsSync(path.join(root, "notes.txt"))).toBe(false);
  expect(read("sub/notes.txt")).toBe("nested\n");
});

it("deletes an untracked file whose name starts with two dots", async () => {
  write("..notes", "mine\n");
  expect(await discardFile(root, "..notes")).toEqual({ ok: true, detail: "Removed ..notes." });
  expect(existsSync(path.join(root, "..notes"))).toBe(false);
});

it("stages, commits and counts by repository path from a subfolder", async () => {
  write("README.md", "root edit\n"); write("sub/README.md", "nested edit\n"); write("new.txt", "one\ntwo\n");
  expect((await readGitStatus(project)).files.find((file) => file.path === "new.txt")?.added).toBe(2);
  expect(await stageFile(project, "README.md")).toMatchObject({ ok: true });
  expect(git("diff", "--cached", "--name-only").trim()).toBe("README.md");
  expect(await commitChanges(project, "nested", { paths: ["sub/README.md"] })).toMatchObject({ ok: true });
  expect(git("show", "--format=", "--name-only", "HEAD").trim()).toBe("sub/README.md");
  expect(git("diff", "--cached", "--name-only").trim()).toBe("README.md");
});

it("applies a hunk to a file outside the project's subfolder", async () => {
  write("README.md", "root edit\n");
  const patch = git("diff", "README.md");
  expect(await applyHunk(project, { worktree: { patch, reverse: true } })).toMatchObject({ ok: true });
  expect(read("README.md")).toBe("root\n");
});

it("discards staged edits too, so the next commit cannot bring them back", async () => {
  write("README.md", "staged\n"); git("add", "README.md"); write("README.md", "later\n");
  write("added.txt", "new\n"); git("add", "added.txt");
  expect(await discardFile(root, "README.md")).toMatchObject({ ok: true });
  expect(await discardFile(root, "added.txt")).toMatchObject({ ok: true });
  expect(git("status", "--porcelain")).toBe("");
  expect(read("README.md")).toBe("root\n");
});

it("restores both sides of a staged rename without touching a recreated original", async () => {
  git("mv", "README.md", "GUIDE.md");
  expect(await discardFile(root, "GUIDE.md")).toMatchObject({ ok: true });
  expect(git("status", "--porcelain")).toBe("");
  git("mv", "README.md", "GUIDE.md"); write("README.md", "written again\n");
  expect(await discardFile(root, "GUIDE.md")).toMatchObject({ ok: true });
  expect(read("README.md")).toBe("written again\n");
  expect(existsSync(path.join(root, "GUIDE.md"))).toBe(false);
});

it("restores a committed file that was only removed from the index", async () => {
  git("rm", "--cached", "-q", "README.md"); write("README.md", "edited\n");
  expect(await discardFile(root, "README.md")).toMatchObject({ ok: true });
  expect(read("README.md")).toBe("root\n");
  expect(git("status", "--porcelain")).toBe("");
});

it("refuses to delete a staged file before the first commit", async () => {
  git("update-ref", "-d", "HEAD");
  expect(await discardFile(root, "README.md")).toMatchObject({ ok: false });
  expect(read("README.md")).toBe("root\n");
});

it("refuses part of a file it cannot read as UTF-8 instead of damaging it", async () => {
  writeFileSync(path.join(root, "latin.txt"), Buffer.from([0x63, 0x61, 0x66, 0xe9, 0x0a]));
  git("add", "."); git("commit", "-qm", "latin");
  const edited = Buffer.from([0x63, 0x61, 0x66, 0xe9, 0x73, 0x0a]);
  writeFileSync(path.join(root, "latin.txt"), edited);
  const result = await applyHunk(root, { index: { patch: git("diff", "latin.txt"), reverse: false } });
  expect(result).toMatchObject({ ok: false, detail: expect.stringContaining("not UTF-8") });
  expect(git("diff", "--cached", "--name-only")).toBe("");
  expect(readFileSync(path.join(root, "latin.txt")).equals(edited)).toBe(true);
});

it("does not clear a folder made where a committed file was", async () => {
  writeFileSync(path.join(root, "swap"), "file\n");
  git("add", "."); git("commit", "-qm", "swap");
  rmSync(path.join(root, "swap"));
  mkdirSync(path.join(root, "swap"));
  writeFileSync(path.join(root, "swap", "inner"), "work\n");
  expect(await discardFile(root, "swap")).toMatchObject({ ok: false, detail: expect.stringContaining("is a folder now") });
  expect(readFileSync(path.join(root, "swap", "inner"), "utf8")).toBe("work\n");
});

it("unstages a whole file and leaves what is on disk", async () => {
  writeFileSync(path.join(root, "logo.bin"), Buffer.from([0, 1, 2, 3])); write("README.md", "edited\n"); write("sub/README.md", "nested edit\n");
  git("add", ".");
  expect(await unstageFile(project, "logo.bin")).toMatchObject({ ok: true });
  expect(await unstageFile(project, "README.md")).toMatchObject({ ok: true });
  expect(git("diff", "--cached", "--name-only").trim()).toBe("sub/README.md");
  expect(read("README.md")).toBe("edited\n");
  expect(readFileSync(path.join(root, "logo.bin"))).toHaveLength(4);
});

it("unstages both names of a staged rename", async () => {
  git("mv", "README.md", "GUIDE.md");
  expect(await unstageFile(root, "GUIDE.md")).toMatchObject({ ok: true });
  expect(git("diff", "--cached", "--name-only")).toBe("");
  expect(read("GUIDE.md")).toBe("root\n");
});

it("unstages a file before the first commit", async () => {
  git("update-ref", "-d", "HEAD");
  expect(await unstageFile(root, "README.md")).toMatchObject({ ok: true });
  expect(git("ls-files").trim()).toBe("sub/README.md");
  expect(read("README.md")).toBe("root\n");
});
