import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { parseGitRefName, type GitRefName } from "@capsule/shared";
import { createWorktree, defaultWorktreeBase, fetchBranchArgs, listWorktreeBases, rebaseFreshWorktree, splitRemoteRef } from "./worktrees.js";
import { readGitStatus } from "./git.js";
import { fetchRemote, pullCurrentBranch, pushCurrentBranch, trackForkBranch } from "./git-sync.js";
import { checkoutGithubRepos } from "./github-stacks.js";
import { checkoutPullRequestLocally, fetchPullRequest, fetchPullRequestArgs, forkPushNote, pullRequestFetchFailure } from "./pull-request-checkout.js";

const roots: string[] = [];
afterEach(() => { for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true }); });

function git(cwd: string, ...args: string[]) {
  return execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
}
function ref(name: string): GitRefName {
  const parsed = parseGitRefName(name);
  if (!parsed) throw new Error(`invalid ref ${name}`);
  return parsed;
}
function commit(cwd: string, file: string, text: string) {
  fs.writeFileSync(path.join(cwd, file), text);
  git(cwd, "add", file);
  git(cwd, "commit", "-m", `write ${file}`);
  return git(cwd, "rev-parse", "HEAD");
}

/** A clone of a bare "origin" whose main is ahead of the clone's stale feature checkout. */
function fixture() {
  const top = fs.mkdtempSync(path.join(os.tmpdir(), "capsule-base-"));
  roots.push(top);
  const origin = path.join(top, "origin.git");
  const seed = path.join(top, "seed");
  git(top, "init", "--bare", "-b", "main", origin);
  git(top, "init", "-b", "main", seed);
  git(seed, "config", "user.email", "fixture@example.test");
  git(seed, "config", "user.name", "Capsule Test");
  commit(seed, "README.md", "one\n");
  git(seed, "remote", "add", "origin", origin);
  git(seed, "push", "-q", "origin", "main");
  const clone = path.join(top, "clone");
  git(top, "clone", "-q", origin, clone);
  git(clone, "config", "user.email", "fixture@example.test");
  git(clone, "config", "user.name", "Capsule Test");
  git(clone, "switch", "-q", "-c", "stale-feature");
  commit(clone, "feature.txt", "stale\n");
  const upstreamTip = commit(seed, "README.md", "two\n");
  git(seed, "push", "-q", "origin", "main");
  return { top, origin, seed, clone, upstreamTip };
}

