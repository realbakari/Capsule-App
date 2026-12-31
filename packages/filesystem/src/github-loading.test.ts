import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearGhCache, enrichGitStatus, listPullRequests, mergePullRequest, pollPullRequest, pollPullRequestList, pullRequestListFailure, readPullRequestDetail, readCommitDiff, viewPullRequest, createPullRequest } from "./github.js";

const mocks = vi.hoisted(() => ({ spawn: vi.fn() }));
vi.mock("node:child_process", async (original) => ({ ...await original<typeof import("node:child_process")>(), spawn: mocks.spawn }));
// Answers go out in the order programs start, and these folders do not exist. git-trust.test.ts covers the check itself.
vi.mock("./git-trust.js", () => ({ gitHeld: async () => undefined, assertGitAllowed: async () => undefined }));
vi.mock("./avatars.js", () => ({ avatarsFor: async () => ({}) }));

const row = { number: 3, url: "https://github.com/example/repo/pull/3", title: "Fix login" };
let answers: { stdout?: string; stderr?: string; code?: number; wait?: Promise<void> }[];
let remote = "origin https://github.com/example/repo.git (fetch)";
let upstream = "refs/remotes/origin/main";

beforeEach(() => {
  clearGhCache();
  answers = [];
  remote = "origin https://github.com/example/repo.git (fetch)";
  upstream = "refs/remotes/origin/main";
  mocks.spawn.mockReset().mockImplementation((command: string, args: string[]) => {
    const answer = command === "git" && args[0] === "remote" ? { stdout: remote }
      : command === "git" && args.includes("--symbolic-full-name") ? { stdout: upstream }
        : answers.shift();
    if (!answer) throw new Error("Unexpected process call in test");
    const child = Object.assign(new EventEmitter(), {
      stdout: new PassThrough(), stderr: new PassThrough(), kill: vi.fn(),
    });
    setImmediate(async () => {
      await answer.wait;
      child.stdout.end(answer.stdout ?? "");
      child.stderr.end(answer.stderr ?? "");
      child.emit("close", answer.code ?? 0);
    });
    return child;
  });
});
afterEach(() => { clearGhCache(); vi.useRealTimers(); });

