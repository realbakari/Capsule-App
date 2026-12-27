import { parseGitRefName, type GitRefName } from "@capsule/shared";
import type { ReadCommand } from "./github-read.js";
import { githubRemotes, githubRepoFromPullRequestUrl, sameGithubRepo } from "./github-stacks.js";
import { FOLDER_WRITE_TIMEOUT, git, inRepository } from "./git-process.js";
import { trackForkBranch } from "./git-sync.js";
import { remoteCommandFailure } from "./remote-errors.js";
import { BASE_FETCH_TIMEOUT_MS, fetchBranchArgs } from "./worktrees.js";

/** Hidden ref a pull request's head is fetched into: outside branch and tag lists, like checkpoints. */
export function pullRequestRef(number: number): GitRefName {
  return `refs/capsule/pull/${number}` as GitRefName;
}

/** The host's own `refs/pull/<n>/head`, which exists for forks and same-repository branches alike. */
export function fetchPullRequestArgs(remote: string, number: number): string[] {
  if (!Number.isInteger(number) || number < 1) throw new Error("A pull request number is a positive whole number.");
  return ["fetch", "--no-tags", remote, `+refs/pull/${number}/head:${pullRequestRef(number)}`];
}

export type FetchedPullRequest =
  | {
    ok: true;
    remote: string;
    /** The hidden ref holding the head commit. */
    ref: GitRefName;
    commit: string;
    /** Set when the head branch lives in this repository at the same commit, so a push can update the pull request. */
    upstream?: string;
    /** Set when the pull request comes from a fork. */
    fork?: PullRequestFork;
  }
  | { ok: false; detail: string };

export interface PullRequestFork {
  /** `owner/repo`. */
  repository: string;
  branch: string;
  /** The fork's address, in the form this project already uses. Absent when a push there would be refused. */
  url?: string;
}

export function pullRequestFetchFailure(number: number, stderr: string, remote = "origin"): string {
  if (/couldn't find remote ref|no such ref|not our ref/i.test(stderr)) {
    return `${remote} has no pull request #${number}. It may have been deleted, or ${remote} is not the repository it was opened on.`;
  }
  return remoteCommandFailure(stderr, `Could not fetch pull request #${number} from ${remote}.`);
}

/**
 * Fetches a pull request's head. With its address, from the remote that is
 * the repository it was opened on: for someone who cloned their own fork that
 * is not `origin`.
 */
export async function fetchPullRequest(repository: string, number: number, headRefName?: GitRefName, github?: { url: string; run: ReadCommand }): Promise<FetchedPullRequest> {
  return inRepository(repository, async () => {

    const names = (await git(repository, ["remote"])).stdout.split(/\r?\n/).map((item) => item.trim()).filter(Boolean);
    const opened = githubRepoFromPullRequestUrl(github?.url);
    const known = opened && github ? await githubRemotes(repository, github.run) : [];
    const matching = known.filter((item) => opened && sameGithubRepo(item.repo, opened)).map((item) => item.name);
    const remote = matching.includes("origin") ? "origin" : matching[0] ?? (names.includes("origin") ? "origin" : names.length === 1 ? names[0] : undefined);
    if (!remote) {
      return { ok: false, detail: "This project has no remote to fetch the pull request from." };
    }
    const fetched = await git(repository, fetchPullRequestArgs(remote, number), process.env, BASE_FETCH_TIMEOUT_MS * 2);
    if (!fetched.ok) return { ok: false, detail: pullRequestFetchFailure(number, fetched.stderr, remote) };
    const ref = pullRequestRef(number);
    const commit = (await git(repository, ["rev-parse", "--verify", "--quiet", `${ref}^{commit}`])).stdout.trim();
    if (!commit) return { ok: false, detail: `Pull request #${number} was fetched but its head commit could not be read.` };
    let upstream: string | undefined;
    if (headRefName) {
      // A fork's branch is not on this remote, or is a different branch that
      // happens to share the name; either way it is not this PR's to push to.
      const branch = await git(repository, fetchBranchArgs(remote, headRefName), process.env, BASE_FETCH_TIMEOUT_MS);
      const tip = branch.ok ? (await git(repository, ["rev-parse", "--verify", "--quiet", `refs/remotes/${remote}/${headRefName}^{commit}`])).stdout.trim() : "";
      if (tip === commit) upstream = `${remote}/${headRefName}`;
    }
    // Asked only of a remote known to be the pull request's own repository.
    const fork = !upstream && opened && github && matching.length ? await readFork(repository, remote, `${opened.owner}/${opened.repo}`, github, known) : undefined;
    return { ok: true, remote, ref, commit, ...(upstream ? { upstream } : {}), ...(fork ? { fork } : {}) };

  });
}

