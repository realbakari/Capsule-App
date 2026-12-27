import {
  inDiff, parseUnifiedDiff, reviewNeeds,
  type GitPullRequestActivity, type PullRequestReviewInput, type PullRequestReviewReceipt, type PullRequestReviewVerdict, type PullRequestViewer,
} from "@capsule/shared";
import type { CommandResult } from "./github-read.js";
import { diffTooLarge, readPullRequestPatch } from "./pull-request-diff.js";
import { checkoutGithubRepos, githubRepoFromPullRequestUrl, sameGithubRepo, type GithubRepoRef } from "./github-stacks.js";
import { remoteCommandFailure } from "./remote-errors.js";

export type ReviewCommand = (command: string, args: string[], cwd: string, timeout: number, input?: string) => Promise<CommandResult>;

const READ_TIMEOUT_MS = 20_000;
const POST_TIMEOUT_MS = 30_000;
const EVENTS: Record<PullRequestReviewVerdict, string> = { comment: "COMMENT", approve: "APPROVE", "request-changes": "REQUEST_CHANGES" };
const POSTED: Record<PullRequestReviewVerdict, string> = { comment: "Review posted.", approve: "Approved.", "request-changes": "Changes requested." };
const UNSURE = "GitHub did not confirm the review. It may have been posted. Refresh before trying again.";

const VIEWER_QUERY = "query=query($owner:String!,$name:String!,$number:Int!){repository(owner:$owner,name:$name){pullRequest(number:$number){"
  + "state headRefOid baseRefOid viewerDidAuthor viewerLatestReview{state commit{oid}} reviews(states:PENDING,first:1){totalCount}}}}";

const THREADS_QUERY = "query=query($owner:String!,$name:String!,$number:Int!){repository(owner:$owner,name:$name){pullRequest(number:$number){"
  + "reviewThreads(last:100){nodes{isResolved isOutdated path line comments(first:50){nodes{databaseId body createdAt author{login}}}}}}}}";

/**
 * Comments made on lines of the diff, as the conversations they belong to:
 * the first comment, with its replies and whether it was settled. The plain
 * list GitHub also offers says neither. Undefined when it could not be read.
 */
export function parseReviewThreads(raw: string): GitPullRequestActivity[] | undefined {
  let threads: unknown;
  try { threads = (JSON.parse(raw) as { data?: { repository?: { pullRequest?: { reviewThreads?: { nodes?: unknown } } } } }).data?.repository?.pullRequest?.reviewThreads?.nodes; } catch { return undefined; }
  if (!Array.isArray(threads)) return undefined;
  return threads.flatMap((thread: Record<string, unknown> | null): GitPullRequestActivity[] => {
    const nodes = (thread?.comments as { nodes?: unknown } | undefined)?.nodes;
    const comments = (Array.isArray(nodes) ? nodes : []).flatMap((node: Record<string, unknown> | null): GitPullRequestActivity[] =>
      typeof node?.databaseId !== "number" || typeof node.body !== "string" ? [] : [{
        id: `inline-${node.databaseId}`, kind: "comment", author: (node.author as { login?: string } | null)?.login, body: node.body,
        createdAt: typeof node.createdAt === "string" ? node.createdAt : undefined,
      }]);
    const [first, ...replies] = comments;
    if (!first || !thread) return [];
    return [{
      ...first,
      ...(typeof thread.path === "string" ? { path: thread.path } : {}),
      ...(typeof thread.line === "number" ? { line: thread.line } : {}),
      thread: { resolved: thread.isResolved === true, outdated: thread.isOutdated === true },
      ...(replies.length ? { replies } : {}),
    }];
  });
}

export async function readReviewThreads(cwd: string, url: string, number: number, run: ReviewCommand): Promise<GitPullRequestActivity[] | undefined> {
  const repo = githubRepoFromPullRequestUrl(url);
  if (!repo) return undefined;
  const result = await run("gh", ["api", "graphql", "--hostname", repo.host, "-f", THREADS_QUERY, "-f", `owner=${repo.owner}`, "-f", `name=${repo.repo}`, "-F", `number=${number}`], cwd, READ_TIMEOUT_MS);
  return result.ok ? parseReviewThreads(result.stdout) : undefined;
}

export interface Standing extends PullRequestViewer {
  state: string;
  head: string;
  base?: string;
}