describe("worktree base branch", { timeout: 30_000 }, () => {
  it("defaults to the remote default branch and fetches it before branching", async () => {
    const { top, clone, upstreamTip } = fixture();
    expect(await defaultWorktreeBase(clone)).toBe("origin/main");
    const created = await createWorktree(clone, path.join(top, "wt-default"), "capsule/one");
    expect(created).toMatchObject({ ok: true, baseRef: "origin/main" });
    expect(git(path.join(top, "wt-default"), "rev-parse", "HEAD")).toBe(upstreamTip);
    expect(fs.existsSync(path.join(top, "wt-default", "feature.txt"))).toBe(false);
    // No upstream: a push from the thread's branch must not aim at main.
    expect(() => git(path.join(top, "wt-default"), "rev-parse", "--abbrev-ref", "@{upstream}")).toThrow();
  });

  it("falls back to HEAD when there is no remote", async () => {
    const { top, seed } = fixture();
    git(seed, "remote", "remove", "origin");
    expect(await defaultWorktreeBase(seed)).toBe("HEAD");
    const created = await createWorktree(seed, path.join(top, "wt-head"), "capsule/two");
    expect(created).toMatchObject({ ok: true, baseRef: "main" });
    expect(git(path.join(top, "wt-head"), "rev-parse", "HEAD")).toBe(git(seed, "rev-parse", "HEAD"));
    expect((await listWorktreeBases(seed)).remote).toBeUndefined();
  });

  it("uses origin/main when origin/HEAD was never set", async () => {
    const { seed } = fixture();
    git(seed, "fetch", "-q", "origin");
    expect(await defaultWorktreeBase(seed)).toBe("origin/main");
  });

  it("branches from a chosen local branch and refuses an unknown one", async () => {
    const { top, clone } = fixture();
    const created = await createWorktree(clone, path.join(top, "wt-local"), "capsule/three", { baseRef: ref("stale-feature") });
    expect(created).toMatchObject({ ok: true, baseRef: "stale-feature" });
    expect(fs.readFileSync(path.join(top, "wt-local", "feature.txt"), "utf8")).toBe("stale\n");
    const missing = await createWorktree(clone, path.join(top, "wt-missing"), "capsule/four", { baseRef: ref("no-such-branch") });
    expect(missing.ok).toBe(false);
    expect(missing.detail).toContain("no-such-branch");
  });

  it("lists the default and recent branches without fetching", async () => {
    const { clone } = fixture();
    const bases = await listWorktreeBases(clone);
    expect(bases.defaultRef).toBe("origin/main");
    expect(bases.remote).toBe("origin");
    expect(bases.currentBranch).toBe("stale-feature");
    expect(bases.choices.map((choice) => choice.ref)).toEqual(expect.arrayContaining(["main", "stale-feature", "origin/main"]));
    expect(bases.choices.some((choice) => choice.ref === "origin/HEAD")).toBe(false);
  });

  it("moves an unused worktree to a new base, and refuses once it has work", async () => {
    const { top, clone, upstreamTip } = fixture();
    const worktree = path.join(top, "wt-move");
    await createWorktree(clone, worktree, "capsule/five", { baseRef: ref("stale-feature") });
    const moved = await rebaseFreshWorktree(clone, worktree, "capsule/five", ref("origin/main"));
    expect(moved).toMatchObject({ ok: true, baseRef: "origin/main" });
    expect(git(worktree, "rev-parse", "HEAD")).toBe(upstreamTip);
    fs.writeFileSync(path.join(worktree, "draft.txt"), "mine\n");
    expect((await rebaseFreshWorktree(clone, worktree, "capsule/five", ref("stale-feature"))).ok).toBe(false);
    git(worktree, "add", "draft.txt");
    git(worktree, "-c", "user.email=f@example.test", "-c", "user.name=F", "commit", "-qm", "mine");
    const refused = await rebaseFreshWorktree(clone, worktree, "capsule/five", ref("stale-feature"));
    expect(refused.ok).toBe(false);
    expect(refused.detail).toContain("own commits");
  });

  it("only moves forward when nobody chose the move", async () => {
    const { top, clone, upstreamTip } = fixture();
    const worktree = path.join(top, "wt-forward");
    await createWorktree(clone, worktree, "capsule/pushed", { baseRef: ref("origin/main") });
    commit(worktree, "mine.txt", "mine\n");
    git(worktree, "push", "-q", "origin", "capsule/pushed");
    expect((await rebaseFreshWorktree(clone, worktree, "capsule/pushed", ref("origin/main"), { forward: true })).ok).toBe(false);
    expect(fs.existsSync(path.join(worktree, "mine.txt"))).toBe(true);
    git(worktree, "reset", "-q", "--hard", `${upstreamTip}~1`);
    expect(await rebaseFreshWorktree(clone, worktree, "capsule/pushed", ref("origin/main"), { forward: true })).toMatchObject({ ok: true, moved: true });
  });

  it("refuses a new base without the project's subfolder and leaves the worktree alone", async () => {
    const { top, seed } = fixture();
    git(seed, "branch", "before");
    const project = path.join(seed, "apps", "new");
    fs.mkdirSync(project, { recursive: true });
    commit(seed, "apps/new/index.ts", "export {}\n");
    const worktree = path.join(top, "wt-subfolder");
    const created = await createWorktree(project, worktree, "capsule/six", { baseRef: ref("main") });
    expect(created).toMatchObject({ ok: true, folder: path.join(worktree, "apps/new") });
    expect(await rebaseFreshWorktree(project, worktree, "capsule/six", ref("before"))).toMatchObject({ ok: false, detail: expect.stringContaining("apps/new is not in before") });
    expect(fs.existsSync(path.join(worktree, "apps/new/index.ts"))).toBe(true);
    git(seed, "branch", "after");
    expect(await rebaseFreshWorktree(project, worktree, "capsule/six", ref("after"))).toMatchObject({ ok: true });
  });

  it("builds fetch commands as plain arguments", () => {
    expect(fetchBranchArgs("origin", "feature/x")).toEqual(["fetch", "--no-tags", "origin", "+refs/heads/feature/x:refs/remotes/origin/feature/x"]);
    expect(fetchPullRequestArgs("origin", 12)).toEqual(["fetch", "--no-tags", "origin", "+refs/pull/12/head:refs/capsule/pull/12"]);
    expect(() => fetchPullRequestArgs("origin", -1)).toThrow();
    expect(() => fetchPullRequestArgs("origin", Number.NaN)).toThrow();
    expect(splitRemoteRef("upstream/team/main", ["origin", "upstream/team"])).toEqual({ remote: "upstream/team", branch: "main" });
    expect(splitRemoteRef("main", ["origin"])).toBeUndefined();
  });
});

