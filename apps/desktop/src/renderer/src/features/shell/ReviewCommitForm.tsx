import { keysText } from "../../lib/keybindings";
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { GitChange, GitCommitScope } from "@capsule/shared";
import { formatUserError } from "../../lib/errors";
import { commitMessageUsed, onCommitRequest, setCommitMessage, takeCommitRequest, useCommitMessage } from "../../lib/commit-draft";
import { useCommitWriter, WriteButton, WriteNote } from "../git-writing/GitWriting";
import { CloudUploadIcon } from "./icons";
import { GitStateNotice } from "./GitStateNotice";
import { useWorkspace } from "../../lib/workspace";
import { GitCancel } from "./GitCancel";
import { useGitActions } from "./use-git-actions";
import { commitPlan, conflictsReason, plural, pushBlocked, syncState } from "../../lib/git-plan";

/**
 * The one place that commits. Mount with a workspace key so drafts never cross folders.
 *
 * What is staged is what commits. With nothing staged it takes every changed
 * file, and the folded Choose files leaves files out without staging the rest.
 * A failed commit keeps its message.
 */
export function ReviewCommitForm({ files, folder, onCommit, failure, operation, footer }: {
  files: readonly GitChange[];
  onCommit: (message: string, scope: GitCommitScope) => Promise<boolean>;
  /** Whose message this is. */
  folder: string;
  /** Why the last git action failed, read after this form's own commit fails. */
  failure?: () => string | undefined;
  /** Git is part-way through something here, which has to end before a commit. */
  operation?: boolean;
  /** More for the row under the form. It is given Commit and push, and whether a commit is running. */
  footer?: (commitAndPush: ReactNode, busy: boolean) => ReactNode;
}) {
  const { git } = useWorkspace();
  const actions = useGitActions();
  const message = useCommitMessage(folder);
  const setMessage = (value: string) => setCommitMessage(folder, value);
  const [excluded, setExcluded] = useState<ReadonlySet<string>>(new Set());
  const [busy, setBusy] = useState<"commit" | "push">();
  const [error, setError] = useState<string>();
  const pending = useRef(false);
  const root = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const plan = commitPlan(files);
  const chosen = plan.kind === "choose" ? files.map((file) => file.path).filter((path) => !excluded.has(path)) : [];
  const scope: GitCommitScope | undefined = plan.kind === "staged" ? { staged: true } : chosen.length ? { paths: chosen } : undefined;
  const writer = useCommitWriter(folder, scope);
  const reason = plan.kind === "conflicts" ? conflictsReason(plan.count) : !scope ? "Choose at least one file to commit." : !message.trim() ? "Write a commit message first." : undefined;
  const label = plan.kind === "staged" ? `Commit ${plan.count} staged` : plan.kind !== "choose" ? "Commit"
    : chosen.length === files.length ? `Commit all ${files.length}` : `Commit ${chosen.length} of ${files.length}`;
  const sync = git?.isRepo ? syncState(git) : undefined;
  /* The commit itself is what there would be to push, so only a branch that cannot take a push holds this back. */
  const pushReason = sync && sync.kind !== "synced" ? pushBlocked(sync) : undefined;
  const hooks = git?.hooks ?? [];
  const commitHooks = hooks.some((hook) => hook !== "pre-push");
  const shown = files.length > 0 && !operation;

  /* "Commit…" in the palette opens Review and lands here. */
  useEffect(() => {
    if (!shown) return;
    let frame: number | undefined;
    const take = () => {
      if (!takeCommitRequest()) return;
      // The palette gives focus back as it closes, and this may only now be drawn.
      frame = requestAnimationFrame(() => { frame = requestAnimationFrame(() => field.current?.focus()); });
    };
    take();
    const stop = onCommitRequest(take);
    return () => { stop(); if (frame !== undefined) cancelAnimationFrame(frame); };
  }, [shown]);

  /** One commit at a time, whichever button started it. */
  async function run(kind: "commit" | "push", work: () => Promise<boolean>, saved: () => boolean): Promise<boolean> {
    if (pending.current) return false;
    pending.current = true;
    const hadFocus = Boolean(root.current?.contains(document.activeElement));
    setBusy(kind);
    setError(undefined);
    try {
      const done = await work();
      if (done || saved()) {
        setExcluded(new Set());
        // The form goes once nothing is left to commit; the next step in the row below takes its focus.
        if (hadFocus) requestAnimationFrame(() => {
          if (document.activeElement === document.body) root.current?.querySelector<HTMLElement>("textarea:not(:disabled), button:not(:disabled)")?.focus();
        });
        return done;
      }
      const why = failure?.();
      setError(why ? `${why}\nYour message has been kept.` : "Commit did not complete. Your message has been kept.");
      return false;
    } catch (thrown) {
      setError(formatUserError(thrown));
      return false;
    } finally {
      pending.current = false;
      setBusy(undefined);
    }
  }

  function commit() {
    if (!scope || !message.trim() || writer.busy) return;
    void run("commit", async () => {
      if (!await onCommit(message.trim(), scope)) return false;
      commitMessageUsed(folder, message);
      return true;
    }, () => false);
  }

  function commitAndPush() {
    if (!scope || !message.trim() || writer.busy) return;
    let committed = false;
    void actions.commitAndPush(message.trim(), scope, (work) => run("push", work, () => committed), () => {
      committed = true;
      commitMessageUsed(folder, message);
    });
  }

  const toggle = (path: string) => setExcluded((current) => {
    const next = new Set(current);
    if (!next.delete(path)) next.add(path);
    return next;
  });

  return <div className="review-commit" ref={root}>
    {operation || files.length ? <GitStateNotice message={message} /> : null}
    {shown ? <>
      <form className="commit-form" aria-label="Commit changes" aria-busy={Boolean(busy)} onSubmit={(event) => {
        event.preventDefault();
        commit();
      }}>
        <div className="git-write-box">
          <textarea ref={field} className="field" aria-label="Commit message" placeholder="Commit message" rows={1} title={`The first line is the subject. ${keysText("cmd+enter")} commits.`}
            value={message} disabled={Boolean(busy)} readOnly={writer.busy} onChange={(event) => setMessage(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== "Enter" || !(event.metaKey || event.ctrlKey)) return;
              event.preventDefault();
              commit();
            }} />
          <WriteButton writer={writer} what="a commit message" disabled={Boolean(busy)} disabledReason={scope ? undefined : reason} />
        </div>
        <button className="review-commit-button" type="submit" disabled={Boolean(reason || busy) || writer.busy}
          title={reason ?? (plan.kind === "staged" ? `Commits ${plural(plan.count, "staged file")}; unstaged changes stay out.` : `Commits ${plural(chosen.length, "changed file")}.`)}>
          {busy === "commit" ? commitHooks ? "Running hooks…" : "Committing…" : label}
        </button>
        {busy ? <GitCancel key={busy} className="chip" /> : null}
      </form>
      <WriteNote writer={writer} text={message} />
      {error ? <p className="review-commit-note" role="alert">{error}</p>
        : plan.kind === "conflicts" ? <p className="review-commit-note">{reason}</p>
          : plan.kind === "staged" && plan.count < files.length ? <p className="review-commit-note">Only staged changes are committed. The rest stay in the working tree.</p>
            : null}
    </> : null}
    {/* One row, so what stands under the code stays small; it wraps where the panel is narrow. */}
    <div className="review-foot-row">
    {shown && plan.kind === "choose" && files.length > 1 ? <CommitFiles files={[...plan.tracked, ...plan.untracked]} chosen={chosen.length} excluded={excluded} disabled={Boolean(busy)}
      onToggle={toggle} onAll={() => setExcluded(chosen.length ? new Set(files.map((file) => file.path)) : new Set())} /> : null}
    {footer?.(shown && sync?.kind !== "no-remote" ? <button className="chip" type="button" disabled={Boolean(reason || pushReason || busy) || writer.busy} title={pushReason ?? reason} onClick={commitAndPush}>
      <CloudUploadIcon size={13} />{busy === "push" ? hooks.length ? "Running hooks, then pushing…" : "Committing and pushing…" : sync?.kind === "publish" ? "Commit and publish" : "Commit and push"}
    </button> : null, Boolean(busy))}
    </div>
  </div>;
}

/** Which changed files go into the commit while nothing is staged. Folded: every file is the usual answer. */
function CommitFiles({ files, chosen, excluded, disabled, onToggle, onAll }: {
  files: readonly GitChange[];
  chosen: number;
  excluded: ReadonlySet<string>;
  disabled: boolean;
  onToggle: (path: string) => void;
  onAll: () => void;
}) {
  return <details className="review-files-fold commit-files">
    <summary>{chosen === files.length ? "Choose files" : `${chosen} of ${files.length} files`}</summary>
    <div role="group" aria-label="Files to commit">
      <button type="button" className="chip" disabled={disabled} onClick={onAll}>{chosen ? "Select none" : "Select all"}</button>
      <ul>
        {files.map((file) => <li key={file.path}>
          <label title={file.path}>
            <input type="checkbox" checked={!excluded.has(file.path)} disabled={disabled} onChange={() => onToggle(file.path)} />
            <span className="mono">{file.path}</span>
            {file.code.startsWith("?") ? <span className="commit-files-new">New</span> : null}
          </label>
        </li>)}
      </ul>
    </div>
  </details>;
}
