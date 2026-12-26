import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { appleGit } from "./apple-git.js";
import { ignoredPaths } from "./ignored.js";
import { FilesystemAdapter } from "./index.js";

const folders: string[] = [];
const folder = (prefix: string) => { const made = mkdtempSync(path.join(tmpdir(), prefix)); folders.push(made); return made; };
afterEach(() => {
  vi.restoreAllMocks(); vi.unstubAllEnvs();
  for (const made of folders.splice(0)) rmSync(made, { recursive: true, force: true });
});

const marks = (entries: { name: string; ignored?: true }[]) =>
  Object.fromEntries(entries.map((entry) => [entry.name, entry.ignored === true]));

describe("FilesystemAdapter.listForTree", () => {
  it("marks what the repository ignores and keeps everything listed", async () => {
    const root = folder("capsule-ignored-");
    spawnSync("git", ["init", "-q"], { cwd: root });
    writeFileSync(path.join(root, ".gitignore"), "dist/\nnode_modules\n.env\n");
    writeFileSync(path.join(root, ".env"), "TOKEN=x\n");
    mkdirSync(path.join(root, "dist"));
    writeFileSync(path.join(root, "dist", "app.js"), "\n");
    mkdirSync(path.join(root, "node_modules"));
    mkdirSync(path.join(root, "src"));
    writeFileSync(path.join(root, "src", "app.ts"), "\n");
    const adapter = new FilesystemAdapter(root);

    expect(marks(await adapter.listForTree())).toEqual({ ".env": true, ".git": false, ".gitignore": false, dist: true, node_modules: true, src: false });
    expect(marks(await adapter.listForTree("dist"))).toEqual({ "app.js": true });
    expect(marks(await adapter.listForTree("src"))).toEqual({ "app.ts": false });
  });

  it("falls back to the well-known build folders outside a repository", async () => {
    const root = folder("capsule-ignored-plain-");
    mkdirSync(path.join(root, "node_modules"));
    mkdirSync(path.join(root, "lib"));
    writeFileSync(path.join(root, "notes.md"), "\n");

    expect(marks(await new FilesystemAdapter(root).listForTree())).toEqual({ lib: false, node_modules: true, "notes.md": false });
  });

  it("starts no Git while the developer tools are missing", async () => {
    const root = folder("capsule-ignored-stub-");
    const bin = folder("capsule-ignored-bin-");
    writeFileSync(path.join(bin, "git"), `#!/bin/sh\necho started > "${bin}/started"\nexit 128\n`, { mode: 0o755 });
    vi.stubEnv("PATH", `${bin}${path.delimiter}${process.env.PATH}`);
    vi.spyOn(appleGit, "missing").mockResolvedValue(true);
    expect([...await ignoredPaths(root, ["dist", "src"])]).toEqual(["dist"]);
    expect(existsSync(path.join(bin, "started"))).toBe(false);
  });

  it("falls back quietly when Git leaves before it has read every name", async () => {
    const root = folder("capsule-ignored-early-");
    const failures: unknown[] = [];
    const record = (error: unknown) => { failures.push(error); };
    process.on("uncaughtException", record);
    try {
      // More than a pipe holds, so the write is still going when Git finds no repository and exits.
      const names = Array.from({ length: 60_000 }, (_, index) => `file-${index}.txt`);
      expect([...await ignoredPaths(root, [...names, "node_modules"])]).toEqual(["node_modules"]);
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(failures).toEqual([]);
    } finally { process.off("uncaughtException", record); }
  });
});