describe("pull request checkout", { timeout: 30_000 }, () => {
  function withPullRequest() {
    const repo = fixture();
    git(repo.seed, "switch", "-q", "-c", "fork-work");
    const head = commit(repo.seed, "pr.txt", "from the pull request\n");
    git(repo.seed, "push", "-q", "origin", "HEAD:refs/pull/1/head");
    return { ...repo, head };
  }

  it("fetches refs/pull/<n>/head and branches a worktree from it", async () => {
    const { top, clone, head } = withPullRequest();
    const fetched = await fetchPullRequest(clone, 1, ref("fork-work"));
    expect(fetched).toMatchObject({ ok: true, commit: head });
    if (!fetched.ok) return;
    // A fork's branch is not on origin, so there is nothing to track.
    expect(fetched.upstream).toBeUndefined();
    const created = await createWorktree(clone, path.join(top, "wt-pr"), "capsule/pr-1", { baseRef: fetched.ref });
    expect(created.ok).toBe(true);
    expect(fs.readFileSync(path.join(top, "wt-pr", "pr.txt"), "utf8")).toBe("from the pull request\n");
  });

  it("tracks the head branch when it lives on origin at the same commit", async () => {
    const { seed, clone, head } = withPullRequest();
    git(seed, "push", "-q", "origin", "fork-work");
    const fetched = await fetchPullRequest(clone, 1, ref("fork-work"));
    expect(fetched).toMatchObject({ ok: true, commit: head, upstream: "origin/fork-work" });
  });

  it("says plainly when the pull request does not exist", async () => {
    const { clone } = withPullRequest();
    const fetched = await fetchPullRequest(clone, 99);
    expect(fetched.ok).toBe(false);
    if (!fetched.ok) expect(fetched.detail).toContain("#99");
    expect(pullRequestFetchFailure(3, "fatal: Authentication failed for 'https://token@example.test/x'")).not.toContain("token");
  });

  it("refuses a local checkout over uncommitted work, then checks out when clean", async () => {
    const { clone, head } = withPullRequest();
    const fetched = await fetchPullRequest(clone, 1);
    if (!fetched.ok) throw new Error(fetched.detail);
    fs.writeFileSync(path.join(clone, "feature.txt"), "unsaved\n");
    const refused = await checkoutPullRequestLocally(clone, fetched, "capsule/pr-1");
    expect(refused.ok).toBe(false);
    expect(fs.readFileSync(path.join(clone, "feature.txt"), "utf8")).toBe("unsaved\n");
    git(clone, "checkout", "--", "feature.txt");
    const done = await checkoutPullRequestLocally(clone, fetched, "capsule/pr-1");
    expect(done.ok).toBe(true);
    expect(git(clone, "branch", "--show-current")).toBe("capsule/pr-1");
    expect(git(clone, "rev-parse", "HEAD")).toBe(head);
  });
});

