import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { commandLoss } from "@capsule/shared";
import { commandReach } from "./command-reach.js";

let base: string;
let root: string;
const git = (...args: string[]) => execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: "pipe" });
const write = (name: string, text = "four") => { mkdirSync(path.dirname(path.join(root, name)), { recursive: true }); writeFileSync(path.join(root, name), text); };
const reach = (command: string, folder = root) => commandReach(commandLoss(command, folder)!, [root]);
beforeEach(() => {
  base = realpathSync(mkdtempSync(path.join(tmpdir(), "capsule-reach-")));
  root = path.join(base, "app");
  mkdirSync(root);
  git("init", "-b", "main");
  git("config", "user.email", "fixture@example.test");
  git("config", "user.name", "Capsule Test");
  for (const name of ["src/a.ts", "src/b.ts", "src/deep/c.ts", "one.log"]) write(name);
  write(".gitignore", "dist\n");
  git("add", ".");
  git("commit", "-m", "feat: first");
});
afterEach(() => rmSync(base, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 }));

it("counts what would be deleted, and what of it was never committed", async () => {
  expect(await reach("rm -rf src")).toEqual({ kind: "delete", files: 3, bytes: 12 });
  write("src/a.ts", "changed");
  write("src/new file é.ts");
  expect(await reach("rm -rf src")).toEqual({ kind: "delete", files: 4, bytes: 19, uncommitted: 2 });
  expect(await reach("rm -rf src/deep src missing")).toMatchObject({ files: 4 });
  expect(await reach("rm *.log")).toEqual({ kind: "delete", files: 1, bytes: 4 });
  expect(existsSync(path.join(root, "src/a.ts"))).toBe(true);
});

it("says nothing when there is nothing to delete, or it is somewhere else", async () => {
  expect(await reach("rm -rf missing")).toBeUndefined();
  expect(await reach("rm src")).toBeUndefined();
  mkdirSync(path.join(base, "other"));
  writeFileSync(path.join(base, "other/x"), "x");
  symlinkSync(path.join(base, "other"), path.join(root, "link"));
  expect(await reach("rm -rf ../other")).toBeUndefined();
  expect(await reach("rm -rf link/x")).toBeUndefined();
  expect(await reach("rm -rf link/")).toBeUndefined();
  expect(await reach("rm -rf .")).toBeUndefined();
  // The link itself is one file, whatever it leads to.
  expect(await reach("rm -rf link")).toMatchObject({ files: 1 });
  expect(await reach("git reset --hard", path.join(base, "other"))).toBeUndefined();
});

it("counts what Git would clean and what it would put back, and changes nothing", async () => {
  write("dist/x.js");
  write("notes/a.md");
  write("notes/b.md");
  write("src/a.ts", "changed");
  write("src/b.ts", "staged");
  git("add", "src/b.ts");
  const before = git("status", "--porcelain=v2", "--ignored");
  expect(await reach("git clean -f")).toBeUndefined();
  expect(await reach("git clean -fd")).toEqual({ kind: "delete", files: 2, bytes: 8, uncommitted: 2 });
  expect(await reach("git clean -fdx")).toEqual({ kind: "delete", files: 3, bytes: 12, uncommitted: 2 });
  expect(await reach("git reset --hard")).toEqual({ kind: "discard", files: 2 });
  expect(await reach("git checkout -- .")).toEqual({ kind: "discard", files: 1 });
  expect(await reach("git restore a.ts", path.join(root, "src"))).toEqual({ kind: "discard", files: 1 });
  expect(await reach("git restore src/deep")).toEqual({ kind: "discard", files: 0 });
  expect(git("status", "--porcelain=v2", "--ignored")).toBe(before);
});
