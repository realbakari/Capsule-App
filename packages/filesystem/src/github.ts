import { clearPullRequestHosts, foreignPullRequestHost, pullRequestHeads } from "./pull-request-host.js";
import { diffTooLarge, readPullRequestPatch } from "./pull-request-diff.js";
import { FORK_FIELDS, fetchPullRequest as fetchPullRequestFrom, parseFork } from "./pull-request-checkout.js";
import { inRepository } from "./git-process.js";
import { ReadBackoff } from "./read-backoff.js";
import { spawn } from "node:child_process";
import { tmpdir } from "node:os";
import path from "node:path";
import { gitHeld } from "./git-trust.js";
import { avatarsFor } from "./avatars.js";
import { remoteCommandFailure } from "./remote-errors.js";
import { INCOMPLETE_GITHUB_RESPONSE, isIncompleteResponse, readGhJson } from "./github-read.js";
import type {
  GitPullRequest,
  GitPullRequestActivity,
  GitPullRequestCheck,
  GitPullRequestLabel,
  GitPullRequestDetail,
  GitPullRequestStackAction,
  GitStatus,
  GithubIssue,
  PrMergeMethod,
  PullRequestAction,
  PullRequestReviewInput,
  PullRequestReviewReceipt,
} from "@capsule/shared";
import { runPullRequestAction } from "./pull-request-actions.js";
import { awaitedChecks, clearRequiredChecks } from "./required-checks.js";
import { readPullRequestViewer, readReviewThreads, submitPullRequestReview as submitGithubReview } from "./github-reviews.js";
import {
  enrichPullRequestsWithStacks,
  mergePullRequestStack as mergeGithubPullRequestStack,
  readPullRequestStack,
  rebasePullRequestStack as rebaseGithubPullRequestStack,
} from "./github-stacks.js";

/*
 * `gh` reaches GitHub, and on a busy repository it is not quick: listing pull
 * requests on a repository with thousands of them measured between 7.6 and 9.0
 * seconds here. Run synchronously on Electron's main process that is not a
 * slow list — it is nine seconds in which the window does not redraw, no other
 * IPC call is answered, and the app is indistinguishable from hung. Everything
 * that reaches the network and local Git reads use asynchronous subprocesses.
 */
/** Runs Git or `gh`, which starts Git to learn which repository it is in. */
async function runAsync(
  command: string,
  args: string[],
  cwd: string,
  timeout = 12_000,
  input?: string,
): Promise<{ ok: boolean; stdout: string; stderr: string; }> {
  const held = await gitHeld(cwd);
  if (held) return { ok: false, stdout: "", stderr: held };
  return new Promise((resolve) => {
    let child: ReturnType<typeof spawn>;
    try {
      child = spawn(command, args, { cwd });
    } catch {
      resolve({ ok: false, stdout: "", stderr: `Could not run ${command}.` });
      return;
    }
    let stdout = "";
    let stderr = "";
    let outputBytes = 0;
    let settled = false;
    const finish = (result: { ok: boolean; stdout: string; stderr: string; }) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(result);
    };
    const timer = setTimeout(() => {
      child.kill();
      finish({ ok: false, stdout, stderr: stderr.trim() || `${command} timed out.` });
    }, timeout);
    // Unref so a pending lookup cannot hold the app open at quit.
    timer.unref?.();
    if (input !== undefined) {
      // A command that leaves before reading its input reports why through its exit, not here.
      child.stdin?.on("error", () => undefined);
      child.stdin?.end(input);
    }
    child.stdout?.setEncoding("utf8");
    child.stderr?.setEncoding("utf8");
    child.stdout?.on("data", (chunk: string) => {
      if (settled) return;
      outputBytes += Buffer.byteLength(chunk);
      if (outputBytes > 16 * 1024 * 1024) {
        child.kill();
        finish({ ok: false, stdout: "", stderr: "The command response is too large to display." });
        return;
      }
      stdout += chunk;
    });
    child.stderr?.on("data", (chunk: string) => {
      if (!settled) stderr = (stderr + chunk).slice(-16_384);
    });
    child.on("error", (error: Error) => finish({ ok: false, stdout, stderr: error.message }));
    child.on("close", (code) => finish({ ok: code === 0, stdout, stderr: stderr.trim() }));
  });
}

/*
 * Whether `gh` exists. enrichGitStatus asks on every git refresh, so a yes is
 * kept for the life of the app. A no may only be a busy computer, or come
 * before someone installs it, so it is asked again after a while.
 */
const GH_RETRY_MS = 30_000;
let ghPresent: { ok: boolean; at: number } | undefined;
let ghProbe: Promise<boolean> | undefined;

const pullRequestCache = new Map<string, { value?: GitPullRequest; at: number; }>();
const pullRequestAttempts = new Map<string, number>();
const pullRequestIdentities = new Map<string, string>();
const pullRequestReads = new Map<string, number>();
let pullRequestEpoch = 0;
const readBackoff = new ReadBackoff();

export async function ghAvailable(): Promise<boolean> {
  if (ghPresent && (ghPresent.ok || Date.now() - ghPresent.at < GH_RETRY_MS)) return ghPresent.ok;
  ghProbe ??= runAsync("gh", ["--version"], tmpdir(), 5_000).then((result) => result.ok);
  const pending = ghProbe;
  const ok = await pending;
  if (ghProbe === pending) { ghPresent = { ok, at: Date.now() }; ghProbe = undefined; }
  return ok;
}

