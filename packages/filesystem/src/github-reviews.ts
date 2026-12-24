import {
  inDiff, parseUnifiedDiff, reviewNeeds,
  type PullRequestReviewInput, type PullRequestReviewReceipt, type PullRequestReviewVerdict, type PullRequestViewer,
} from "@capsule/shared";
import type { CommandResult } from "./github-read.js";
import { checkoutGithubRepos, githubRepoFromPullRequestUrl, sameGithubRepo, type GithubRepoRef } from "./github-stacks.js";
import { remoteCommandFailure } from "./remote-errors.js";

export type ReviewCommand = (command: string, args: string[], cwd: string, timeout: number, input?: string) => Promise<CommandResult>;

const READ_TIMEOUT_MS = 20_000;
const POST_TIMEOUT_MS = 30_000;
const EVENTS: Record<PullRequestReviewVerdict, string> = { comment: "COMMENT", approve: "APPROVE", "request-changes": "REQUEST_CHANGES" };
const POSTED: Record<PullRequestReviewVerdict, string> = { comment: "Review posted.", approve: "Approved.", "request-changes": "Changes requested." };
const UNSURE = "GitHub did not confirm the review. It may have been posted. Refresh before trying again.";

const VIEWER_QUERY = "query=query($owner:String!,$name:String!,$number:Int!){repository(owner:$owner,name:$name){pullRequest(number:$number){"
  + "state headRefOid viewerDidAuthor viewerLatestReview{state commit{oid}} reviews(states:PENDING,first:1){totalCount}}}}";

interface Standing extends PullRequestViewer {
  state: string;
  head: string;
}

function parseStanding(raw: string): Standing | undefined {
  let row;
  try { row = (JSON.parse(raw) as { data?: { repository?: { pullRequest?: Record<string, unknown> } } }).data?.repository?.pullRequest; } catch { return undefined; }
  if (!row || typeof row.state !== "string" || typeof row.headRefOid !== "string" || typeof row.viewerDidAuthor !== "boolean") return undefined;
  const last = row.viewerLatestReview as { state?: unknown; commit?: { oid?: unknown } | null } | null | undefined;
  const pending = (row.reviews as { totalCount?: unknown } | null | undefined)?.totalCount;
  return {
    state: row.state, head: row.headRefOid, author: row.viewerDidAuthor,
    ...(typeof pending === "number" && pending > 0 ? { pending: true } : {}),
    ...(typeof last?.state === "string" ? { review: { state: last.state, ...(typeof last.commit?.oid === "string" ? { commit: last.commit.oid } : {}) } } : {}),
  };
}

async function readStanding(cwd: string, repo: GithubRepoRef, number: number, run: ReviewCommand): Promise<Standing | undefined> {
  const result = await run("gh", ["api", "graphql", "--hostname", repo.host, "-f", VIEWER_QUERY, "-f", `owner=${repo.owner}`, "-f", `name=${repo.repo}`, "-F", `number=${number}`], cwd, READ_TIMEOUT_MS);
  return result.ok ? parseStanding(result.stdout) : undefined;
}

/** How the signed-in person stands with a pull request. Absent when GitHub did not say. */
export async function readPullRequestViewer(cwd: string, url: string, number: number, run: ReviewCommand): Promise<PullRequestViewer | undefined> {
  const repo = githubRepoFromPullRequestUrl(url);
  const standing = repo && await readStanding(cwd, repo, number, run);
  if (!standing) return undefined;
  const { state: _state, head: _head, ...viewer } = standing;
  return viewer;
}

/**
 * Posts one review. Everything is read again first, because a verdict is
 * about the code that was read: a branch that moved, a closed pull request or
 * a line that reads differently is refused before anything is sent. It is
 * sent once; an answer that never came is not a reason to send it twice.
 */
