import { useEffect, useRef, useState, type ReactNode } from "react";
import { DEFAULT_CAPSULE_SETTINGS, type GitPullRequest, type GitPullRequestDetail } from "@capsule/shared";
import { mergeQuestion } from "../pull-request/merge-question";
import { useWorkspace } from "../../lib/workspace";
import { plural, pushBlocked, syncState } from "../../lib/git-plan";
import { ArrowDownIcon, CloudUploadIcon, GitMergeIcon, GitPullRequestIcon } from "./icons";
import { GitCancel } from "./GitCancel";
import { useGitActions, type GitRunner } from "./use-git-actions";

/** Review's push, pull and pull-request row, after what the commit form puts first. A paired device commits and pushes; the rest stays on the computer. */
export function ReviewGitActions({ lead, disabled = false }: { lead?: ReactNode; /** A commit is running. */ disabled?: boolean }) {
  const { api, git, project, projectSettings, session, settings, setConfirm, gitFetch, gitPull, gitMergePullRequest } = useWorkspace();
  const actions = useGitActions();
  const sync = git?.isRepo ? syncState(git) : undefined;
  const blocked = sync ? pushBlocked(sync) : undefined;
  const desktop = api.isDesktop !== false;
  /* With nowhere to push, a push or a pull request is not a choice; the line below says so once. */
  const local = sync?.kind === "no-remote";
  const [merging, setMerging] = useState<"asking" | "merging">();
  const [working, setWorking] = useState<"pull" | "push">();
  const busy = disabled || Boolean(working);
  // Ahead and behind are only as fresh as the last fetch.
  const repository = Boolean(git?.isRepo);
  useEffect(() => { if (repository) void gitFetch(); }, [repository, gitFetch]);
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
      ...mergeQuestion(pullRequest, detail, rules.prMergeMethod, rules.prAutoMerge),
      danger: true,
      onConfirm: () => {
        setConfirm(undefined);
        setMerging("merging");
        void gitMergePullRequest(shown).finally(() => setMerging(undefined));
      },
    });
  }
  const note = sync?.kind === "diverged" ? `${git?.branch} and ${sync.upstream} have both changed: ${sync.ahead} ahead, ${sync.behind} behind.${desktop ? "" : " Rebase on the computer before pushing."}`
    : blocked && sync?.kind !== "synced" && sync?.kind !== "operation" ? blocked : undefined;
  return (
    <>
    <div className="git-actions" hidden={local && !lead}>
      {lead}
      {desktop && sync?.kind === "behind" ? (
        <button className="chip" type="button" disabled={busy} onClick={() => void running("pull")(() => gitPull("ff-only"))}>
          <ArrowDownIcon size={13} />{working === "pull" ? "Pulling…" : `Pull ${sync.behind}`}
        </button>
      ) : null}
      {desktop && sync?.kind === "diverged" ? (
        <button className="chip" type="button" title={`${sync.ahead} ahead of ${sync.upstream}, ${sync.behind} behind`} disabled={busy} onClick={() => void running("pull")(() => gitPull("rebase"))}>
          <ArrowDownIcon size={13} />{working === "pull" ? "Rebasing…" : `Rebase onto ${sync.upstream}`}
        </button>
      ) : null}
      {/* With every commit already pushed, Commit and push is the only push there is. */}
      {local || (lead && sync?.kind === "synced") ? null : <button className="chip" type="button" disabled={Boolean(blocked) || busy} title={blocked} onClick={() => void actions.push(running("push"))}>
        <CloudUploadIcon size={13} />{working === "push" ? git?.hooks?.includes("pre-push") ? "Running the pre-push hook…" : "Pushing…" : sync?.kind === "publish" ? "Publish" : sync?.kind === "ahead" ? `Push ${plural(sync.ahead, "commit")}` : "Push"}
      </button>}
      {working ? <GitCancel className="chip" /> : null}
      {desktop && git?.pullRequest?.state === "OPEN" ? (
        <button className="chip" type="button" disabled={Boolean(merging) || busy} title={git.pullRequest.title} onClick={() => void askToMerge(git.pullRequest!)}>
          <GitMergeIcon size={13} />{merging === "merging" ? "Merging…" : `Merge #${git.pullRequest.number}`}
        </button>
      ) : desktop && !local && !git?.pullRequestHost ? (
        <button
          className="chip"
          type="button"
          disabled={git?.ghAvailable === false || busy}
          title={git?.ghAvailable === false ? "The GitHub CLI (gh) is not installed or not signed in." : undefined}
          onClick={() => actions.createPullRequest()}
        >
          <GitPullRequestIcon size={13} />Pull request
        </button>
      ) : null}
    </div>
    {note ? <p className="review-commit-note">{note}</p> : null}
    </>
  );
}