/** Forgets the cached answer, for a Doctor run that re-checks the environment. */
export function clearGhCache(): void {
  readBackoff.clear();
  clearPullRequestHosts();
  clearRequiredChecks();
  ghPresent = undefined;
  ghProbe = undefined;
  pullRequestCache.clear();
  pullRequestAttempts.clear();
  pullRequestIdentities.clear();
  pullRequestReads.clear();
  pullRequestEpoch++;
  pullRequestListCache.clear();
  pullRequestListInFlight.clear();
  pullRequestListFailures.clear();
  pullRequestListIdentities.clear();
  pullRequestListReads.clear();
}

/** The description goes in through standard input, out of the process list. */
export function createPullRequestArgs(input: {
  title: string;
  draft: boolean;
  /** Left out, GitHub uses the repository's default branch. */
  base?: string;
}): string[] {
  const args = ["pr", "create", "--title", input.title, "--body-file", "-"];
  if (input.draft) args.push("--draft");
  // As one argument, so a branch name can never be read as an option.
  if (input.base) args.push(`--base=${input.base}`);
  return args;
}

/** `headCommit` ties the merge to the commit that was reviewed: GitHub refuses once the branch has moved. */
export function mergePullRequestArgs(method: PrMergeMethod, auto: boolean, target: string, headCommit?: string): string[] {
  if (!/^https:\/\/[^/]+\/[^/]+\/[^/]+\/pull\/\d+$/.test(target)) throw new Error("Select a pull request before merging.");
  const args = ["pr", "merge", target];
  if (method === "squash") args.push("--squash");
  else if (method === "rebase") args.push("--rebase");
  else args.push("--merge");
  if (auto) args.push("--auto");
  if (headCommit) {
    if (!/^[a-f0-9]{40}$/i.test(headCommit)) throw new Error("Refresh the pull request before merging.");
    args.push("--match-head-commit", headCommit);
  }
  return args;
}

/** The commit that is checked out, and the tree of every file in it. */
export async function lastCommitTree(cwd: string): Promise<{ commit: string; tree: string } | undefined> {
  const [commit, tree] = (await runAsync("git", ["log", "-1", "--pretty=%h %T"], cwd, 4000)).stdout.trim().split(" ");
  return commit && tree ? { commit, tree } : undefined;
}

export async function lastCommitSubject(cwd: string): Promise<string> {
  return (await runAsync("git", ["log", "-1", "--pretty=%s"], cwd, 4000)).stdout.trim();
}

/**
 * The pull request's description: what the branch did, commit by commit,
 * rather than the title again. One commit lends its own body.
 */
export function pullRequestBody(commits: ReadonlyArray<{ subject: string; body: string; }>, extra: readonly (string | undefined)[]): string {
  const summary = commits.length === 1 ? commits[0]!.body || "" : commits.map((commit) => `- ${commit.subject}`).join("\n");
  return [summary, ...extra.map((part) => part?.trim())].filter(Boolean).join("\n\n");
}

function checkRollup(
  value: unknown,
): GitPullRequest["checks"] {
  if (!Array.isArray(value) || value.length === 0) return "none";
  const states = value.map((item) => checkState((item ?? {}) as Record<string, unknown>));
  if (states.includes("failure")) return "failure";
  // A cancelled run neither passed nor failed: someone still has to decide.
  return states.includes("pending") || states.includes("cancelled") ? "pending" : "success";
}

/*
 * GitHub reports two kinds of check against a commit: a CheckRun from Actions
 * and the like, which carries a status and then a conclusion, and the older
 * StatusContext, which carries a single state. Both arrive in the same array.
 */
function checkState(item: Record<string, unknown>): GitPullRequestCheck["state"] {
  const status = String(item.status ?? "").toUpperCase();
  const raw = String(item.conclusion ?? item.state ?? "").toUpperCase();
  // A run that has not finished has no conclusion yet, whatever it will be.
  if (status && status !== "COMPLETED" && !raw) return "pending";
  switch (raw) {
    case "SUCCESS":
      return "success";
    case "FAILURE":
    case "ERROR":
    case "TIMED_OUT":
    case "STARTUP_FAILURE":
    case "ACTION_REQUIRED":
      return "failure";
    case "SKIPPED":
      return "skipped";
    case "NEUTRAL":
      return "neutral";
    case "CANCELLED":
      return "cancelled";
    case "PENDING":
    case "EXPECTED":
    case "STALE":
    case "QUEUED":
    case "IN_PROGRESS":
      return "pending";
    default:
      return status === "COMPLETED" ? "neutral" : "pending";
  }
}

/** Labels with the colour the repository assigned them. */
export function parseLabels(value: unknown): GitPullRequestLabel[] {
  if (!Array.isArray(value)) return [];
  const labels: GitPullRequestLabel[] = [];
  for (const entry of value) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
    const item = entry as Record<string, unknown>;
    const name = typeof item.name === "string" ? item.name : "";
    if (!name) continue;
    // GitHub stores six hex digits with no "#". Anything else is not a colour
    // we can trust into a stylesheet.
    const raw = typeof item.color === "string" ? item.color.replace(/^#/, "") : "";
    const color = /^[0-9a-f]{6}$/i.test(raw) ? raw.toLowerCase() : undefined;
    const description = typeof item.description === "string" && item.description
      ? item.description
      : undefined;
    labels.push({ name, ...(color ? { color } : {}), ...(description ? { description } : {}) });
  }
  return labels;
}

/**
 * The checks, one per name, most recent run wins.
 *
 * A branch pushed twice has two runs of the same check in the rollup, and
 * counting both makes "17 of 27 passing" a number that matches nothing anyone
 * can see. The newest run is the one that is true now.
 */
