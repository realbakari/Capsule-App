import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  checkoutBranch,
  commitChanges,
  FilesystemAdapter,
  readGitDiff,
  readGitStatus,
  searchContents,
} from "./index.js";

describe("FilesystemAdapter", () => {
  it("lists project files and rejects escapes", () => {
    const root = mkdtempSync(path.join(tmpdir(), "capsule-fs-"));
    writeFileSync(path.join(root, "README.md"), "# Demo\n");
    const adapter = new FilesystemAdapter(root);
    expect(adapter.list().some((entry) => entry.name === "README.md")).toBe(true);
    expect(adapter.read("README.md")).toContain("Demo");
    expect(() => adapter.read("../secret.txt")).toThrow(/outside/);
  });

  it.skipIf(process.platform === "win32")("lists linked files and folders as what they point to", () => {
    const base = mkdtempSync(path.join(tmpdir(), "capsule-links-"));
    try {
      const root = path.join(base, "project");
      mkdirSync(path.join(root, "packages"), { recursive: true });
      writeFileSync(path.join(root, "GUIDE.md"), "# Guide\n");
      writeFileSync(path.join(root, "packages", "a.ts"), "export {}\n");
      writeFileSync(path.join(base, "secret.txt"), "outside\n");
      symlinkSync("GUIDE.md", path.join(root, "LINK.md"));
      symlinkSync("packages", path.join(root, "linked"));
      symlinkSync("../secret.txt", path.join(root, "outside.txt"));
      symlinkSync("gone.txt", path.join(root, "broken.txt"));
      const adapter = new FilesystemAdapter(root);
      const entries = Object.fromEntries(adapter.list().map((entry) => [entry.name, entry]));
      expect(entries["LINK.md"]).toEqual({ name: "LINK.md", path: "LINK.md", type: "file", link: "inside" });
      expect(entries.linked).toEqual({ name: "linked", path: "linked", type: "directory", link: "inside" });
      expect(entries["outside.txt"]).toMatchObject({ type: "file", link: "outside" });
      expect(entries["broken.txt"]).toMatchObject({ type: "file", link: "broken" });
      expect(entries["GUIDE.md"]).not.toHaveProperty("link");
      expect(adapter.list("linked")).toEqual([{ name: "a.ts", path: "linked/a.ts", type: "file" }]);
      expect(adapter.read("LINK.md")).toContain("Guide");
      expect(() => adapter.read("outside.txt")).toThrow(/outside/);
    } finally { rmSync(base, { recursive: true, force: true }); }
  });

  it("searches nested files and skips node_modules", async () => {
    const root = mkdtempSync(path.join(tmpdir(), "capsule-search-"));
    writeFileSync(path.join(root, "README.md"), "# Demo\n");
    mkdirSync(path.join(root, "src"));
    writeFileSync(path.join(root, "src", "app.ts"), "export {}\n");
    const adapter = new FilesystemAdapter(root);
    const hits = await adapter.search("app");
    expect(hits.some((entry) => entry.path.endsWith("app.ts"))).toBe(true);
    expect((await adapter.search("README")).some((entry) => entry.name === "README.md")).toBe(true);
  });

  it("reports git changes, branches, and diffs", async () => {
    const root = mkdtempSync(path.join(tmpdir(), "capsule-git-"));
    spawnSync("git", ["init"], { cwd: root, encoding: "utf8" });
    spawnSync("git", ["config", "user.email", "dev@capsule.local"], { cwd: root });
    spawnSync("git", ["config", "user.name", "Capsule"], { cwd: root });
    writeFileSync(path.join(root, "README.md"), "one\n");
    spawnSync("git", ["add", "."], { cwd: root });
    spawnSync("git", ["commit", "-m", "init"], { cwd: root });
    writeFileSync(path.join(root, "README.md"), "two\n");
    const status = await readGitStatus(root);
    expect(status.isRepo).toBe(true);
    expect(status.dirty).toBe(true);
    expect(status.files.some((item) => item.path.includes("README.md"))).toBe(true);
    expect(status.branches.length).toBeGreaterThan(0);
    expect(await readGitDiff(root, "README.md")).toContain("two");
    writeFileSync(path.join(root, "capsule.json"), "{\n  \"name\": \"test\"\n}\n");
    const withUntracked = await readGitStatus(root);
    const untrackedFile = withUntracked.files.find((f) => f.path === "capsule.json");
    expect(untrackedFile?.code.trim()).toBe("??");
    expect(untrackedFile?.added).toBe(3);
    spawnSync("git", ["checkout", "-b", "feature"], { cwd: root });
    const switched = await checkoutBranch(root, status.branch ?? "HEAD");
    expect(switched.ok).toBe(true);
    writeFileSync(path.join(root, "README.md"), "three\n");
    const committed = await commitChanges(root, "update readme", { paths: ["README.md", "capsule.json"] });
    expect(committed.ok).toBe(true);
    expect((await readGitStatus(root)).dirty).toBe(false);
    expect((await searchContents(root, "three")).hits.some((hit) => hit.path.includes("README"))).toBe(true);
  });

  it("ignores whitespace-only working-tree edits when asked", { timeout: 20_000 }, async () => {
    const root = mkdtempSync(path.join(tmpdir(), "capsule-git-ws-"));
    spawnSync("git", ["init"], { cwd: root });
    spawnSync("git", ["config", "user.email", "dev@capsule.local"], { cwd: root });
    spawnSync("git", ["config", "user.name", "Capsule"], { cwd: root });
    writeFileSync(path.join(root, "README.md"), "one\n");
    spawnSync("git", ["add", "."], { cwd: root });
    spawnSync("git", ["commit", "-m", "init"], { cwd: root });
    writeFileSync(path.join(root, "README.md"), "  one\n");
    expect(await readGitDiff(root, "README.md")).toContain("+  one");
    expect(await readGitDiff(root, "README.md", { ignoreWhitespace: true })).not.toContain("+  one");
  });
});