describe("GitHub read lifecycle", () => {
  it("preserves the last list and pauses background and manual refreshes after rate limiting", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(0);
    answers.push({ stdout: JSON.stringify([row]) });
    await listPullRequests("/repo");
    answers.push({ code: 1, stderr: "API rate limit exceeded" });
    expect(await listPullRequests("/repo")).toBeUndefined();
    for (const force of [false, true, true]) {
      const poll = await pollPullRequestList("/repo", force);
      expect(poll.value?.[0]?.number).toBe(3);
      expect(poll.pending).toBeUndefined();
    }
    expect(mocks.spawn.mock.calls.filter((call) => call[0] === "gh" && call[1]?.[0] === "pr" && call[1]?.[1] === "list")).toHaveLength(2);
    expect(pullRequestListFailure("/repo")).toMatch(/rate limiting/);
    vi.setSystemTime(60_000);
    answers.push({ stdout: "[]" });
    expect(await listPullRequests("/repo")).toEqual([]);
    expect(pullRequestListFailure("/repo")).toBeUndefined();
  });

  it("does not repeatedly spawn a failed automatic listing, while allowing an explicit retry", async () => {
    answers.push({ code: 1, stderr: "Could not connect" });
    await listPullRequests("/repo");
    expect((await pollPullRequestList("/repo")).pending).toBeUndefined();
    expect(mocks.spawn.mock.calls.filter((call) => call[0] === "gh")).toHaveLength(1);
    answers.push({ stdout: "[]" });
    expect(await listPullRequests("/repo")).toEqual([]);
  });
  it("does not send raw credential-bearing command failures to the renderer", async () => {
    const failure = { code: 1, stderr: "Authentication failed for https://user:fixture-secret@host.test/repo" };
    answers.push(failure);
    const created = await createPullRequest("/remote-failure-fixture", { title: "Fixture", body: "Fixture", draft: true });
    expect(created.detail).not.toContain("fixture-secret");
  });
  it("does not publish an old list after invalidation or a remote change", async () => {
    let release!: () => void;
    const wait = new Promise<void>((resolve) => { release = resolve; });
    answers.push({ stdout: JSON.stringify([row]), wait });
    const old = await pollPullRequestList("/repo");
    clearGhCache();
    remote = "origin https://github.com/example/new-repo.git (fetch)";
    answers.push({ stdout: "[]" });
    await (await pollPullRequestList("/repo")).pending;
    release();
    expect(await old.pending).toBeUndefined();
    expect((await pollPullRequestList("/repo")).value).toEqual([]);

    remote = "origin https://github.com/example/third-repo.git (fetch)";
    answers.push({ stdout: JSON.stringify([row]) });
    const changed = await pollPullRequestList("/repo");
    expect(changed.known).toBe(false);
    expect(changed.value).toBeUndefined();
    await changed.pending;
  });

  it("invalidates the branch PR when its symbolic upstream changes at the same commit", async () => {
    answers.push({ stdout: "main" }, { stdout: "same-sha" }, { stdout: JSON.stringify(row) });
    await pollPullRequest("/repo");
    await new Promise((resolve) => setImmediate(resolve));
    upstream = "refs/remotes/other/main";
    answers.push({ stdout: "main" }, { stdout: "same-sha" }, { stdout: JSON.stringify({ ...row, number: 4 }) });
    expect((await pollPullRequest("/repo")).known).toBe(false);
    await new Promise((resolve) => setImmediate(resolve));
  });

  it("does not reuse a cached PR after a branch change or publish a late old-branch read", async () => {
    let release!: () => void;
    const wait = new Promise<void>((resolve) => { release = resolve; });
    const identity = (branch: string) => [{ stdout: branch }, { stdout: `sha-${branch}` }];
    answers.push(...identity("first"), { stdout: JSON.stringify(row), wait });
    expect(await pollPullRequest("/branch-fixture")).toEqual({ known: false, value: undefined });
    answers.push(...identity("second"), { stdout: JSON.stringify({ ...row, number: 4, url: row.url.replace("/3", "/4") }) });
    expect((await pollPullRequest("/branch-fixture")).value).toBeUndefined();
    // Let the new lookup land, then deliver the superseded result last.
    await new Promise((resolve) => setImmediate(resolve));
    release(); await new Promise((resolve) => setImmediate(resolve));
    answers.push(...identity("second"));
    expect((await pollPullRequest("/branch-fixture")).value?.number).toBe(4);
    expect(mocks.spawn.mock.calls.filter((call) => call[0] === "gh").map((call) => call[1].slice(0, 3))).toEqual([["pr", "view", "first"], ["pr", "view", "second"]]);
  });

  it("refuses a merge when the displayed PR no longer belongs to the current branch", async () => {
    answers.push({ stdout: JSON.stringify({ ...row, state: "OPEN" }) });
    const result = await mergePullRequest("/merge-fixture", "squash", false, row.url.replace("/3", "/4"));
    expect(result.ok).toBe(false);
    expect(mocks.spawn.mock.calls.some((call) => call[1]?.includes("merge"))).toBe(false);
  });
  it("keeps a successful list after repeated malformed output and allows recovery", async () => {
    answers.push({ stdout: JSON.stringify([row]) });
    expect(await listPullRequests("/repo")).toHaveLength(1);
    answers.push({ stdout: "[" }, { stdout: "[" });
    expect(await listPullRequests("/repo")).toBeUndefined();
    expect((await pollPullRequestList("/repo")).value?.[0]?.number).toBe(3);
    expect(pullRequestListFailure("/repo")).toMatch(/incomplete response/);
    answers.push({ stdout: "[]" });
    expect(await (await pollPullRequestList("/repo", true)).pending).toEqual([]);
    expect(pullRequestListFailure("/repo")).toBeUndefined();
  });

  it("bypasses the cache only when requested and shares an in-flight refresh", async () => {
    answers.push({ stdout: JSON.stringify([row]) });
    await listPullRequests("/repo");
    expect((await pollPullRequestList("/repo")).pending).toBeUndefined();
    let release!: () => void;
    const wait = new Promise<void>((resolve) => { release = resolve; });
    answers.push({ stdout: "[]", wait });
    const first = await pollPullRequestList("/repo", true);
    const second = await pollPullRequestList("/repo", true);
    expect(second.pending).toBe(first.pending);
    release();
    await first.pending;
    expect(mocks.spawn.mock.calls.filter((call) => call[0] === "gh" && call[1]?.[0] === "pr")).toHaveLength(2);
    expect(mocks.spawn.mock.calls[0]?.[1].join(",")).not.toContain("statusCheckRollup");
  });

  it("surfaces a detail read failure instead of silently showing no details", async () => {
    answers.push({ code: 1, stderr: "unexpected end of JSON input" }, { stdout: "diff --git a/a b/a" }, { stdout: "[]" }, { code: 1, stderr: "unexpected end of JSON input" });
    await expect(readPullRequestDetail("/repo", 3)).rejects.toThrow("incomplete response");
    // The detail, the patch and the line comments, then the detail once more.
    expect(mocks.spawn).toHaveBeenCalledTimes(4);
  });

  it("keeps readable detail when only the patch fails", async () => {
    answers.push({ stdout: JSON.stringify(row) }, { code: 1, stderr: "maximum number of files" });
    expect(await readPullRequestDetail("/repo", 3)).toMatchObject({ number: 3, diff: "", diffUnavailable: expect.stringMatching(/this large/) });
    expect(mocks.spawn.mock.calls.some((call) => call[0] === "gh" && call[1]?.[0] === "pr" && call[1]?.[1] === "view")).toBe(true);
  });

  it("distinguishes a missing current-branch PR from a failed read", async () => {
    answers.push({ code: 1, stderr: "no pull requests found for branch main" });
    expect(await viewPullRequest("/repo")).toBeUndefined();
    answers.push({ code: 1, stderr: "HTTP 401: Bad credentials" });
    await expect(viewPullRequest("/repo")).rejects.toThrow("signed in");
  });

  it("does not mark the branch's PR as known absent after a failed read", async () => {
    answers.push({ stdout: "main" }, { stdout: "sha" }, { code: 1, stderr: "HTTP 401: Bad credentials" });
    expect((await pollPullRequest("/repo")).known).toBe(false);
    await new Promise((resolve) => setImmediate(resolve));
    answers.push({ stdout: "main" }, { stdout: "sha" });
    expect((await pollPullRequest("/repo")).known).toBe(false);
    expect(mocks.spawn).toHaveBeenCalledTimes(9);
  });

  it("reads the selected commit without changing the checkout", async () => {
    answers.push({ stdout: "diff --git a/a b/a\n" });
    expect(await readCommitDiff("/repo", "a".repeat(40))).toContain("diff --git");
    expect(mocks.spawn).toHaveBeenCalledTimes(1);
    expect(mocks.spawn.mock.calls[0]?.[2]).toEqual({ cwd: "/repo" });
  });

  it("rejects invalid commit IDs before starting any process", async () => {
    await expect(readCommitDiff("/repo", "--help")).rejects.toThrow("full commit ID");
    expect(mocks.spawn).not.toHaveBeenCalled();
  });
});