export function parseChecks(value: unknown): GitPullRequestCheck[] {
  if (!Array.isArray(value)) return [];
  const latest = new Map<string, GitPullRequestCheck>();
  for (const entry of value) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
    const item = entry as Record<string, unknown>;
    const name =
      (typeof item.name === "string" && item.name) ||
      (typeof item.context === "string" && item.context) ||
      "";
    if (!name) continue;
    const workflow = typeof item.workflowName === "string" ? item.workflowName : undefined;
    const check: GitPullRequestCheck = {
      name,
      ...(workflow ? { workflow } : {}),
      state: checkState(item),
      ...(typeof item.detailsUrl === "string" && item.detailsUrl
        ? { url: item.detailsUrl }
        : typeof item.targetUrl === "string" && item.targetUrl
          ? { url: item.targetUrl }
          : {}),
      ...(typeof item.startedAt === "string" ? { startedAt: item.startedAt } : {}),
      ...(typeof item.completedAt === "string" ? { completedAt: item.completedAt } : {}),
    };
    const key = `${workflow ?? ""}\u0000${name}`;
    const previous = latest.get(key);
    const when = check.completedAt ?? check.startedAt ?? "";
    const before = previous?.completedAt ?? previous?.startedAt ?? "";
    if (!previous || when >= before) latest.set(key, check);
  }
  return [...latest.values()].sort((left, right) => left.name.localeCompare(right.name));
}

/** What every reading of a pull request asks `gh` for. */
interface PullRequestRow { number?: number; url?: string; title?: string; isDraft?: boolean; state?: string }

export function parsePullRequestList(raw: string): GitPullRequest[] | undefined {
  try {
    const rows = JSON.parse(raw) as Array<PullRequestRow & {
      author?: { login?: string; name?: string; };
      headRefName?: string;
      createdAt?: string;
      updatedAt?: string;
    }>;
    if (!Array.isArray(rows) || rows.some((row) =>
      !row || typeof row !== "object" || !Number.isInteger(row.number) ||
      (row.number ?? 0) < 1 || typeof row.url !== "string" || !row.url
    )) return undefined;
    return rows.map((row) => ({
      number: row.number!,
      url: row.url!,
      title: row.title ?? `Pull request #${row.number}`,
      isDraft: Boolean(row.isDraft),
      state: row.state ?? "OPEN",
      checks: "none",
      author: row.author?.login || row.author?.name || undefined,
      headRefName: row.headRefName || undefined,
      createdAt: row.createdAt || undefined,
      updatedAt: row.updatedAt || undefined,
    }));
  } catch {
    return undefined;
  }
}

/*
 * The list, served from the last reading and refreshed behind it.
 *
 * `gh pr list` on a busy repository takes about ten seconds, and every visit
 * to the review pane reads it. The answer changes on the scale of minutes;
 * showing the last one immediately and replacing it when the new one lands is
 * both faster and no less true.
 */
const PR_LIST_TTL_MS = 120_000;
const pullRequestListCache = new Map<string, { value: GitPullRequest[]; at: number; }>();
const pullRequestListFailures = new Map<string, string>();
/*
 * The call itself, not a flag saying one is happening. Two callers arriving
 * together must share the one `gh pr list` — a flag let the second start its
 * own, so the first look ran the ten second command twice at once.
 */
const pullRequestListInFlight = new Map<string, Promise<GitPullRequest[] | undefined>>();
const pullRequestListIdentities = new Map<string, string>();
const pullRequestListReads = new Map<string, object>();

function refreshPullRequestList(cwd: string, key: string, epoch: number): Promise<GitPullRequest[] | undefined> {
  const existing = pullRequestListInFlight.get(key);
  if (existing) return existing;
  const current = () => epoch === pullRequestEpoch && pullRequestListIdentities.get(cwd) === key;
  const started = readPullRequestList(cwd).then(async (result) => {
    if (!current()) return undefined;
    if (result.value === undefined) {
      readBackoff.failed(key, result.error);
      pullRequestListFailures.set(cwd, listFailureReason(result.error));
      return undefined;
    }
    pullRequestListFailures.delete(cwd);
    readBackoff.clear(key);
    const value = await enrichPullRequestsWithStacks(cwd, result.value, runAsync);
    if (!current()) return undefined;
    pullRequestListCache.set(key, { value, at: Date.now() });
    return value;
  })
    .catch(() => undefined)
    .then((next) => {
      if (pullRequestListInFlight.get(key) === started) pullRequestListInFlight.delete(key);
      // A failed lookup must not erase a list that is merely old: a moment
      // offline should not empty the pane.
      if (next && current()) onPullRequestSettled?.();
      return next;
    });
  pullRequestListInFlight.set(key, started);
  return started;
}

/**
 * The list as last known, refreshing behind the answer.
 *
 * `known` is false until a reading has landed, so a caller can tell "not
 * fetched yet" from "this repository has no open pull requests" and wait for
 * `pending` rather than showing an empty pane.
 */