describe("a pull request from a fork", { timeout: 30_000 }, () => {
  /** `origin` is the person's own fork of acme/app; the pull request is on `upstream`, from octo/app. */
  function forked(more: object = {}) {
    const top = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "capsule-fork-")));
    roots.push(top);
    for (const owner of ["acme", "octo", "me"]) { fs.mkdirSync(path.join(top, owner)); git(top, "init", "-q", "--bare", "-b", "main", path.join(top, owner, "app.git")); }
    const clone = path.join(top, "clone");
    git(top, "init", "-q", "-b", "main", clone);
    git(clone, "config", "user.email", "fixture@example.test"); git(clone, "config", "user.name", "Capsule Test");
    git(clone, "remote", "add", "origin", path.join(top, "me", "app.git")); git(clone, "remote", "add", "upstream", path.join(top, "acme", "app.git"));
    commit(clone, "README.md", "base\n");
    git(clone, "push", "-q", "origin", "main"); git(clone, "push", "-q", "upstream", "main");
    git(clone, "switch", "-qc", "theirs");
    const head = commit(clone, "fix.txt", "one\n");
    git(clone, "push", "-q", "upstream", "HEAD:refs/pull/7/head"); git(clone, "push", "-q", path.join(top, "octo", "app.git"), "HEAD:refs/heads/fix");
    git(clone, "switch", "-q", "main"); git(clone, "branch", "-qD", "theirs");
    const asked: string[] = [];
    const run = async (command: string, args: string[]) => {
      asked.push([command, ...args].join(" "));
      if (command === "git") return { ok: true, stderr: "", stdout: "origin\thttps://github.com/me/app.git (fetch)\nupstream\tgit@github.com:acme/app.git (fetch)\n" };
      return { ok: true, stderr: "", stdout: JSON.stringify({ isCrossRepository: true, maintainerCanModify: true, headRefName: "fix", headRepository: { name: "app" }, headRepositoryOwner: { login: "octo" }, ...more }) };
    };
    const url = "https://github.com/acme/app/pull/7";
    return { top, clone, head, asked, fetch: () => fetchPullRequest(clone, 7, ref("fix"), { url, run }), fork: (branch: string) => git(path.join(top, "octo", "app.git"), "rev-parse", branch) };
  }

  it("is read from the remote it was opened on, and pushed back to the fork", async () => {
    const { top, clone, head, fetch, fork } = forked();
    const fetched = await fetch();
    expect(fetched).toMatchObject({ ok: true, remote: "upstream", commit: head, fork: { repository: "octo/app", branch: "fix", url: path.join(top, "octo", "app.git") } });
    if (!fetched.ok) return;
    expect(forkPushNote(fetched.fork)).toBe(" Pushing updates octo/app:fix.");
    expect((await checkoutPullRequestLocally(clone, fetched, "capsule/pr-7")).ok).toBe(true);
    await trackForkBranch(clone, "capsule/pr-7", { url: fetched.fork!.url!, branch: "fix", commit: head });
    expect(await readGitStatus(clone)).toMatchObject({ upstream: "octo/app:fix", pushRemote: "octo/app", ahead: 0, behind: 0 });
    const mine = commit(clone, "fix.txt", "two\n");
    expect(await readGitStatus(clone)).toMatchObject({ ahead: 1, behind: 0 });
    expect(await pushCurrentBranch(clone, { forceWithLease: false })).toEqual({ ok: true, detail: "Pushed to octo/app:fix." });
    expect([fork("fix"), git(clone, "ls-remote", "--heads", "origin")]).toEqual([mine, expect.not.stringContaining("pr-7")]);
    expect(await readGitStatus(clone)).toMatchObject({ ahead: 0, behind: 0 });
  });

  it("pulls what its author pushed since, and never overwrites it", async () => {
    const { top, clone, head, fetch } = forked();
    const fetched = await fetch();
    if (!fetched.ok) throw new Error(fetched.detail);
    await checkoutPullRequestLocally(clone, fetched, "capsule/pr-7");
    await trackForkBranch(clone, "capsule/pr-7", { url: fetched.fork!.url!, branch: "fix", commit: head });
    const theirs = path.join(top, "theirs");
    git(top, "clone", "-q", "-b", "fix", path.join(top, "octo", "app.git"), theirs);
    git(theirs, "config", "user.email", "o@example.test"); git(theirs, "config", "user.name", "O");
    const newer = commit(theirs, "more.txt", "more\n"); git(theirs, "push", "-q");
    commit(clone, "mine.txt", "mine\n");
    for (const forceWithLease of [false, true]) expect((await pushCurrentBranch(clone, { forceWithLease })).ok).toBe(false);
    git(clone, "reset", "-q", "--hard", head);
    expect(await fetchRemote(clone)).toBe(true);
    expect(await readGitStatus(clone)).toMatchObject({ ahead: 0, behind: 1 });
    expect(await pullCurrentBranch(clone, "ff-only")).toEqual({ ok: true, detail: "Pulled from octo/app:fix." });
    expect(git(clone, "rev-parse", "HEAD")).toBe(newer);
  });

  it("says when a push will not reach it, and still takes the person's own fork", async () => {
    const closed = await forked({ maintainerCanModify: false }).fetch();
    expect(closed).toMatchObject({ ok: true, fork: { repository: "octo/app", branch: "fix" } });
    expect(closed.ok && closed.fork?.url).toBeUndefined();
    expect(closed.ok && forkPushNote(closed.fork)).toContain("Pushing will not update the pull request");
    const own = forked({ maintainerCanModify: false, headRepositoryOwner: { login: "me" } });
    expect(await own.fetch()).toMatchObject({ ok: true, fork: { url: path.join(own.top, "me", "app.git") } });
    const gone = await forked({ headRepository: null }).fetch();
    expect(gone.ok && gone.fork).toBeUndefined();
  });

  it("brings an earlier copy up to date, unless it has commits of its own", async () => {
    const { clone, head, fetch } = forked();
    git(clone, "branch", "capsule/pr-7", "main");
    const fetched = await fetch();
    if (!fetched.ok) throw new Error(fetched.detail);
    expect(await checkoutPullRequestLocally(clone, fetched, "capsule/pr-7")).toMatchObject({ ok: true, detail: "Switched to capsule/pr-7 and brought it up to date." });
    expect(git(clone, "rev-parse", "HEAD")).toBe(head);
    git(clone, "reset", "-q", "--hard", "main"); const mine = commit(clone, "mine.txt", "mine\n"); git(clone, "switch", "-q", "main");
    expect((await checkoutPullRequestLocally(clone, fetched, "capsule/pr-7")).detail).toContain("commits of its own");
    expect(git(clone, "rev-parse", "HEAD")).toBe(mine);
  });
});

describe("a remote written with an SSH alias", () => {
  it("is the repository SSH says it is, asked once and never for a plain host", async () => {
    const asked: string[] = [];
    const run = async (command: string, args: string[]) => {
      if (command === "git") return { ok: true, stderr: "", stdout: "work\tgit@github.com-work:acme/app.git (fetch)\nport\tssh://git@ssh.github.com:443/acme/api.git (fetch)\nweb\thttps://github.com/acme/web.git (fetch)\n" };
      asked.push(args.at(-1)!);
      return { ok: true, stderr: "", stdout: "user git\nhostname ssh.github.com\nport 443\n" };
    };
    const expected = [{ host: "github.com", owner: "acme", repo: "app" }, { host: "github.com", owner: "acme", repo: "api" }, { host: "github.com", owner: "acme", repo: "web" }];
    expect(await checkoutGithubRepos("/work", run)).toEqual(expected);
    expect(await checkoutGithubRepos("/work", run)).toEqual(expected);
    expect(asked).toEqual(["github.com-work", "ssh.github.com"]);
  });
});