describe("looking for the GitHub command", () => {
  const status = { isRepo: true, available: true, dirty: false, changed: 0, summary: "", files: [] } as unknown as Parameters<typeof enrichGitStatus>[0];
  const probes = () => mocks.spawn.mock.calls.filter((call) => call[0] === "gh" && call[1]?.[0] === "--version").length;

  it("asks again after one slow or failed look, and remembers a good one", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(0);
    answers.push({ code: 1 });
    expect((await enrichGitStatus(status, "/repo")).ghAvailable).toBe(false);
    expect((await enrichGitStatus(status, "/repo")).ghAvailable).toBe(false);
    expect(probes()).toBe(1);
    vi.setSystemTime(31_000);
    answers.push({ stdout: "gh version 2" });
    expect((await enrichGitStatus(status, "/repo")).ghAvailable).toBe(true);
    vi.setSystemTime(10 * 60_000);
    expect((await enrichGitStatus(status, "/repo")).ghAvailable).toBe(true);
    expect(probes()).toBe(2);
  });
});

describe("required checks that have not started", () => {
  const passed = { ...row, state: "OPEN", mergeStateStatus: "BLOCKED", baseRefName: "release/1", statusCheckRollup: [{ name: "lint", status: "COMPLETED", conclusion: "SUCCESS" }] };
  const rules = (...names: string[]) => ({ stdout: JSON.stringify([{ type: "deletion" }, { type: "required_status_checks", parameters: { required_status_checks: names.map((context) => ({ context })) } }]) });
  const branch = (...names: string[]) => ({ stdout: JSON.stringify({ protected: names.length > 0, protection: { required_status_checks: { contexts: names } } }) });
  const refused = { code: 1, stderr: "HTTP 403" };
  const apiCalls = () => mocks.spawn.mock.calls.filter((call) => call[1]?.[0] === "api").map((call) => call[1][1] as string);

  it("keeps the checks pending while GitHub waits for one, and asks for the rules once", async () => {
    answers.push({ stdout: JSON.stringify(passed) }, rules("lint", "e2e"), branch("lint", "build"));
    expect((await viewPullRequest("/repo", "fix"))?.checks).toBe("pending");
    expect(apiCalls()).toEqual(["repos/example/repo/rules/branches/release%2F1?per_page=100", "repos/example/repo/branches/release%2F1"]);
    answers.push({ stdout: JSON.stringify({ ...passed, statusCheckRollup: ["lint", "e2e", "build"].map((name) => ({ name, status: "COMPLETED", conclusion: "SUCCESS" })) }) });
    expect((await viewPullRequest("/repo", "fix"))?.checks).toBe("success");
    expect(apiCalls()).toHaveLength(2);
  });

  it("asks nothing more when nothing holds the merge up, or a check already says why", async () => {
    answers.push({ stdout: JSON.stringify({ ...passed, mergeStateStatus: "CLEAN" }) });
    expect((await viewPullRequest("/repo", "fix"))?.checks).toBe("success");
    answers.push({ stdout: JSON.stringify({ ...passed, statusCheckRollup: [{ name: "lint", status: "COMPLETED", conclusion: "FAILURE" }] }) });
    expect((await viewPullRequest("/repo", "fix"))?.checks).toBe("failure");
    expect(apiCalls()).toEqual([]);
  });

  it("does not call them passed when the rules cannot be read, unless a review explains the wait", async () => {
    answers.push({ stdout: JSON.stringify(passed) }, refused, refused);
    expect((await viewPullRequest("/repo", "fix"))?.checks).toBe("pending");
    answers.push({ stdout: JSON.stringify({ ...passed, reviewDecision: "REVIEW_REQUIRED" }) });
    expect((await viewPullRequest("/repo", "fix"))?.checks).toBe("success");
  });

  it("lists the missing ones in the pull request's checks", async () => {
    mocks.spawn.mockImplementation((command: string, args: string[]) => {
      const at = args[1] ?? "";
      const answer = command === "git" ? { stdout: remote } : args[0] === "pr" && at === "view" ? { stdout: JSON.stringify(passed) }
        : at.includes("/rules/branches/") ? rules("e2e") : at.includes("/branches/") ? branch() : { stdout: "" };
      const child = Object.assign(new EventEmitter(), { stdout: new PassThrough(), stderr: new PassThrough(), kill: vi.fn(), stdin: new PassThrough() });
      setImmediate(() => { child.stdout.end(answer.stdout); child.stderr.end(""); child.emit("close", 0); });
      return child;
    });
    const detail = await readPullRequestDetail("/repo", 3);
    expect(detail?.checks).toBe("pending");
    expect(detail?.checkRuns.map((check) => [check.name, check.state])).toEqual([["e2e", "pending"], ["lint", "success"]]);
  });
});