export async function pollPullRequestList(cwd: string, force = false): Promise<{
  value?: GitPullRequest[];
  known: boolean;
  stale: boolean;
  pending?: Promise<GitPullRequest[] | undefined>;
}> {
  cwd = path.resolve(cwd);
  const epoch = pullRequestEpoch;
  const read = {};
  pullRequestListReads.set(cwd, read);
  const remotes = await runAsync("git", ["remote", "-v"], cwd, 3000);
  if (epoch !== pullRequestEpoch || pullRequestListReads.get(cwd) !== read) return { known: false, stale: false };
  pullRequestListReads.delete(cwd);
  if (!remotes.ok) {
    pullRequestListFailures.set(cwd, "Could not identify this repository's remotes.");
    return { known: false, stale: false };
  }
  const key = JSON.stringify([cwd, remotes.stdout, epoch]);
  const previous = pullRequestListIdentities.get(cwd);
  if (previous !== key) {
    if (previous) { pullRequestListCache.delete(previous); readBackoff.clear(previous); }
    pullRequestListFailures.delete(cwd);
    pullRequestListIdentities.set(cwd, key);
  }
  const cached = pullRequestListCache.get(key);
  const fresh = cached && Date.now() - cached.at < PR_LIST_TTL_MS;
  const pending = (fresh && !force) || !readBackoff.ready(key, force) ? undefined : refreshPullRequestList(cwd, key, epoch);
  return {
    value: cached?.value,
    known: Boolean(cached),
    stale: Boolean(cached) && !fresh,
    ...(pending ? { pending } : {}),
  };
}

/** The open pull requests, or `undefined` when the host could not be asked. */
export async function listPullRequests(cwd: string): Promise<GitPullRequest[] | undefined> {
  return (await pollPullRequestList(cwd, true)).pending;
}

function readPullRequestList(cwd: string) {
  return readGhJson(
    [
      "pr",
      "list",
      "--limit",
      "50",
      "--json",
      "number,url,title,isDraft,state,author,headRefName,createdAt,updatedAt",
    ],
    cwd,
    parsePullRequestList,
    runAsync,
    30_000,
  );
}

/** Why the last listing for `cwd` failed, if the last one did. */
export function pullRequestListFailure(cwd: string): string | undefined {
  return pullRequestListFailures.get(path.resolve(cwd));
}

function actorName(value: unknown): string | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const actor = value as { login?: unknown; name?: unknown; };
  if (typeof actor.login === "string" && actor.login) return actor.login;
  return typeof actor.name === "string" && actor.name ? actor.name : undefined;
}

/**
 * Why the pull request list came back empty-handed, in plain language. A
 * folder with no GitHub remote is not a sign-in problem, so it has its own answer.
 */
export function listFailureReason(stderr: string, noun = "pull requests"): string {
  const text = stderr.trim();
  if (isIncompleteResponse(text)) return INCOMPLETE_GITHUB_RESPONSE;
  if (/no git remotes found|not a git repository/i.test(text)) {
    return `This folder has no GitHub remote, so there are no ${noun} to show.`;
  }
  // It suggests signing in, which is only right for a company GitHub that `gh` has not met.
  if (/none of the git remotes .*known GitHub host/i.test(text)) {
    return `This folder has no GitHub remote that gh knows, so there are no ${noun} to show. For a company GitHub, sign in to its address with “gh auth login”.`;
  }
  // Checked before the repository case, whose wording would otherwise claim a
  // missing `gh` binary ("executable file not found") was a missing repository.
  if (/executable file not found|ENOENT|command not found/i.test(text)) {
    return `The gh command is not installed, so ${noun} cannot be listed.`;
  }
  if (/could not resolve( to)? a repository|no such repository|repository not found/i.test(text)) {
    return "GitHub does not have a repository for this folder's remote.";
  }
  if (/authentication|not logged in|gh auth login|401|bad credentials/i.test(text)) {
    return "gh is not signed in to GitHub. Run “gh auth login” in a terminal, then refresh.";
  }
  if (/rate limit/i.test(text)) {
    return "GitHub is rate limiting this machine. Wait a few minutes, then refresh.";
  }
  if (/403|forbidden|resource not accessible/i.test(text)) {
    return "GitHub denied access. Check this account's repository permissions, then refresh.";
  }
  if (/timed out|dial tcp|network is unreachable|no such host|connection refused|error connecting/i.test(text)) {
    return "GitHub could not be reached. Check your connection, then refresh.";
  }
  /*
   * GitHub's own trouble, not the user's. It answers these with a paragraph
   * apologising and linking its GraphQL endpoint, which is not something to
   * put in a side panel — and nothing here needs fixing, only retrying.
   */
  if (/HTTP 5\d\d|bad gateway|service unavailable|internal server error/i.test(text)) {
    return "GitHub is having trouble right now. Try again in a moment.";
  }
  return text ? text.split("\n").filter(Boolean)[0]! : `${noun[0]!.toUpperCase()}${noun.slice(1)} could not be listed.`;
}

export const GH_MISSING_FOR_ISSUES = "The GitHub command-line tool (gh) is not installed. Install it and run “gh auth login”, then try again.";

/**
 * The repository's open issues, newest first, or why they cannot be listed.
 * One read, no retry and no cache: it runs when the user opens the picker.
 */
export async function listIssues(cwd: string): Promise<{ items?: GithubIssue[]; error?: string }> {
  if (!(await ghAvailable())) return { error: GH_MISSING_FOR_ISSUES };
  const result = await runAsync("gh", ["issue", "list", "--state", "open", "--limit", "100", "--json", "number,title,body,url,labels,author,updatedAt"], cwd, 20_000);
  if (!result.ok) return { error: listFailureReason(result.stderr, "issues") };
  const items = parseIssueList(result.stdout);
  return items ? { items } : { error: INCOMPLETE_GITHUB_RESPONSE };
}

export function parseIssueList(raw: string): GithubIssue[] | undefined {
  let rows: unknown;
  try { rows = JSON.parse(raw); } catch { return undefined; }
  if (!Array.isArray(rows)) return undefined;
  return rows.flatMap((row): GithubIssue[] => {
    if (!row || typeof row !== "object") return [];
    const value = row as Record<string, unknown>;
    if (typeof value.number !== "number" || typeof value.title !== "string" || typeof value.url !== "string") return [];
    return [{
      number: value.number,
      title: value.title,
      body: typeof value.body === "string" ? value.body : "",
      url: value.url,
      labels: parseLabels(value.labels).map((label) => label.name),
      ...(actorName(value.author) ? { author: actorName(value.author) } : {}),
      ...(typeof value.updatedAt === "string" ? { updatedAt: value.updatedAt } : {}),
    }];
  });
}