function parseStanding(raw: string): Standing | undefined {
  let row;
  try { row = (JSON.parse(raw) as { data?: { repository?: { pullRequest?: Record<string, unknown> } } }).data?.repository?.pullRequest; } catch { return undefined; }
  if (!row || typeof row.state !== "string" || typeof row.headRefOid !== "string" || typeof row.viewerDidAuthor !== "boolean") return undefined;
  const last = row.viewerLatestReview as { state?: unknown; commit?: { oid?: unknown } | null } | null | undefined;
  const pending = (row.reviews as { totalCount?: unknown } | null | undefined)?.totalCount;
  return {
    state: row.state, head: row.headRefOid, author: row.viewerDidAuthor,
    ...(typeof row.baseRefOid === "string" ? { base: row.baseRefOid } : {}),
    ...(typeof pending === "number" && pending > 0 ? { pending: true } : {}),
    ...(typeof last?.state === "string" ? { review: { state: last.state, ...(typeof last.commit?.oid === "string" ? { commit: last.commit.oid } : {}) } } : {}),
  };
}

/** The repository a pull request is in, when this folder has it as a remote. Nothing is sent to any other. */
export async function ownRepository(cwd: string, pullRequest: { url: string; number: number }, run: ReviewCommand): Promise<GithubRepoRef> {
  const repo = githubRepoFromPullRequestUrl(pullRequest.url);
  if (!repo || !pullRequest.url.replace(/[?#].*$/u, "").replace(/\/$/u, "").endsWith(`/pull/${pullRequest.number}`)
    || !(await checkoutGithubRepos(cwd, run)).some((remote) => sameGithubRepo(repo, remote))) {
    throw new Error("This pull request does not belong to this folder's GitHub remote.");
  }
  return repo;
}

export async function readStanding(cwd: string, repo: GithubRepoRef, number: number, run: ReviewCommand): Promise<Standing | undefined> {
  const result = await run("gh", ["api", "graphql", "--hostname", repo.host, "-f", VIEWER_QUERY, "-f", `owner=${repo.owner}`, "-f", `name=${repo.repo}`, "-F", `number=${number}`], cwd, READ_TIMEOUT_MS);
  return result.ok ? parseStanding(result.stdout) : undefined;
}

/** How the signed-in person stands with a pull request. Absent when GitHub did not say. */
export async function readPullRequestViewer(cwd: string, url: string, number: number, run: ReviewCommand): Promise<PullRequestViewer | undefined> {
  const repo = githubRepoFromPullRequestUrl(url);
  const standing = repo && await readStanding(cwd, repo, number, run);
  if (!standing) return undefined;
  const { state: _state, head: _head, base: _base, ...viewer } = standing;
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
  const repo = await ownRepository(cwd, review, run);
  const standing = await readStanding(cwd, repo, review.number, run);
  if (!standing) throw new Error("GitHub could not be asked about this pull request. Nothing was posted. Check your connection and “gh auth status”, then try again.");
  if (standing.state !== "OPEN") throw new Error(`This pull request is ${standing.state.toLowerCase()}. Nothing was posted.`);
  if (standing.author && review.verdict !== "comment") throw new Error("You opened this pull request, so GitHub only lets you comment on it.");
  if (standing.pending) throw new Error("You have an unfinished review of this pull request on GitHub. Submit or discard it there first.");
  if (standing.head.toLowerCase() !== review.headCommit.toLowerCase()) {
    throw new Error("New commits arrived since you read this. Nothing was posted. Refresh, look at what changed, then post your review.");
  }
  if (review.comments.length) {
    const patch = await run("gh", ["pr", "diff", String(review.number), "--repo", `${repo.host}/${repo.owner}/${repo.repo}`, "--color=never"], cwd, READ_TIMEOUT_MS);
    const text = patch.ok ? patch.stdout : diffTooLarge(patch.stderr) && standing.base
      ? (await readPullRequestPatch(cwd, { number: review.number, url: review.url, base: standing.base, head: standing.head }, run))?.patch : undefined;
    if (text === undefined) throw new Error("The diff could not be read again to place your line notes. Nothing was posted. Try again.");
    const files = parseUnifiedDiff(text);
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
    ? remoteCommandFailure(stderr, "GitHub could not be reached. Nothing was posted. Check your connection and “gh auth status”.") : UNSURE;
  if (status.startsWith("5")) return UNSURE;
  if (status === "422") {
    const said = `${stdout}\n${stderr}`;
    if (/own pull request/iu.test(said)) return "You opened this pull request, so GitHub only lets you comment on it.";
    if (/pending review/iu.test(said)) return "You have an unfinished review of this pull request on GitHub. Submit or discard it there first.";
    return "GitHub did not accept the review. Refresh, check that your line notes are still on changed lines, then try again.";
  }
  return remoteCommandFailure(stderr, "GitHub did not accept the review. Check your access to this repository.");
}
