import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { checkoutBranch, createBranch } from "./git.js";
import * as gitProcess from "./git-process.js";
import { checkoutPullRequestLocally, pullRequestRef } from "./pull-request-checkout.js";
import { setGitTrust } from "./git-trust.js";

// These repositories have hooks or filters of their own, in projects the person trusts. git-trust.test.ts covers the others.
setGitTrust({ isTrusted: () => true });

vi.mock("./git-process.js", async (original) => {
  const actual = await original<typeof import("./git-process.js")>();
  return { ...actual, git: vi.fn(actual.git) };
});

const roots: string[] = [];
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }); });
function git(root: string, ...args: string[]) {
  const result = spawnSync("git", args, { cwd: root, encoding: "utf8" });
  expect(result.status, result.stderr).toBe(0);
  return result.stdout.trim();
}
function repository() {
  const root = mkdtempSync(path.join(tmpdir(), "capsule-checkout-"));
  roots.push(root);
  git(root, "init", "-b", "main");
  git(root, "config", "user.name", "Capsule Test");
  git(root, "config", "user.email", "fixture@example.test");
  writeFileSync(path.join(root, "retired-branch"), "committed\n");
  git(root, "add", ".");
  git(root, "commit", "-m", "fixture");
  return root;
}

it("does not restore a dirty file when a selected branch no longer exists", async () => {
  const root = repository();
  git(root, "branch", "retired-branch");
  git(root, "branch", "-d", "retired-branch");
  const file = path.join(root, "retired-branch");
  writeFileSync(file, "uncommitted work\n");
  expect((await checkoutBranch(root, "retired-branch")).ok).toBe(false);
  expect(readFileSync(file, "utf8")).toBe("uncommitted work\n");
  expect(git(root, "branch", "--show-current")).toBe("main");
});

it("switches to a local branch even when a tracked file has the same name", async () => {
  const root = repository();
  git(root, "branch", "retired-branch");
  expect((await checkoutBranch(root, "retired-branch")).ok).toBe(true);
  expect(git(root, "branch", "--show-current")).toBe("retired-branch");
});

it("retains normal remote-tracking branch discovery", async () => {
  const root = repository();
  git(root, "remote", "add", "origin", "https://example.test/fixture.git");
  git(root, "update-ref", "refs/remotes/origin/remote-feature", "HEAD");
  expect((await checkoutBranch(root, "remote-feature")).ok).toBe(true);
  expect(git(root, "branch", "--show-current")).toBe("remote-feature");
  expect(git(root, "rev-parse", "--abbrev-ref", "@{upstream}")).toBe("origin/remote-feature");
});

it("gives a switch of branches minutes, so a large folder is never left half written", async () => {
  const root = repository();
  git(root, "branch", "large");
  const commit = git(root, "rev-parse", "HEAD");
  const calls = vi.mocked(gitProcess.git).mock.calls;
  calls.length = 0;
  await checkoutBranch(root, "large");
  await createBranch(root, "fresh");
  await checkoutPullRequestLocally(root, { ok: true, remote: "origin", ref: pullRequestRef(1), commit }, "pr-1");
  await checkoutPullRequestLocally(root, { ok: true, remote: "origin", ref: pullRequestRef(1), commit }, "pr-1");
  const switches = calls.filter(([, args]) => args[0] === "checkout" || args[0] === "switch");
  expect(switches).toHaveLength(4);
  for (const [, args, , timeout] of switches) expect([args.join(" "), timeout]).toEqual([args.join(" "), gitProcess.FOLDER_WRITE_TIMEOUT]);
});

it.skipIf(process.platform === "win32")("reports a finished switch as one when only the project's own hook failed", async () => {
  const root = repository();
  git(root, "branch", "other");
  const hooks = path.join(root, ".git", "hooks");
  mkdirSync(hooks, { recursive: true });
  writeFileSync(path.join(hooks, "post-checkout"), "#!/bin/sh\necho 'install failed' >&2\nexit 1\n");
  chmodSync(path.join(hooks, "post-checkout"), 0o755);
  const switched = await checkoutBranch(root, "other");
  expect(switched).toEqual({ ok: true, detail: "Checked out other. The project's post-checkout hook reported an error." });
  expect(git(root, "branch", "--show-current")).toBe("other");
  expect(await createBranch(root, "fresh")).toMatchObject({ ok: true, detail: expect.stringContaining("Created fresh.") });
  expect((await checkoutBranch(root, "missing")).ok).toBe(false);
});
