import { git, inRepository } from "./git-process.js";
import type { ReadCommand } from "./github-read.js";
import { fetchPullRequest } from "./pull-request-checkout.js";
import { readReviewPatch, type ReviewPatch } from "./review-diff.js";
import { BASE_FETCH_TIMEOUT_MS } from "./worktrees.js";

/** GitHub draws no diff past a number of files or lines, however often it is asked. */
export const diffTooLarge = (stderr: string) => /maximum number of (files|lines)|too_large/iu.test(stderr);

const OBJECT = /^[0-9a-f]{40,64}$/iu;

/**
 * A pull request's changes, worked out here: its commits against where they
 * left the base, which is what GitHub shows. For one GitHub calls too large.
 * Undefined when they could not be fetched. `head` is the commit it must be at.
 */
export async function readPullRequestPatch(cwd: string, pull: { number: number; url: string; base: string; head?: string }, run: ReadCommand): Promise<ReviewPatch | undefined> {
  if (!OBJECT.test(pull.base)) return undefined;
  return inRepository(cwd, async () => {
    const fetched = await fetchPullRequest(cwd, pull.number, undefined, { url: pull.url, run });
    if (!fetched.ok || (pull.head && fetched.commit.toLowerCase() !== pull.head.toLowerCase())) return undefined;
    const has = async () => (await git(cwd, ["cat-file", "-e", `${pull.base}^{commit}`])).ok;
    // The base by its commit: its branch may have moved past the merge, or be gone.
    if (!(await has())) await git(cwd, ["fetch", "--no-tags", "--no-write-fetch-head", fetched.remote, pull.base], process.env, BASE_FETCH_TIMEOUT_MS * 2);
    if (!(await has())) return undefined;
    const start = (await git(cwd, ["merge-base", pull.base, fetched.commit])).stdout.trim();
    return start ? readReviewPatch(cwd, [start, fetched.commit], undefined, { untracked: false }) : undefined;
  });
}
