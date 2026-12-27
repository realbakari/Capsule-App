import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { diffTooLarge, readPullRequestPatch } from "./pull-request-diff.js";

vi.setConfig({ testTimeout: 30_000 });
const roots: string[] = [];
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }); });

it("knows GitHub's refusals for size from any other failure", () => {
  expect(diffTooLarge("HTTP 406: Sorry, the diff exceeded the maximum number of files (300).")).toBe(true);
  expect(diffTooLarge("HTTP 406: Sorry, the diff exceeded the maximum number of lines (20000)")).toBe(true);
  expect(diffTooLarge("HTTP 502: Bad gateway")).toBe(false);
});

it("works out a large pull request's changes here, against where it left the base", async () => {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), "capsule-large-pr-"))); roots.push(root);
  const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  const host = path.join(root, "host"), clone = path.join(root, "clone");
  mkdirSync(host);
  git(host, "init", "-q", "-b", "main"); git(host, "config", "user.name", "Test"); git(host, "config", "user.email", "test@example.test");
  git(host, "config", "uploadpack.allowAnySHA1InWant", "true");
  writeFileSync(path.join(host, "app.txt"), "one\n"); git(host, "add", "."); git(host, "commit", "-qm", "initial");
  git(root, "clone", "-q", host, clone);
  git(host, "switch", "-qc", "change");
  writeFileSync(path.join(host, "app.txt"), "two\n"); git(host, "commit", "-qam", "change");
  const head = git(host, "rev-parse", "HEAD");
  git(host, "update-ref", "refs/pull/7/head", head);
  git(host, "switch", "-q", "main");
  writeFileSync(path.join(host, "later.txt"), "later\n"); git(host, "add", "."); git(host, "commit", "-qm", "later");
  const base = git(host, "rev-parse", "HEAD");
  const before = git(clone, "status", "--porcelain=v2", "--branch");
  const run = vi.fn(async () => ({ ok: false, stdout: "", stderr: "" }));
  const pull = { number: 7, url: "https://github.com/example/repo/pull/7", base, head };
  const read = await readPullRequestPatch(clone, pull, run);
  expect(read?.patch).toContain("+two");
  // What the base gained since is not the pull request's work.
  expect(read?.patch).not.toContain("later.txt");
  expect(git(clone, "status", "--porcelain=v2", "--branch")).toBe(before);
  // It moved on: this is not the diff that was asked for.
  expect(await readPullRequestPatch(clone, { ...pull, head: base }, run)).toBeUndefined();
  expect(await readPullRequestPatch(clone, { ...pull, base: "--upload-pack=x" }, run)).toBeUndefined();
});
