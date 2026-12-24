import { useEffect, useRef, useState } from "react";
import { DEFAULT_CAPSULE_SETTINGS, type GitPullRequest, type GitPullRequestDetail, type PrMergeMethod } from "@capsule/shared";
import { useWorkspace } from "../../lib/workspace";
import { plural, pushBlocked, syncState } from "../../lib/git-plan";
import { ArrowDownIcon, CloudUploadIcon, GitMergeIcon, GitPullRequestIcon } from "./icons";
import { useGitActions, type GitRunner } from "./use-git-actions";

const METHOD: Record<PrMergeMethod, { verb: string; label: string }> = {
  squash: { verb: "squashed into one commit", label: "Squash and merge" },
  merge: { verb: "joined with a merge commit", label: "Merge" },
  rebase: { verb: "rebased onto the base branch", label: "Rebase and merge" },
};

/** What a merge will do, from GitHub's latest answer; without one, what is known and that the rest is not. */
function mergeQuestion(pullRequest: GitPullRequest, detail: GitPullRequestDetail | undefined, method: PrMergeMethod, auto: boolean) {
  const base = detail?.baseRefName;
  const latest = detail ?? pullRequest;
  const warnings = [
    detail?.headCommit && pullRequest.headCommit && detail.headCommit !== pullRequest.headCommit ? "New commits have arrived since Capsule last read it." : undefined,
    detail ? undefined : "Its base branch and checks could not be read from GitHub.",
    latest.isDraft ? "It is still a draft." : undefined,
    latest.mergeState === "DIRTY" ? "It conflicts with its base branch." : undefined,
    latest.checks === "failure" ? "Checks are failing." : latest.checks === "pending" ? "Checks are still running." : undefined,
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

/** Review's push, pull and pull-request row; the same rules as the header's commit menu. */
export function ReviewGitActions() {
  const { api, git, project, projectSettings, session, settings, setConfirm, gitPull, gitMergePullRequest } = useWorkspace();
  const actions = useGitActions();
  const sync = git?.isRepo ? syncState(git) : undefined;
  const blocked = sync ? pushBlocked(sync) : undefined;
  const desktop = api.isDesktop !== false;
  const [merging, setMerging] = useState<"asking" | "merging">();
  const [working, setWorking] = useState<"pull" | "push" | "pull-request">();
  const running = (kind: NonNullable<typeof working>): GitRunner => async (work) => {
    setWorking(kind);
    try { return await work(); } finally { setWorking(undefined); }
  };
  // The question belongs to the pull request on screen when it was asked for.
  const url = git?.pullRequest?.url;
  const shownUrl = useRef<string>(undefined);
  useEffect(() => { shownUrl.current = url; return () => { shownUrl.current = undefined; }; }, [url]);

  async function askToMerge(pullRequest: GitPullRequest) {
    if (!project || merging) return;
    setMerging("asking");
    const detail = await api.getPullRequest(project.id, pullRequest.number, session?.id)
      .then((value: unknown) => value as GitPullRequestDetail | undefined, () => undefined);
    setMerging(undefined);
    if (shownUrl.current !== pullRequest.url) return;
    // The merge is for what this question describes, even if the branch moves while it is open.
    const shown = { url: pullRequest.url, headCommit: detail?.headCommit ?? pullRequest.headCommit };
    const rules = projectSettings ?? settings ?? DEFAULT_CAPSULE_SETTINGS;
    setConfirm({
      ...mergeQuestion(pullRequest, detail ?? undefined, rules.prMergeMethod, rules.prAutoMerge),
      danger: true,
      onConfirm: () => {
        setConfirm(undefined);
        setMerging("merging");
        void gitMergePullRequest(shown).finally(() => setMerging(undefined));
      },
    });
  }
  return (
    <div className="git-actions">
      {desktop && sync?.kind === "behind" ? (
        <button className="chip" type="button" disabled={Boolean(working)} onClick={() => void running("pull")(() => gitPull("ff-only"))}>
          <ArrowDownIcon size={13} />{working === "pull" ? "Pulling…" : `Pull ${sync.behind}`}
        </button>
      ) : null}
      {desktop && sync?.kind === "diverged" ? (
        <button className="chip" type="button" title={`${sync.ahead} ahead of ${sync.upstream}, ${sync.behind} behind`} disabled={Boolean(working)} onClick={() => void running("pull")(() => gitPull("rebase"))}>
          <ArrowDownIcon size={13} />{working === "pull" ? "Rebasing…" : `Rebase onto ${sync.upstream}`}
        </button>
      ) : null}
      <button className="chip" type="button" disabled={Boolean(blocked) || Boolean(working)} title={blocked} onClick={() => void actions.push(running("push"))}>
        <CloudUploadIcon size={13} />{working === "push" ? "Pushing…" : sync?.kind === "publish" ? "Publish" : sync?.kind === "ahead" ? `Push ${plural(sync.ahead, "commit")}` : "Push"}
      </button>
      {git?.pullRequest && git.pullRequest.state === "OPEN" ? (
        <button className="chip" type="button" disabled={Boolean(merging) || Boolean(working)} title={git.pullRequest.title} onClick={() => void askToMerge(git.pullRequest!)}>
          <GitMergeIcon size={13} />{merging === "merging" ? "Merging…" : `Merge #${git.pullRequest.number}`}
        </button>
      ) : (
        <button
          className="chip"
          type="button"
          disabled={git?.ghAvailable === false || Boolean(working)}
          title={git?.ghAvailable === false ? "The GitHub CLI (gh) is not installed or not signed in." : undefined}
          onClick={() => void actions.createPullRequest(undefined, running("pull-request"))}
        >
          <GitPullRequestIcon size={13} />{working === "pull-request" ? "Opening…" : settings?.prDraft ? "Draft PR" : "Pull request"}
        </button>
      )}
    </div>
  );
}
