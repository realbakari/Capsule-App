import { keysText } from "../../lib/keybindings";
import { useEffect, useRef, useState } from "react";
import { openPullRequest } from "../../lib/pull-requests";
import type { GitChange, GitCommitScope, GitStatus } from "@capsule/shared";

import { useWorkspace } from "../../lib/workspace";
import { useCommitWriter, WriteButton, WriteNote } from "../git-writing/GitWriting";
import { commitMessageUsed, setCommitMessage, useCommitMessage } from "../../lib/commit-draft";
import { commitPlan, conflictsReason, operationName, plural, pushBlocked, syncState, type SyncState } from "../../lib/git-plan";
import { ArrowDownIcon, ArrowUpIcon, CheckIcon, ChevronDownIcon, CloudUploadIcon, GitCommitIcon, GitPullRequestIcon } from "./icons";
import { GitCancel } from "./GitCancel";
import { GitStateNotice } from "./GitStateNotice";
import { HeaderPopover } from "./HeaderPopover";
import { useGitActions, type GitRunner } from "./use-git-actions";

/*
 * Commit, push, pull and open a pull request from the thread's own header.
 *
 * The header is where you are when the agent stops, and it already says
 * which branch you are on; this puts the next step beside that. A commit
 * takes what Review staged, or the files ticked here when nothing is.
 */
