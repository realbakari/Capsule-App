import type { GitPullRequest, GitPullRequestDetail, PrMergeMethod } from "@capsule/shared";

const METHOD: Record<PrMergeMethod, { verb: string; label: string }> = {
  squash: { verb: "squashed into one commit", label: "Squash and merge" },
  merge: { verb: "joined with a merge commit", label: "Merge" },
  rebase: { verb: "rebased onto the base branch", label: "Rebase and merge" },
};

/** What a merge will do, from GitHub's latest answer; without one, what is known and that the rest is not. */
export function mergeQuestion(pullRequest: GitPullRequest, detail: GitPullRequestDetail | undefined, method: PrMergeMethod, auto: boolean) {
  const base = detail?.baseRefName;
  const latest = detail ?? pullRequest;
  const waiting = latest.checks === "pending" && (!detail || detail.checkRuns.some((check) => check.state === "pending" || check.state === "cancelled"));
  const warnings = [
    detail?.headCommit && pullRequest.headCommit && detail.headCommit !== pullRequest.headCommit ? "New commits have arrived since Capsule last read it." : undefined,
    detail ? undefined : "Its base branch and checks could not be read from GitHub.",
    latest.isDraft ? "It is still a draft." : undefined,
    latest.mergeState === "DIRTY" ? "It conflicts with its base branch." : undefined,
    latest.checks === "failure" ? "Checks are failing."
      : waiting ? "Checks have not all finished."
      : latest.mergeState === "BLOCKED" ? "GitHub is still holding the merge back, for a required check or a review for example." : undefined,
  ].filter(Boolean);
  return {
    title: base ? `Merge #${pullRequest.number} into ${base}?` : `Merge #${pullRequest.number}?`,
    detail: [
      `“${latest.title}” will be ${METHOD[method].verb}${auto ? ", once its requirements are met" : ""}.`,
      ...warnings,
      "Capsule cannot undo a merge.",
    ].join(" "),
    confirmLabel: METHOD[method].label,
  };
}