export function diffFailureReason(stderr: string): string {
  const text = stderr.trim();
  if (isIncompleteResponse(text)) return INCOMPLETE_GITHUB_RESPONSE;
  if (diffTooLarge(text)) {
    return "GitHub does not render a diff for a pull request this large.";
  }
  if (/timed out/i.test(text)) return "GitHub did not return the diff in time.";
  if (!text) return "GitHub returned no diff for this pull request.";
  // The last line of gh's output is the message; the rest is its own framing.
  return text.split("\n").filter(Boolean).at(-1) ?? text;
}

/** Parse the `gh pr view --json` shape without trusting optional host fields. */
export function parsePullRequestDetail(raw: string): (GitPullRequestDetail & { baseCommit?: string }) | undefined {
  try {
    const row = JSON.parse(raw) as Record<string, unknown>;
    const number = typeof row.number === "number" ? row.number : 0;
    const url = typeof row.url === "string" ? row.url : "";
    if (!number || !url) return undefined;
    const comments = Array.isArray(row.comments) ? row.comments : [];
    const reviews = Array.isArray(row.reviews) ? row.reviews : [];
    const activity: GitPullRequestActivity[] = [
      ...comments.map((value, index) => {
        const item = value as Record<string, unknown>;
        return {
          id: typeof item.id === "string" ? item.id : `comment-${index}`,
          kind: "comment" as const,
          author: actorName(item.author),
          body: typeof item.body === "string" ? item.body : "",
          createdAt: typeof item.createdAt === "string" ? item.createdAt : undefined,
        };
      }),
      ...reviews.map((value, index) => {
        const item = value as Record<string, unknown>;
        return {
          id: typeof item.id === "string" ? item.id : `review-${index}`,
          kind: "review" as const,
          author: actorName(item.author),
          body: typeof item.body === "string" ? item.body : "",
          createdAt: typeof item.submittedAt === "string" ? item.submittedAt : undefined,
          state: typeof item.state === "string" ? item.state : undefined,
        };
      }),
    ].sort((left, right) => (left.createdAt ?? "").localeCompare(right.createdAt ?? ""));
    const labels = parseLabels(row.labels);
    const reviewers = (Array.isArray(row.reviewRequests) ? row.reviewRequests : [])
      .map(actorName)
      .filter((value): value is string => Boolean(value));
    const commits = (Array.isArray(row.commits) ? row.commits : []).map((value, index) => {
      const item = value as Record<string, unknown>;
      const authors = (Array.isArray(item.authors) ? item.authors : [])
        .map(actorName)
        .filter((value): value is string => Boolean(value));
      return {
        oid: typeof item.oid === "string" ? item.oid : `commit-${index}`,
        title: typeof item.messageHeadline === "string" ? item.messageHeadline : "Commit",
        body: typeof item.messageBody === "string" && item.messageBody ? item.messageBody : undefined,
        authoredAt: typeof item.authoredDate === "string" ? item.authoredDate : undefined,
        authors,
      };
    });
    const files = (Array.isArray(row.files) ? row.files : []).flatMap((value) => {
      if (!value || typeof value !== "object" || Array.isArray(value)) return [];
      const item = value as Record<string, unknown>;
      if (typeof item.path !== "string" || !item.path) return [];
      return [{
        path: item.path,
        additions: typeof item.additions === "number" ? item.additions : 0,
        deletions: typeof item.deletions === "number" ? item.deletions : 0,
      }];
    });
    const statusCheckRollup = row.statusCheckRollup;
    const fork = parseFork(row);
    return {
      ...(typeof row.baseRefOid === "string" ? { baseCommit: row.baseRefOid } : {}),
      number,
      url,
      title: typeof row.title === "string" ? row.title : `Pull request #${number}`,
      body: typeof row.body === "string" ? row.body : "",
      isDraft: Boolean(row.isDraft),
      state: typeof row.state === "string" ? row.state : "OPEN",
      mergeState: typeof row.mergeStateStatus === "string" ? row.mergeStateStatus : undefined,
      reviewDecision: typeof row.reviewDecision === "string" && row.reviewDecision
        ? row.reviewDecision
        : undefined,
      checks: checkRollup(statusCheckRollup),
      checkRuns: parseChecks(statusCheckRollup),
      author: actorName(row.author),
      headRefName: typeof row.headRefName === "string" ? row.headRefName : undefined,
      ...(typeof row.headRefOid === "string" ? { headCommit: row.headRefOid } : {}),
      ...(fork ? { fork: { repository: fork.repository, editable: fork.editable } } : {}),
      baseRefName: typeof row.baseRefName === "string" ? row.baseRefName : undefined,
      mergedAt: typeof row.mergedAt === "string" ? row.mergedAt : undefined,
      closedAt: typeof row.closedAt === "string" ? row.closedAt : undefined,
      createdAt: typeof row.createdAt === "string" ? row.createdAt : undefined,
      updatedAt: typeof row.updatedAt === "string" ? row.updatedAt : undefined,
      additions: typeof row.additions === "number" ? row.additions : 0,
      deletions: typeof row.deletions === "number" ? row.deletions : 0,
      changedFiles: typeof row.changedFiles === "number" ? row.changedFiles : files.length,
      labels,
      reviewers,
      activity,
      commits,
      files,
      diff: "",
    };
  } catch {
    return undefined;
  }
}

