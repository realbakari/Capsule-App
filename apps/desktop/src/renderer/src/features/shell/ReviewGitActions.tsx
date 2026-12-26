import { useEffect, useRef, useState } from "react";
import { DEFAULT_CAPSULE_SETTINGS, type GitPullRequest, type GitPullRequestDetail } from "@capsule/shared";
import { mergeQuestion } from "../pull-request/merge-question";
import { useWorkspace } from "../../lib/workspace";
import { plural, pushBlocked, syncState } from "../../lib/git-plan";
import { ArrowDownIcon, CloudUploadIcon, GitMergeIcon, GitPullRequestIcon } from "./icons";
import { GitCancel } from "./GitCancel";
import { useGitActions, type GitRunner } from "./use-git-actions";

/** Review's push, pull and pull-request row; the same rules as the header's commit menu. */
export function ReviewGitActions() {
  const { api, git, project, projectSettings, session, settings, setConfirm, gitPull, gitMergePullRequest } = useWorkspace();
  const actions = useGitActions();
  const sync = git?.isRepo ? syncState(git) : undefined;
  const blocked = sync ? pushBlocked(sync) : undefined;
  const desktop = api.isDesktop !== false;
  const [merging, setMerging] = useState<"asking" | "merging">();
  const [working, setWorking] = useState<"pull" | "push">();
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
      {working ? <GitCancel className="chip" /> : null}
      {desktop && git?.pullRequest?.state === "OPEN" ? (
        <button className="chip" type="button" disabled={Boolean(merging) || Boolean(working)} title={git.pullRequest.title} onClick={() => void askToMerge(git.pullRequest!)}>
          <GitMergeIcon size={13} />{merging === "merging" ? "Merging…" : `Merge #${git.pullRequest.number}`}
        </button>
      ) : desktop ? (
        <button
          className="chip"
          type="button"
          disabled={git?.ghAvailable === false || Boolean(working)}
          title={git?.ghAvailable === false ? "The GitHub CLI (gh) is not installed or not signed in." : undefined}
          onClick={() => actions.createPullRequest()}
        >
          <GitPullRequestIcon size={13} />Pull request
        </button>
      ) : null}
    </div>
  );
}