async function readFork(repository: string, remote: string, opened: string, github: { url: string; run: ReadCommand }, known: Awaited<ReturnType<typeof githubRemotes>>): Promise<PullRequestFork | undefined> {
  const read = await github.run("gh", ["pr", "view", github.url, "--json", FORK_FIELDS.join(",")], repository, 12_000);
  let row: Record<string, unknown>;
  try { row = JSON.parse(read.stdout) as Record<string, unknown>; } catch { return undefined; }
  const fork = parseFork(row);
  if (!read.ok || !fork) return undefined;
  const [owner, repo] = fork.repository.split("/");
  // A fork that is a remote here is the person's own, whatever its pull request allows others.
  const own = known.find((item) => item.repo.owner.toLowerCase() === owner!.toLowerCase() && item.repo.repo.toLowerCase() === repo!.toLowerCase());
  if (!own && !fork.editable) return { repository: fork.repository, branch: fork.branch };
  const address = (await git(repository, ["remote", "get-url", "--push", own?.name ?? remote])).stdout.trim();
  const url = own ? address : address.replace(new RegExp(`${opened.replace(/[.]/g, "\\.")}(\\.git)?/?$`, "i"), `${fork.repository}$1`);
  return { repository: fork.repository, branch: fork.branch, ...(own || url !== address ? { url } : {}) };
}

export const FORK_FIELDS = ["isCrossRepository", "maintainerCanModify", "headRefName", "headRepository", "headRepositoryOwner"];

/** Which fork a pull request comes from, from GitHub's own fields; undefined for one from the same repository. */
export function parseFork(row: Record<string, unknown>): { repository: string; branch: string; editable: boolean } | undefined {
  const owner = (row.headRepositoryOwner as { login?: unknown } | null | undefined)?.login;
  const name = (row.headRepository as { name?: unknown } | null | undefined)?.name;
  // A fork that was deleted has neither.
  if (row.isCrossRepository !== true || typeof owner !== "string" || typeof name !== "string" || !parseGitRefName(row.headRefName)) return undefined;
  if (![owner, name].every((part) => /^[A-Za-z0-9_.-]{1,100}$/.test(part) && !/^\.+$/.test(part))) return undefined;
  return { repository: `${owner}/${name}`, branch: row.headRefName as string, editable: row.maintainerCanModify === true };
}

/** What a push from the new branch will do, for a pull request from a fork. */
export function forkPushNote(fork: PullRequestFork | undefined): string {
  if (!fork) return "";
  return fork.url ? ` Pushing updates ${fork.repository}:${fork.branch}.` : ` Pushing will not update the pull request: it comes from ${fork.repository}, which does not take changes from others.`;
}

/**
 * Whether a branch already here can hold the pull request as it is: nobody
 * has it checked out, and it is only behind, so moving it on loses nothing.
 */
export async function canReuseBranch(repository: string, branch: string, commit: string): Promise<boolean> {
  const found = await git(repository, ["for-each-ref", "--format=%(refname)%00%(worktreepath)", `refs/heads/${branch}`]);
  const [name, worktree] = found.stdout.trim().split("\0");
  return found.ok && name === `refs/heads/${branch}` && !worktree && (await git(repository, ["merge-base", "--is-ancestor", name, commit])).ok;
}