export function parseInlineComments(raw: string): GitPullRequestActivity[] {
  let rows: unknown;
  try { rows = JSON.parse(raw); } catch { return []; }
  if (!Array.isArray(rows)) return [];
  return rows.flatMap((value): GitPullRequestActivity[] => {
    if (!value || typeof value !== "object") return [];
    const item = value as Record<string, unknown>;
    if (typeof item.id !== "number" || typeof item.body !== "string") return [];
    // No line means the code it was about has changed since.
    return [{
      id: `inline-${item.id}`,
      kind: "comment",
      author: actorName(item.user),
      body: item.body,
      createdAt: typeof item.created_at === "string" ? item.created_at : undefined,
      ...(typeof item.path === "string" ? { path: item.path } : {}),
      ...(typeof item.line === "number" ? { line: item.line } : {}),
    }];
  });
}

const byTime = (activity: GitPullRequestActivity[]) => activity.sort((left, right) => (left.createdAt ?? "").localeCompare(right.createdAt ?? ""));

export async function readPullRequestDetail(
  cwd: string,
  number: number,
): Promise<GitPullRequestDetail | undefined> {
  if (!Number.isInteger(number) || number < 1) return undefined;
  const fields = [
    "number", "url", "title", "body", "isDraft", "state", "mergeStateStatus",
    "reviewDecision", "statusCheckRollup", "author", "headRefName", "baseRefName", "createdAt", "updatedAt",
    "additions", "deletions", "changedFiles", "labels", "reviewRequests", "comments", "reviews",
    "commits", "files", "mergedAt", "closedAt", "headRefOid", "baseRefOid", ...FORK_FIELDS.filter((name) => name !== "headRefName"),
  ].join(",");
  /*
   * Both at once. They are independent requests to GitHub, and running them
   * one after the other made opening a pull request cost the sum of the two —
   * about 2.2s here — where it need only cost the slower.
   */
  const [detail, patch, inline] = await Promise.all([
    readGhJson(["pr", "view", String(number), "--json", fields], cwd, parsePullRequestDetail, runAsync, 20_000),
    runAsync("gh", ["pr", "diff", String(number), "--color=never"], cwd, 20_000),
    runAsync("gh", ["api", `repos/{owner}/{repo}/pulls/${number}/comments?per_page=100&sort=created&direction=desc`, "--method", "GET"], cwd, 20_000),
  ]);
  if (!detail.value) throw new Error(listFailureReason(detail.error));
  const { baseCommit, ...value } = detail.value;
  const local = !patch.ok && diffTooLarge(patch.stderr) && baseCommit
    ? await readPullRequestPatch(cwd, { number, url: value.url, base: baseCommit, head: value.headCommit }, runAsync).catch(() => undefined) : undefined;
  const parsed: GitPullRequestDetail = {
    ...value,
    // `gh pr view` leaves out comments made on lines of the diff.
    activity: byTime([...value.activity, ...(inline.ok ? parseInlineComments(inline.stdout) : [])]),
    diff: local?.patch ?? (patch.ok ? patch.stdout : ""),
    ...(local?.omitted.length ? { diffOmitted: local.omitted } : {}),
    ...(!patch.ok && !local?.patch ? { diffUnavailable: diffFailureReason(patch.stderr) } : {}),
  };
  /*
   * Everyone the view will name: the author, whoever was asked to review, and
   * whoever wrote a comment or review. Fetched together, and failures are
   * simply missing keys.
   */
  const logins = [
    parsed.author,
    ...parsed.reviewers,
    ...parsed.activity.map((item) => item.author),
    ...parsed.commits.flatMap((commit) => commit.authors),
  ].filter((value): value is string => Boolean(value));
  const [avatars, stackDetail, viewer, threads, awaited] = await Promise.all([
    avatarsFor(logins),
    readPullRequestStack(cwd, parsed.url, parsed.number, runAsync),
    readPullRequestViewer(cwd, parsed.url, parsed.number, runAsync),
    readReviewThreads(cwd, parsed.url, parsed.number, runAsync),
    awaitedChecks(cwd, parsed, parsed.checkRuns.map((check) => check.name), runAsync),
  ]);
  const position = stackDetail?.layers.findIndex((layer) => layer.number === parsed.number) ?? -1;
  const stack = stackDetail && position >= 0 && stackDetail.layers.length >= 2
    ? {
        number: stackDetail.number,
        size: stackDetail.layers.length,
        position: position + 1,
        base: stackDetail.base,
      }
    : undefined;
  return {
    ...parsed,
    ...(awaited.missing.length || awaited.unsure ? {
      checks: "pending" as const,
      checkRuns: [...parsed.checkRuns, ...awaited.missing].sort((left, right) => left.name.localeCompare(right.name)),
    } : {}),
    // The plain comments stand in when the conversations could not be read; they are the same ones without their state.
    ...(threads ? { activity: byTime([...detail.value.activity, ...threads]) } : {}),
    avatars,
    ...(viewer ? { viewer } : {}),
    ...(stack ? { stack, stackDetail } : {}),
  };
}

export function commitDiffArgs(oid: string): string[] {
  if (!/^[a-f0-9]{40}$/i.test(oid)) throw new Error("A full commit ID is required.");
  return ["api", `repos/{owner}/{repo}/commits/${oid}`, "--method", "GET", "-H", "Accept: application/vnd.github.diff"];
}

