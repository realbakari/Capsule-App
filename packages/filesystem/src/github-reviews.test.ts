import type { PullRequestReviewInput } from "@capsule/shared";
import { describe, expect, it } from "vitest";
import { readPullRequestViewer, submitPullRequestReview, type ReviewCommand } from "./github-reviews.js";

const head = "a".repeat(40);
const url = "https://github.com/acme/web/pull/7";
const diff = "diff --git a/a.ts b/a.ts\n--- a/a.ts\n+++ b/a.ts\n@@ -1 +1 @@\n-old\n+new\n";
const review = (change: Partial<PullRequestReviewInput> = {}): PullRequestReviewInput => ({
  url, number: 7, headCommit: head, verdict: "approve", body: " Looks right ", comments: [{ path: "a.ts", line: 1, side: "left", lineText: "old", body: "Keep this?" }], ...change,
});

/** GitHub as it answers here. Nothing in this file reaches the network. */
function github(standing: Record<string, unknown> = {}, post: { ok: boolean; stdout: string; stderr: string } = { ok: true, stdout: JSON.stringify({ html_url: `${url}#pullrequestreview-1` }), stderr: "" }) {
  const posts: Array<{ args: string[]; body: Record<string, unknown> }> = [];
  const run: ReviewCommand = async (command, args, _cwd, _timeout, input) => {
    if (command === "git") return { ok: true, stdout: "origin\tgit@github.com:Acme/web.git (fetch)\n", stderr: "" };
    if (args[1] === "graphql") return { ok: true, stderr: "", stdout: JSON.stringify({ data: { repository: { pullRequest: { state: "OPEN", headRefOid: head, viewerDidAuthor: false, viewerLatestReview: null, reviews: { totalCount: 0 }, ...standing } } } }) };
    if (args[0] === "pr" && args[1] === "diff") return { ok: true, stdout: diff, stderr: "" };
    posts.push({ args, body: JSON.parse(input ?? "") as Record<string, unknown> });
    return post;
  };
  return { run, posts };
}

describe("posting a review", () => {
  it("pins the review to the commit that was read and names the side of each line", async () => {
    const { run, posts } = github();
    expect(await submitPullRequestReview("/repo", review(), run)).toEqual({ detail: "Approved.", url: `${url}#pullrequestreview-1` });
    expect(posts).toHaveLength(1);
    expect(posts[0]!.args).toEqual(["api", "--hostname", "github.com", "--method", "POST", "repos/acme/web/pulls/7/reviews", "--input", "-"]);
    expect(posts[0]!.body).toEqual({ commit_id: head, event: "APPROVE", body: "Looks right", comments: [{ path: "a.ts", line: 1, side: "LEFT", body: "Keep this?" }] });
  });

  it.each([
    ["a branch that moved", { headRefOid: "b".repeat(40) }, {}, /New commits arrived/],
    ["a merged pull request", { state: "MERGED" }, {}, /is merged/],
    ["an approval of one's own", { viewerDidAuthor: true }, {}, /You opened this/],
    ["a review already begun on GitHub", { reviews: { totalCount: 1 } }, {}, /unfinished review/],
    ["a line that reads differently now", {}, { comments: [{ path: "a.ts", line: 1, side: "right", lineText: "other", body: "Hm" }] }, /a\.ts:1 is no longer/],
    ["another repository", {}, { url: "https://github.com/else/web/pull/7" }, /does not belong/],
    ["a number that is not the address's", {}, { number: 8 }, /does not belong/],
    ["an empty comment", {}, { verdict: "comment", body: "", comments: [] }, /summary or a line note/],
  ] as const)("sends nothing for %s", async (_name, standing, change, message) => {
    const { run, posts } = github(standing);
    await expect(submitPullRequestReview("/repo", review(change as Partial<PullRequestReviewInput>), run)).rejects.toThrow(message);
    expect(posts).toEqual([]);
  });

  it("lets an author comment", async () => {
    const { run } = github({ viewerDidAuthor: true });
    expect((await submitPullRequestReview("/repo", review({ verdict: "comment" }), run)).detail).toBe("Review posted.");
  });

  it.each([
    ["gh timed out.", /may have been posted/],
    ["gh: Server Error (HTTP 502)", /may have been posted/],
    ["unexpected EOF", /may have been posted/],
    ["gh: Not Found (HTTP 404)", /not accessible/],
    ["dial tcp: lookup api.github.com: no such host", /Nothing was posted|Could not reach/],
  ])("never sends twice, and says so when it can't tell: %s", async (stderr, message) => {
    const { run, posts } = github({}, { ok: false, stdout: "", stderr });
    await expect(submitPullRequestReview("/repo", review(), run)).rejects.toThrow(message);
    expect(posts).toHaveLength(1);
  });

  it("explains a refusal in words of its own", async () => {
    const { run } = github({}, { ok: false, stdout: JSON.stringify({ errors: ["User can only have one pending review per pull request"] }), stderr: "gh: Unprocessable Entity (HTTP 422)" });
    await expect(submitPullRequestReview("/repo", review(), run)).rejects.toThrow(/unfinished review/);
  });
});

describe("how the reader stands", () => {
  it("reports their last review and the commit it was about", async () => {
    const { run } = github({ viewerLatestReview: { state: "APPROVED", commit: { oid: "b".repeat(40) } } });
    expect(await readPullRequestViewer("/repo", url, 7, run)).toEqual({ author: false, review: { state: "APPROVED", commit: "b".repeat(40) } });
  });
  it("is absent, not guessed, when GitHub does not say", async () => {
    expect(await readPullRequestViewer("/repo", url, 7, async () => ({ ok: false, stdout: "", stderr: "offline" }))).toBeUndefined();
    expect(await readPullRequestViewer("/repo", "not an address", 7, github().run)).toBeUndefined();
  });
});