export async function submitPullRequestReview(cwd: string, review: PullRequestReviewInput, run: ReviewCommand): Promise<PullRequestReviewReceipt> {
  const needs = reviewNeeds(review);
  if (needs) throw new Error(needs);
  const repo = githubRepoFromPullRequestUrl(review.url);
  if (!repo || !review.url.replace(/[?#].*$/u, "").replace(/\/$/u, "").endsWith(`/pull/${review.number}`)
    || !(await checkoutGithubRepos(cwd, run)).some((remote) => sameGithubRepo(repo, remote))) {
    throw new Error("This pull request does not belong to this folder's GitHub remote.");
  }
  const standing = await readStanding(cwd, repo, review.number, run);
  if (!standing) throw new Error("GitHub could not be asked about this pull request. Nothing was posted. Check your connection and `gh auth status`, then try again.");
  if (standing.state !== "OPEN") throw new Error(`This pull request is ${standing.state.toLowerCase()}. Nothing was posted.`);
  if (standing.author && review.verdict !== "comment") throw new Error("You opened this pull request, so GitHub only lets you comment on it.");
  if (standing.pending) throw new Error("You have an unfinished review of this pull request on GitHub. Submit or discard it there first.");
  if (standing.head.toLowerCase() !== review.headCommit.toLowerCase()) {
    throw new Error("New commits arrived since you read this. Nothing was posted. Refresh, look at what changed, then post your review.");
  }
  if (review.comments.length) {
    const patch = await run("gh", ["pr", "diff", String(review.number), "--repo", `${repo.host}/${repo.owner}/${repo.repo}`, "--color=never"], cwd, READ_TIMEOUT_MS);
    if (!patch.ok) throw new Error("The diff could not be read again to place your line notes. Nothing was posted. Try again.");
    const files = parseUnifiedDiff(patch.stdout);
    const lost = review.comments.find((comment) => !inDiff(files, comment));
    if (lost) throw new Error(`${lost.path}:${lost.line} is no longer in this diff as you read it. Nothing was posted. Refresh and check that note.`);
  }
  const payload = {
    commit_id: review.headCommit,
    event: EVENTS[review.verdict],
    ...(review.body.trim() ? { body: review.body.trim() } : {}),
    comments: review.comments.map(({ path, line, side, body }) => ({ path, line, side: side === "left" ? "LEFT" : "RIGHT", body: body.trim() })),
  };
  const result = await run("gh", ["api", "--hostname", repo.host, "--method", "POST", `repos/${repo.owner}/${repo.repo}/pulls/${review.number}/reviews`, "--input", "-"],
    cwd, POST_TIMEOUT_MS, JSON.stringify(payload));
  if (!result.ok) throw new Error(refusal(result));
  let url: unknown;
  try { url = (JSON.parse(result.stdout) as { html_url?: unknown }).html_url; } catch { /* It was accepted; only its address is missing. */ }
  return { detail: POSTED[review.verdict], ...(typeof url === "string" && githubRepoFromPullRequestUrl(url.split("#")[0]) ? { url } : {}) };
}

function refusal({ stdout, stderr }: CommandResult): string {
  const status = /\(HTTP (\d{3})\)/u.exec(stderr)?.[1];
  if (!status) return /could not resolve host|no such host|failed to connect|connection refused|network is unreachable|gh auth login|ENOENT/iu.test(stderr)
    ? remoteCommandFailure(stderr, "GitHub could not be reached. Nothing was posted. Check your connection and `gh auth status`.") : UNSURE;
  if (status.startsWith("5")) return UNSURE;
  if (status === "422") {
    const said = `${stdout}\n${stderr}`;
    if (/own pull request/iu.test(said)) return "You opened this pull request, so GitHub only lets you comment on it.";
    if (/pending review/iu.test(said)) return "You have an unfinished review of this pull request on GitHub. Submit or discard it there first.";
    return "GitHub did not accept the review. Refresh, check that your line notes are still on changed lines, then try again.";
  }
  return remoteCommandFailure(stderr, "GitHub did not accept the review. Check your access to this repository.");
}