/** Resolve the repository from this checkout, never from renderer-supplied URLs. */
export async function readCommitDiff(cwd: string, oid: string): Promise<string> {
  const result = await runAsync("gh", commitDiffArgs(oid), cwd, 20_000);
  if (!result.ok) throw new Error(listFailureReason(result.stderr));
  if (result.stdout.trim() && !result.stdout.startsWith("diff --git ")) {
    throw new Error("GitHub returned an unreadable commit diff. Try refreshing again.");
  }
  return result.stdout;
}

/** Whether the signed-in person opened this pull request. Undefined when GitHub did not say. */
export async function openedPullRequest(cwd: string, pullRequest: Pick<GitPullRequest, "url" | "number">): Promise<boolean | undefined> {
  return (await readPullRequestViewer(cwd, pullRequest.url, pullRequest.number, runAsync).catch(() => undefined))?.author;
}

export async function viewPullRequest(cwd: string, branch?: string): Promise<GitPullRequest | undefined> {
  const result = await readGhJson(
    [
      "pr",
      "view",
      ...(branch ? [branch] : []),
      "--json",
      "number,url,title,isDraft,state,mergeStateStatus,reviewDecision,statusCheckRollup,headRefOid,baseRefName",
    ],
    cwd,
    parseCurrentPullRequest,
    runAsync,
    12_000,
  );
  if (result.value) {
    const { pullRequest, baseRefName, reported } = result.value;
    const awaited = await awaitedChecks(cwd, { ...pullRequest, baseRefName }, reported, runAsync);
    return awaited.missing.length || awaited.unsure ? { ...pullRequest, checks: "pending" } : pullRequest;
  }
  if (/no pull requests? found/i.test(result.error)) return undefined;
  throw new Error(listFailureReason(result.error));
}

/** The first of these heads that has a pull request. A failed read is a failure, never "there is none". */
async function findPullRequest(cwd: string, heads: () => Promise<string[]>): Promise<GitPullRequest | undefined> {
  for (const head of await heads()) {
    const found = await viewPullRequest(cwd, head);
    if (found) return found;
  }
  return undefined;
}

function parseCurrentPullRequest(raw: string): { pullRequest: GitPullRequest; baseRefName?: string; reported: string[] } | undefined {
  try {
    const parsed = JSON.parse(raw) as PullRequestRow & {
      mergeStateStatus?: string;
      reviewDecision?: string;
      statusCheckRollup?: unknown;
      headRefOid?: unknown;
      baseRefName?: string;
    };
    if (!parsed.number || !parsed.url) return undefined;
    const checks = checkRollup(parsed.statusCheckRollup);
    const failed =
      Array.isArray(parsed.statusCheckRollup)
        ? parsed.statusCheckRollup
          .map((item) => {
            const row = (item ?? {}) as { name?: string; context?: string; state?: string; conclusion?: string; };
            return checkState(row) === "failure" ? row.name ?? row.context ?? row.state ?? row.conclusion : undefined;
          })
          .filter((name): name is string => Boolean(name))
          .join(", ")
        : undefined;
    const pullRequest: GitPullRequest = {
      number: parsed.number,
      url: parsed.url,
      title: parsed.title ?? `Pull request #${parsed.number}`,
      isDraft: Boolean(parsed.isDraft),
      state: parsed.state ?? "OPEN",
      mergeState: parsed.mergeStateStatus,
      reviewDecision: parsed.reviewDecision || undefined,
      checks,
      checksSummary: failed || undefined,
      ...(typeof parsed.headRefOid === "string" ? { headCommit: parsed.headRefOid } : {}),
    };
    return { pullRequest, baseRefName: parsed.baseRefName, reported: parseChecks(parsed.statusCheckRollup).map((check) => check.name) };
  } catch {
    return undefined;
  }
}

/*
 * The pull request for a checkout, as last known.
 *
 * `gh pr view` asks GitHub over the network and takes about a second on a busy
 * repository, and enrichGitStatus is called on every git refresh. The answer is
 * served from the last reading and refreshed behind it.
 */
const PR_CACHE_TTL_MS = 30_000;

const pullRequestInFlight = new Set<string>();
let onPullRequestSettled: (() => void) | undefined;

/** Called when a background lookup changes the answer, so the UI can catch up. */
export function setPullRequestListener(listener: (() => void) | undefined): void {
  onPullRequestSettled = listener;
}

function cachedPullRequest(cwd: string, key: string, heads: () => Promise<string[]>): GitPullRequest | undefined {
  const cached = pullRequestCache.get(key);
  if (!readBackoff.ready(key)) return cached?.value;
  if (cached && Date.now() - cached.at < PR_CACHE_TTL_MS) return cached.value;
  const attempted = pullRequestAttempts.get(key);
  if (attempted !== undefined && Date.now() - attempted < PR_CACHE_TTL_MS) return cached?.value;
  if (!pullRequestInFlight.has(key)) {
    pullRequestInFlight.add(key);
    pullRequestAttempts.set(key, Date.now());
    void findPullRequest(cwd, heads)
      .then((next) => {
        if (pullRequestIdentities.get(cwd) !== key) return;
        readBackoff.clear(key);
        const previous = pullRequestCache.get(key)?.value;
        pullRequestCache.set(key, { value: next, at: Date.now() });
        if (JSON.stringify(previous) !== JSON.stringify(next)) {
          onPullRequestSettled?.();
        }
      })
      // Failure neither erases a prior reading nor marks an unknown PR as absent.
      .catch((error: unknown) => {
        if (pullRequestIdentities.get(cwd) === key) readBackoff.failed(key, error instanceof Error ? error.message : "Read failed");
      })
      .finally(() => pullRequestInFlight.delete(key));
  }
  return cached?.value;
}