/** Point a checked-out pull request's branch at where its pushes belong, and say so. `head` is the pull request's own branch. */
export async function trackPullRequest(repository: string, branch: string, fetched: Extract<FetchedPullRequest, { ok: true }>, head: string | undefined): Promise<string> {
  const { fork, upstream, remote, commit } = fetched;
  if (fork?.url) await trackForkBranch(repository, branch, { url: fork.url, branch: fork.branch, commit });
  if (fork || !upstream || !head || branch === head) return forkPushNote(fork);
  // A second name for the pull request's own branch: without this a push would only make a new branch.
  const url = (await git(repository, ["remote", "get-url", "--push", remote])).stdout.trim();
  if (!url) return "";
  await trackForkBranch(repository, branch, { url, branch: head, commit });
  return ` Your own ${head} was left as it is. Pushing updates the pull request.`;
}

/** First free name among `base`, `base-2`, `base-3`… */
export async function availableBranchName(repository: string, base: string): Promise<string> {
  for (let attempt = 1; attempt < 50; attempt += 1) {
    const name = attempt === 1 ? base : `${base}-${attempt}`;
    if (!(await git(repository, ["show-ref", "--verify", "--quiet", `refs/heads/${name}`])).ok) return name;
  }
  return `${base}-${Date.now().toString(36)}`;
}

/**
 * Check the pull request out in the project folder itself. Refused on a
 * dirty tree: switching would carry those edits onto someone else's branch.
 */
export async function checkoutPullRequestLocally(
  repository: string,
  fetched: Extract<FetchedPullRequest, { ok: true }>,
  branch: string,
): Promise<{ ok: boolean; detail: string; branch?: string }> {
  return inRepository(repository, async () => {

    const status = await git(repository, ["status", "--porcelain", "--untracked-files=all"]);
    if (!status.ok) return { ok: false, detail: status.stderr || "Could not read the project folder's Git status." };
    if (status.stdout.trim()) {
      return { ok: false, detail: "The project folder has uncommitted changes. Commit or stash them, or check the pull request out in a worktree instead." };
    }
    let name = branch;
    if ((await git(repository, ["show-ref", "--verify", "--quiet", `refs/heads/${branch}`])).ok) {
      // An earlier checkout of the same pull request. Reuse it, unless a
      // worktree holds it, in which case this checkout gets its own name.
      const switched = await git(repository, ["switch", "--no-guess", branch], process.env, FOLDER_WRITE_TIMEOUT);
      if (switched.ok) {
        const at = (await git(repository, ["rev-parse", "HEAD"])).stdout.trim();
        if (at === fetched.commit) return { ok: true, branch, detail: `Switched to ${branch}.` };
        // The folder is clean, so moving a branch that is only behind loses nothing.
        const moved = await git(repository, ["merge", "--ff-only", fetched.commit], process.env, FOLDER_WRITE_TIMEOUT);
        return { ok: true, branch, detail: moved.ok && (await git(repository, ["rev-parse", "HEAD"])).stdout.trim() === fetched.commit
          ? `Switched to ${branch} and brought it up to date.` : `Switched to the existing ${branch}. It has commits of its own, so it is not at the pull request's latest commit.` };
      }
      name = await availableBranchName(repository, branch);
    }
    const created = await git(repository, ["switch", "--no-track", "-c", name, fetched.commit], process.env, FOLDER_WRITE_TIMEOUT);
    if (!created.ok) return { ok: false, detail: created.stderr || `Could not create ${name}.` };
    if (fetched.upstream && name === branch) await git(repository, ["branch", `--set-upstream-to=${fetched.upstream}`, name]);
    return { ok: true, branch: name, detail: `Checked out ${name}.` };

  });
}
