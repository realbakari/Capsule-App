import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { clearFileIndex, projectFiles, rankFiles, readProjectFiles, scorePath } from "./file-index.js";

function repo(): string {
  const dir = mkdtempSync(path.join(tmpdir(), "capsule-index-"));
  execFileSync("git", ["init", "-q"], { cwd: dir });
  mkdirSync(path.join(dir, "src/features/threads/git"), { recursive: true });
  mkdirSync(path.join(dir, "node_modules/left-pad"), { recursive: true });
  mkdirSync(path.join(dir, "build"), { recursive: true });
  writeFileSync(path.join(dir, ".gitignore"), "build/\nnode_modules/\n");
  writeFileSync(path.join(dir, "README.md"), "hi\n");
  writeFileSync(path.join(dir, "src/index.ts"), "x\n");
  writeFileSync(path.join(dir, "src/features/threads/git/GitCommitSheet.tsx"), "x\n");
  writeFileSync(path.join(dir, "node_modules/left-pad/index.js"), "x\n");
  writeFileSync(path.join(dir, "build/index.js"), "x\n");
  return dir;
}

describe("what a project's files are", () => {
  it("honours the project's own ignore rules rather than a list in our source", async () => {
    // The old walk skipped a hardcoded set of directory names. A project that
    // ignores something else — target, .venv, a vendored checkout — got it
    // indexed anyway, and one that tracks a "build" directory lost it.
    const files = await readProjectFiles(repo());
    expect(files).toContain("README.md");
    expect(files).toContain("src/features/threads/git/GitCommitSheet.tsx");
    expect(files.some((file) => file.startsWith("node_modules/"))).toBe(false);
    expect(files.some((file) => file.startsWith("build/"))).toBe(false);
  });

  it("leaves out a tracked file that was deleted from the folder", async () => {
    const dir = repo();
    execFileSync("git", ["add", "README.md", "src/index.ts"], { cwd: dir });
    rmSync(path.join(dir, "README.md"));
    const files = await readProjectFiles(dir);
    expect(files).not.toContain("README.md");
    expect(files).toContain("src/index.ts");
  });

  it("still lists a folder that is not a repository", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "capsule-plain-"));
    mkdirSync(path.join(dir, "node_modules"), { recursive: true });
    writeFileSync(path.join(dir, "notes.md"), "x\n");
    writeFileSync(path.join(dir, "node_modules/pkg.js"), "x\n");
    expect(await readProjectFiles(dir)).toEqual(["notes.md"]);
  });

  it("reads the tree once and answers from memory after that", async () => {
    const dir = repo();
    clearFileIndex();
    const first = await projectFiles(dir, 1_000);
    writeFileSync(path.join(dir, "added-after.ts"), "x\n");
    expect(await projectFiles(dir, 1_100)).toBe(first);
    // And reads again once the listing is stale.
    expect(await projectFiles(dir, 1_000_000)).toContain("added-after.ts");
  });
});

describe("ranking", () => {
  const files = [
    "apps/web/src/components/chat/index.ts",
    "apps/web/src/index.ts",
    "index.ts",
    "packages/shared/src/composerDraftStore.ts",
    "docs/indexing.md",
  ];

  it("puts an exact file name first, then a prefix, then the rest", () => {
    // Walk order is not an answer: "index" used to return whichever files the
    // walk reached first.
    expect(rankFiles(files, "index.ts").map((file) => file.path)).toEqual([
      "index.ts",
      "apps/web/src/index.ts",
      "apps/web/src/components/chat/index.ts",
    ]);
  });

  it("matches a path typed with separators", () => {
    expect(rankFiles(files, "shared/composer")[0]?.path).toBe(
      "packages/shared/src/composerDraftStore.ts",
    );
  });

  it("says nothing rather than everything for a query that matches nothing", () => {
    expect(rankFiles(files, "zzz")).toEqual([]);
  });

  it("reads a pasted line and column when no file is named that way", () => {
    expect(rankFiles(files, "chat/index.ts:3")).toEqual([{ path: "apps/web/src/components/chat/index.ts", name: "index.ts", line: 3 }]);
    expect(rankFiles(files, " chat/index.ts:3:14 ")).toEqual([{ path: "apps/web/src/components/chat/index.ts", name: "index.ts", line: 3 }]);
    expect(rankFiles(files, "zzz:3")).toEqual([]);
    expect(rankFiles(files, ":3")).toEqual([]);
    expect(rankFiles(files, "index.ts:0")).toEqual([]);
  });

  it("prefers a file really named with a number after a colon", () => {
    const named = ["logs/run:3", "logs/run", "logs/run:3:14"];
    expect(rankFiles(named, "logs/run:3").map((file) => [file.path, file.line])).toEqual([["logs/run:3", undefined], ["logs/run:3:14", undefined]]);
    expect(rankFiles(named, "logs/run:3:9")).toEqual([{ path: "logs/run:3", name: "run:3", line: 9 }, { path: "logs/run:3:14", name: "run:3:14", line: 9 }]);
  });

  it("finds a name by its initials or with a letter left out, below every real match", () => {
    const names = ["src/shell/FilePreview.tsx", "src/lib/workspace.tsx", "src/fpv-notes.md", "docs/flat-provider.md"];
    expect(rankFiles(names, "fpv").map((file) => file.path)).toEqual(["src/fpv-notes.md", "src/shell/FilePreview.tsx", "docs/flat-provider.md"]);
    expect(rankFiles(names, "wksp").map((file) => file.path)).toEqual(["src/lib/workspace.tsx"]);
    expect(rankFiles(names, "orkspc")).toEqual([]);
  });

  it("scores a name before the folders above it", () => {
    expect(scorePath("a/b/index.ts", "index")).toBeLessThan(scorePath("index/other.ts", "index")!);
  });
});

it("lists a linked file outside a repository, and does not walk a linked folder", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "capsule-links-"));
  mkdirSync(path.join(dir, "docs"));
  writeFileSync(path.join(dir, "docs/guide.md"), "x\n");
  symlinkSync("docs/guide.md", path.join(dir, "GUIDE.md"));
  symlinkSync("..", path.join(dir, "docs/up"));
  symlinkSync("missing.md", path.join(dir, "broken.md"));
  expect((await readProjectFiles(dir)).sort()).toEqual(["GUIDE.md", "docs/guide.md"]);
});