export function CommitControl({ startOpen = false }: { startOpen?: boolean }) {
  const { api, git, gitCommit, gitPull, gitFetch, gitFailure, project, session } = useWorkspace();
  const actions = useGitActions();
  const [open, setOpen] = useState(false);
  const folder = session?.workingDirectory ?? project?.workingDirectory ?? "";
  const message = useCommitMessage(folder);
  const [excluded, setExcluded] = useState<ReadonlySet<string>>(new Set());
  const [busy, setBusy] = useState<string>();
  const [failed, setFailed] = useState(false);
  const anchor = useRef<HTMLDivElement>(null);

  // The message belongs to the folder, so it stays; what was ticked belongs to this visit.
  useEffect(() => {
    setOpen(false);
    setExcluded(new Set());
    setFailed(false);
  }, [project?.id, session?.id]);

  // Opened from the palette; after mount, so the details popover around it has settled its focus.
  useEffect(() => {
    if (startOpen) setOpen(true);
  }, [startOpen]);

  // Ahead and behind are only as fresh as the last fetch.
  useEffect(() => {
    if (open) void gitFetch();
  }, [open, gitFetch]);

  const plan = commitPlan(git?.files ?? []);
  const files = plan.kind === "choose" ? [...plan.tracked, ...plan.untracked] : [];
  const chosen = files.map((file) => file.path).filter((item) => !excluded.has(item));
  const scope: GitCommitScope | undefined = plan.kind === "staged" ? { staged: true } : chosen.length ? { paths: chosen } : undefined;
  const writer = useCommitWriter(folder, scope);
  if (!git?.isRepo) return null;

  const sync = syncState(git);
  // A paired device commits and pushes. Pulling, rebasing and pull requests stay on the computer.
  const desktop = api.isDesktop !== false;
  const text = message.trim();
  const ready = Boolean(scope && text) && !busy && !writer.busy;
  const hooks = git.hooks ?? [];
  const commitHooks = hooks.some((hook) => hook !== "pre-push");
  const pushHook = hooks.includes("pre-push");
  const blocked = pushBlocked(sync);
  const commitLabel = plan.kind === "staged" ? `Commit ${plural(plan.count, "staged file")}` : `Commit ${plural(chosen.length, "file")}`;

  const runner = (label: string, after: () => void): GitRunner => async (work) => {
    setBusy(label);
    setFailed(false);
    try {
      const ok = await work();
      if (ok) after();
      else setFailed(true);
      return ok;
    } finally {
      setBusy(undefined);
    }
  };
  const close = () => setOpen(false);
  const finished = () => {
    commitMessageUsed(folder, text);
    setExcluded(new Set());
    setOpen(false);
  };
  const commit = () => {
    if (!ready || !scope) return;
    void runner(commitHooks ? "Running commit hooks…" : "Committing…", finished)(() => gitCommit(text, scope));
  };
  const toggle = (item: string) => setExcluded((current) => {
    const next = new Set(current);
    if (!next.delete(item)) next.add(item);
    return next;
  });

  return (
    <div className="session-details-anchor" ref={anchor}>
      <button
        type="button"
        className="session-details-action"
        onClick={() => setOpen((prev) => !prev)}
        aria-haspopup="dialog"
        aria-expanded={open}
        title={triggerTitle(git, sync)}
      >
        {git.dirty ? <CloudUploadIcon size={14} /> : sync.kind === "behind" ? <ArrowDownIcon size={14} /> : sync.kind === "synced" ? <CheckIcon size={14} /> : <CloudUploadIcon size={14} />}
        <span>{triggerLabel(git, sync)}</span>
        <ChevronDownIcon size={12} />
      </button>
      {open && (
        <HeaderPopover anchor={anchor} label="Commit changes" className="commit-menu" onClose={() => setOpen(false)}>
          {git.operation || plan.kind !== "clean" ? <GitStateNotice message={text} /> : null}
          {plan.kind !== "clean" && !git.operation ? <>
            <div className="git-write-box">
              <textarea
                className="commit-menu-message"
                placeholder="Commit message"
                aria-label="Commit message"
                title={`The first line is the subject. ${keysText("cmd+enter")} commits.`}
                rows={2}
                value={message}
                disabled={Boolean(busy)}
                readOnly={writer.busy}
                onChange={(event) => setCommitMessage(folder, event.target.value)}
                onKeyDown={(event) => {
                  if (event.key !== "Enter" || !(event.metaKey || event.ctrlKey)) return;
                  event.preventDefault();
                  commit();
                }}
              />
              <WriteButton writer={writer} what="a commit message" disabled={Boolean(busy)} disabledReason={scope ? undefined : "Choose what to commit first."} />
            </div>
            <WriteNote writer={writer} text={message} />
          </> : null}
          {plan.kind === "conflicts" && !git.operation ? <p className="commit-menu-note">{conflictsReason(plan.count)}</p> : null}
          {plan.kind === "staged" && !git.operation && plan.count < git.files.length ? (
            <p className="commit-menu-note">Only staged changes are committed. The rest stay in the working tree.</p>
          ) : null}
          {plan.kind === "choose" && !git.operation ? (
            <div className="commit-menu-files" aria-label="Files to commit" role="group">
              <div className="commit-menu-files-head">
                <span>{chosen.length} of {plural(files.length, "file")}</span>
                <button type="button" disabled={Boolean(busy)}
                  onClick={() => setExcluded(chosen.length ? new Set(files.map((file) => file.path)) : new Set())}>
                  {chosen.length ? "Select none" : "Select all"}
                </button>
              </div>
              <FileChecks heading="Changes" files={plan.tracked} excluded={excluded} disabled={Boolean(busy)} onToggle={toggle} />
              <FileChecks heading="Untracked" files={plan.untracked} excluded={excluded} disabled={Boolean(busy)} onToggle={toggle} />
            </div>
          ) : null}
          {plan.kind !== "clean" && !git.operation ? <>
          <button type="button" disabled={!ready} onClick={commit}>
            <GitCommitIcon size={14} />
            {commitLabel}
          </button>
          <button
            type="button"
            disabled={!ready || sync.kind === "behind" || sync.kind === "diverged" || sync.kind === "no-remote" || sync.kind === "detached"}
            title={sync.kind === "behind" || sync.kind === "diverged" ? blocked : undefined}
            onClick={() => scope && void actions.commitAndPush(text, scope, runner(commitHooks || pushHook ? "Running hooks, then pushing…" : "Committing and pushing…", finished), () => { commitMessageUsed(folder, text); setExcluded(new Set()); })}
          >
            <CloudUploadIcon size={14} />
            {sync.kind === "publish" ? "Commit and publish" : "Commit and push"}
          </button>
          </> : null}
          {desktop && sync.kind === "behind" ? (
            <button type="button" disabled={Boolean(busy)} onClick={() => void runner("Pulling…", close)(() => gitPull("ff-only"))}>
              <ArrowDownIcon size={14} />
              Pull {plural(sync.behind, "commit")}
            </button>
          ) : null}
          {sync.kind === "diverged" ? (
            <>
              <p className="commit-menu-note">
                {git.branch} and {sync.upstream} have both changed: {sync.ahead} ahead, {sync.behind} behind.
              </p>
              {desktop && <button type="button" disabled={Boolean(busy)} onClick={() => void runner("Rebasing…", close)(() => gitPull("rebase"))}>
                <ArrowDownIcon size={14} />
                Rebase onto {sync.upstream}
              </button>}
            </>
          ) : null}
          <button
            type="button"
            disabled={Boolean(blocked) || Boolean(busy)}
            title={blocked ?? (sync.kind === "publish" ? `Push this branch to ${sync.remote} for the first time` : "Push committed changes")}
            onClick={() => void actions.push(runner(pushHook ? "Running the pre-push hook…" : "Pushing…", close))}
          >
            <ArrowUpIcon size={14} />
            {sync.kind === "publish" ? "Publish branch" : `Push${sync.kind === "ahead" ? ` ${plural(sync.ahead, "commit")}` : ""}`}
          </button>
          {blocked && sync.kind !== "synced" && sync.kind !== "operation" ? <p className="commit-menu-note">{blocked}</p> : null}
          {/* Only where `gh` can actually open one: the alternative is a
              button that exists to explain why it does not work. */}
          {desktop && git.ghAvailable && !openPullRequest(git.pullRequest) && (
            <button
              type="button"
              disabled={Boolean(busy)}
              onClick={() => { close(); actions.createPullRequest(); }}
            >
              <GitPullRequestIcon size={14} />
              Create pull request…
            </button>
          )}
          {git.pullRequest && (
            <div className="commit-menu-note">
              Pull request #{git.pullRequest.number} is {git.pullRequest.state.toLowerCase()}.
            </div>
          )}
          {busy ? <div className="commit-menu-busy"><p className="commit-menu-status" role="status">{busy}</p><GitCancel key={busy} /></div> : null}
          {failed && !busy && gitFailure() ? <p className="commit-menu-error" role="alert">{gitFailure()}</p> : null}
        </HeaderPopover>
      )}
    </div>
  );
}

