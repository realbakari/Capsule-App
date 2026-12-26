import type { PrMergeMethod, PullRequestAction } from "@capsule/shared";
import type { GithubRepoRef } from "./github-stacks.js";
import { ownRepository, readStanding, type ReviewCommand } from "./github-reviews.js";
import { mergePullRequestArgs } from "./github.js";
import { remoteCommandFailure } from "./remote-errors.js";

const TIMEOUT_MS = 30_000;
const UNSURE = "GitHub did not confirm it. It may have happened. Refresh before trying again.";
const AGAIN = new Set(["failure", "timed_out", "cancelled"]);

/**
 * Merges, closes, marks ready or re-runs the failed checks of any pull
 * request in this folder's repository. Its state is read again first: a branch that
 * moved since the person looked is refused before anything is sent, and each
 * thing is sent once.
 */
export async function runPullRequestAction(cwd: string, action: PullRequestAction, merge: { method: PrMergeMethod; auto: boolean }, run: ReviewCommand): Promise<string> {
  if (!/^[a-f0-9]{40}$/iu.test(action.headCommit)) throw new Error("Refresh the pull request first.");
  const repo = await ownRepository(cwd, action, run);
  const standing = await readStanding(cwd, repo, action.number, run);
  if (!standing) throw new Error("GitHub could not be asked about this pull request. Nothing was changed. Check your connection and “gh auth status”, then try again.");
  if (standing.state !== "OPEN") throw new Error(`This pull request is already ${standing.state.toLowerCase()}. Nothing was changed.`);
  if (standing.head.toLowerCase() !== action.headCommit.toLowerCase()) throw new Error("New commits arrived since you read this. Nothing was changed. Refresh, look at what is new, then try again.");
  const target = `https://${repo.host}/${repo.owner}/${repo.repo}/pull/${action.number}`;
  const send = async (args: string[], refused: string) => {
    const result = await run("gh", args, cwd, TIMEOUT_MS);
    if (!result.ok) throw new Error(/timed out|HTTP 5\d\d|EOF/iu.test(result.stderr) ? UNSURE : remoteCommandFailure(result.stderr || result.stdout, refused));
  };
  switch (action.kind) {
    case "merge":
      await send(mergePullRequestArgs(merge.method, merge.auto, target, action.headCommit), "GitHub refused the merge. Check its reviews, checks and conflicts.");
      return merge.auto ? `#${action.number} will merge once its requirements are met.` : `Merged #${action.number}.`;
    case "ready":
      await send(["pr", "ready", target], "GitHub did not mark it ready. You may not have permission to change it.");
      return `#${action.number} is ready for review.`;
    case "close":
      await send(["pr", "close", target], "GitHub did not close it. You may not have permission to change it.");
      return `Closed #${action.number}. Its branch is still there.`;
    case "rerun": {
      const runs = await failedRuns(cwd, repo, action.headCommit, run);
      if (!runs.length) throw new Error("No failed GitHub Actions run was found on this commit. Checks from other services are run again on their own pages.");
      let started = 0;
      for (const id of runs) {
        await send(["run", "rerun", String(id), "--failed", "--repo", `${repo.host}/${repo.owner}/${repo.repo}`],
          `GitHub did not run them again${started ? `, except ${started}` : ""}. The run may be too old, or you may not have permission.`);
        started += 1;
      }
      return `Running ${started === 1 ? "the failed checks" : `the failed checks of ${started} workflows`} again.`;
    }
  }
}

/** Asked by commit, so a run from an earlier push is never started again. */
async function failedRuns(cwd: string, repo: GithubRepoRef, commit: string, run: ReviewCommand): Promise<number[]> {
  const result = await run("gh", ["api", "--hostname", repo.host, `repos/${repo.owner}/${repo.repo}/actions/runs?head_sha=${commit}&per_page=100`], cwd, TIMEOUT_MS);
  if (!result.ok) throw new Error(remoteCommandFailure(result.stderr, "GitHub could not list the checks. Nothing was changed. Try again."));
  let rows: unknown;
  try { rows = (JSON.parse(result.stdout) as { workflow_runs?: unknown }).workflow_runs; } catch { /* Read as none below. */ }
  return (Array.isArray(rows) ? rows : []).flatMap((row: { id?: unknown; head_sha?: unknown; conclusion?: unknown } | null) =>
    typeof row?.id === "number" && row.head_sha === commit && AGAIN.has(String(row.conclusion)) ? [row.id] : []);
}