/**
 * The pull request as last known, refreshing behind the answer.
 *
 * For a caller that polls. `known` is false until a reading has actually
 * landed, so a caller cannot read "not fetched yet" as "there is no pull
 * request".
 */
export async function pollPullRequest(cwd: string): Promise<{ value?: GitPullRequest; known: boolean; }> {
  const epoch = pullRequestEpoch;
  const read = (pullRequestReads.get(cwd) ?? 0) + 1;
  pullRequestReads.set(cwd, read);
  const [branch, refs, remotes, upstream] = await Promise.all([
    runAsync("git", ["symbolic-ref", "--short", "HEAD"], cwd, 3000),
    runAsync("git", ["rev-parse", "HEAD", "@{upstream}"], cwd, 3000),
    runAsync("git", ["remote", "-v"], cwd, 3000),
    runAsync("git", ["rev-parse", "--symbolic-full-name", "@{upstream}"], cwd, 3000),
  ]);
  if (!branch.ok || epoch !== pullRequestEpoch || pullRequestReads.get(cwd) !== read) return { known: false };
  const name = branch.stdout.trim();
  const key = JSON.stringify([path.resolve(cwd), name, refs.stdout, remotes.stdout, upstream.stdout, epoch]);
  const previous = pullRequestIdentities.get(cwd);
  if (previous !== key) {
    if (previous) { pullRequestCache.delete(previous); pullRequestAttempts.delete(previous); readBackoff.clear(previous); }
    pullRequestIdentities.set(cwd, key);
  }
  const value = cachedPullRequest(cwd, key, () => pullRequestHeads(cwd, name, remotes.stdout, upstream.ok, runAsync));
  return { value, known: pullRequestCache.has(key) };
}

export async function enrichGitStatus(status: GitStatus, cwd?: string): Promise<GitStatus> {
  return inRepository(cwd, async () => {

    if (!status.isRepo || !cwd) return { ...status, ghAvailable: false };
    const available = await ghAvailable();
    const foreign = available ? await foreignPullRequestHost(cwd, status.pushRemote, runAsync) : undefined;
    const pullRequest = available && !foreign ? await pollPullRequest(cwd) : { known: false };
    return {
      ...status,
      ghAvailable: available,
      ...(foreign ? { pullRequestHost: foreign } : {}),
      pullRequest: pullRequest.value,
      pullRequestKnown: pullRequest.known,
    };

  }, JSON.stringify(["enrichGitStatus", status, cwd]));
}

export async function createPullRequest(
  cwd: string,
  input: { title: string; body: string; draft: boolean; base?: string; },
): Promise<{ ok: boolean; detail: string; }> {
  return inRepository(cwd, async () => {

    const result = await runAsync("gh", createPullRequestArgs(input), cwd, 30_000, input.body);
    if (result.ok) return { ok: true, detail: "Opened pull request." };
    return { ok: false, detail: remoteCommandFailure(result.stderr || result.stdout, "Could not create pull request.") };

  });
}

export async function mergePullRequest(
  cwd: string,
  method: PrMergeMethod,
  auto: boolean,
  target: string,
  headCommit?: string,
): Promise<{ ok: boolean; detail: string; }> {
  return inRepository(cwd, async () => {

    const args = mergePullRequestArgs(method, auto, target, headCommit);
    const current = await viewPullRequest(cwd);
    if (!current || current.url !== target || current.state !== "OPEN") {
      return { ok: false, detail: "The current branch no longer matches the selected open pull request. Refresh and review it before merging." };
    }
    const result = await runAsync("gh", args, cwd, 30_000);
    if (result.ok) clearGhCache();
    if (result.ok) return { ok: true, detail: "Merge started." };
    return { ok: false, detail: remoteCommandFailure(result.stderr || result.stdout, "Could not merge pull request. Review its current checks and merge requirements.") };

  });
}

/** Post a review to GitHub as the signed-in person. */
export async function submitPullRequestReview(cwd: string, review: PullRequestReviewInput): Promise<PullRequestReviewReceipt> {
  return inRepository(cwd, async () => {
    // Even a failed post may have landed, so nothing read before it is trusted after.
    try { return await submitGithubReview(cwd, review, runAsync); }
    finally { clearGhCache(); }
  });
}

/** Merge, close, mark ready or re-run checks, for any pull request in this repository. */
export async function changePullRequest(cwd: string, action: PullRequestAction, merge: { method: PrMergeMethod; auto: boolean }): Promise<string> {
  return inRepository(cwd, async () => {
    try { return await runPullRequestAction(cwd, action, merge, runAsync); }
    finally { clearGhCache(); }
  });
}

export async function mergePullRequestStack(
  cwd: string,
  method: PrMergeMethod,
  action: GitPullRequestStackAction,
): Promise<{ ok: boolean; detail: string; }> {
  return inRepository(cwd, async () => {
    try { return await mergeGithubPullRequestStack(cwd, method, action, runAsync); }
    finally { clearGhCache(); }
  });
}

export async function rebasePullRequestStack(
  cwd: string,
  action: GitPullRequestStackAction,
): Promise<{ ok: boolean; detail: string; }> {
  return inRepository(cwd, async () => {
    // A later layer can fail after earlier branches changed.
    try { return await rebaseGithubPullRequestStack(cwd, action, runAsync); }
    finally { clearGhCache(); }
  });
}

/** Fetches a pull request to work on, from the remote it was opened on. */
export function fetchPullRequest(cwd: string, number: number, headRefName: Parameters<typeof fetchPullRequestFrom>[2], url: string): ReturnType<typeof fetchPullRequestFrom> {
  return fetchPullRequestFrom(cwd, number, headRefName, { url, run: runAsync });
}