function FileChecks({ heading, files, excluded, disabled, onToggle }: {
  heading: string;
  files: readonly GitChange[];
  excluded: ReadonlySet<string>;
  disabled: boolean;
  onToggle: (path: string) => void;
}) {
  if (files.length === 0) return null;
  return (
    <>
      <h5>{heading}</h5>
      {files.map((file) => (
        <label key={file.path} className="commit-menu-file" title={file.path}>
          <input type="checkbox" checked={!excluded.has(file.path)} disabled={disabled} onChange={() => onToggle(file.path)} />
          <span className="mono">{file.path}</span>
        </label>
      ))}
    </>
  );
}

function triggerLabel(git: GitStatus, sync: SyncState): string {
  if (sync.kind === "operation") { const name = operationName(sync.operation); return `${name[0]!.toUpperCase()}${name.slice(1)} in progress`; }
  if (git.dirty) return sync.kind === "no-remote" || sync.kind === "detached" ? "Commit" : "Commit & push";
  switch (sync.kind) {
    case "behind": return `Pull ${plural(sync.behind, "commit")}`;
    case "ahead": return `Push ${plural(sync.ahead, "commit")}`;
    case "diverged": return "Pull & push";
    case "publish": return "Publish branch";
    case "synced": return "Up to date";
    default: return "Nothing to commit";
  }
}

function triggerTitle(git: GitStatus, sync: SyncState): string {
  if (git.dirty) return plural(git.changed, "changed file");
  switch (sync.kind) {
    case "behind": return `${sync.upstream} has ${plural(sync.behind, "commit")} to pull`;
    case "ahead": return `${plural(sync.ahead, "commit")} to push`;
    case "diverged": return `${sync.ahead} ahead of ${sync.upstream}, ${sync.behind} behind`;
    case "publish": return `This branch is not on ${sync.remote} yet`;
    case "synced": return `Nothing to commit, and ${sync.upstream} has every commit.`;
    default: return "Nothing to commit. The working tree is clean.";
  }
}
