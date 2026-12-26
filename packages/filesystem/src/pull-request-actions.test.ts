import type { PullRequestAction } from "@capsule/shared";
import { describe, expect, it } from "vitest";
import { runPullRequestAction } from "./pull-request-actions.js";
import type { ReviewCommand } from "./github-reviews.js";

const head = "a".repeat(40);
const url = "https://github.com/acme/web/pull/7";
const action = (kind: PullRequestAction["kind"], change: Partial<PullRequestAction> = {}): PullRequestAction => ({ kind, url, number: 7, headCommit: head, ...change });
const squash = { method: "squash" as const, auto: false };

/** GitHub as it answers here. Nothing in this file reaches the network. */
function github({ standing = {}, runs = [], refuse }: { standing?: Record<string, unknown>; runs?: unknown[]; refuse?: string } = {}) {
  const sent: string[][] = [];
  const run: ReviewCommand = async (command, args) => {
    if (command === "git") return { ok: true, stdout: "origin\tgit@github.com:Acme/web.git (fetch)\n", stderr: "" };
    if (args[1] === "graphql") return { ok: true, stderr: "", stdout: JSON.stringify({ data: { repository: { pullRequest: { state: "OPEN", headRefOid: head, viewerDidAuthor: false, viewerLatestReview: null, reviews: { totalCount: 0 }, ...standing } } } }) };
    if (args[0] === "api") return { ok: true, stderr: "", stdout: JSON.stringify({ workflow_runs: runs }) };
    sent.push(args);
    return refuse ? { ok: false, stdout: "", stderr: refuse } : { ok: true, stdout: "", stderr: "" };
  };
  return { run, sent };
}

describe("changing a pull request on GitHub", () => {
  it("merges another branch's pull request at the commit that was shown", async () => {
    const { run, sent } = github();
    expect(await runPullRequestAction("/repo", action("merge"), squash, run)).toBe("Merged #7.");
    expect(sent).toEqual([["pr", "merge", url, "--squash", "--match-head-commit", head]]);
    expect(await runPullRequestAction("/repo", action("merge"), { method: "rebase", auto: true }, run)).toMatch(/will merge once/);
    expect(sent[1]).toEqual(["pr", "merge", url, "--rebase", "--auto", "--match-head-commit", head]);
  });

  it("marks ready, and closes without deleting the branch", async () => {
    const { run, sent } = github();
    await runPullRequestAction("/repo", action("ready"), squash, run);
    expect(await runPullRequestAction("/repo", action("close"), squash, run)).toMatch(/branch is still there/);
    expect(sent).toEqual([["pr", "ready", url], ["pr", "close", url]]);
  });

  it("runs only this commit's failed runs again", async () => {
    const { run, sent } = github({ runs: [
      { id: 1, head_sha: head, conclusion: "failure" }, { id: 2, head_sha: head, conclusion: "success" },
      { id: 3, head_sha: "b".repeat(40), conclusion: "failure" }, { id: 4, head_sha: head, conclusion: null }, { id: 5, head_sha: head, conclusion: "timed_out" },
    ] });
    expect(await runPullRequestAction("/repo", action("rerun"), squash, run)).toBe("Running the failed checks of 2 workflows again.");
    expect(sent).toEqual([1, 5].map((id) => ["run", "rerun", String(id), "--failed", "--repo", "github.com/acme/web"]));
    await expect(runPullRequestAction("/repo", action("rerun"), squash, github().run)).rejects.toThrow(/No failed GitHub Actions run/);
  });

  it.each(["merge", "ready", "close", "rerun"] as const)("sends nothing to %s when what was shown has changed", async (kind) => {
    for (const [standing, change, message] of [
      [{ headRefOid: "b".repeat(40) }, {}, /New commits arrived/],
      [{ state: "MERGED" }, {}, /already merged/],
      [{}, { url: "https://github.com/else/web/pull/7" }, /does not belong/],
      [{}, { number: 8 }, /does not belong/],
      [{}, { headCommit: "--admin" }, /Refresh the pull request/],
    ] as const) {
      const { run, sent } = github({ standing, runs: [{ id: 1, head_sha: head, conclusion: "failure" }] });
      await expect(runPullRequestAction("/repo", action(kind, change), squash, run)).rejects.toThrow(message);
      expect(sent).toEqual([]);
    }
  });

  it("says when it cannot tell whether it happened, and sends it once", async () => {
    const { run, sent } = github({ refuse: "gh timed out." });
    await expect(runPullRequestAction("/repo", action("merge"), squash, run)).rejects.toThrow(/may have happened/);
    expect(sent).toHaveLength(1);
    await expect(runPullRequestAction("/repo", action("close"), squash, github({ refuse: "gh: Must have admin rights" }).run)).rejects.toThrow(/may not have permission/);
  });
});
