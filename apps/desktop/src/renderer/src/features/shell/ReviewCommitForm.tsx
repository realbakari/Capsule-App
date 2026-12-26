import { keysText } from "../../lib/keybindings";
import { useId, useRef, useState } from "react";
import type { GitChange, GitCommitScope } from "@capsule/shared";
import { formatUserError } from "../../lib/errors";
import { commitMessageUsed, setCommitMessage, useCommitMessage } from "../../lib/commit-draft";
import { useCommitWriter, WriteButton, WriteNote } from "../git-writing/GitWriting";
import { GitStateNotice } from "./GitStateNotice";
import { useWorkspace } from "../../lib/workspace";
import { GitCancel } from "./GitCancel";
import { commitPlan, conflictsReason, plural } from "../../lib/git-plan";

/**
 * Keep a failed commit recoverable. Mount with a workspace key so drafts never cross folders.
 *
 * What is staged is what commits. With nothing staged, the files listed
 * above are the checklist: Commit takes all of them, and says so.
 */
export function ReviewCommitForm({ files, folder, onCommit, failure, operation }: {
  files: readonly GitChange[];
  onCommit: (message: string, scope: GitCommitScope) => Promise<boolean>;
  /** Whose message this is; the header's commit menu shows the same one. */
  folder?: string;
  /** Why the last git action failed, read after this form's own commit fails. */
  failure?: () => string | undefined;
  /** Git is part-way through something here, which has to end before a commit. */
  operation?: boolean;
}) {
  const desktop = useWorkspace().api?.isDesktop !== false;
  const own = useId();
  const draft = folder ?? own;
  const message = useCommitMessage(draft);
  const setMessage = (value: string) => setCommitMessage(draft, value);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const pending = useRef(false);
  const plan = commitPlan(files);
  const scope: GitCommitScope | undefined = plan.kind === "staged" ? { staged: true }
    : plan.kind === "choose" ? { paths: files.map((file) => file.path) } : undefined;
  const writer = useCommitWriter(draft, scope);
  const reason = plan.kind === "conflicts" ? conflictsReason(plan.count) : !scope ? "The working tree is clean." : !message.trim() ? "Write a commit message first." : undefined;
  const label = plan.kind === "staged" ? `Commit ${plan.count} staged` : plan.kind === "choose" ? `Commit all ${files.length}` : "Commit";

  async function commit() {
    if (!scope || !message.trim() || pending.current || writer.busy) return;
    pending.current = true;
    setBusy(true);
    setError(undefined);
    try {
      if (await onCommit(message.trim(), scope)) { commitMessageUsed(draft, message); return; }
      const why = failure?.();
      setError(why ? `${why}\nYour message has been kept.` : "Commit did not complete. Your message has been kept.");
    } catch (thrown) {
      setError(formatUserError(thrown));
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  if (operation) return <div className="review-commit"><GitStateNotice /></div>;

  return <div className="review-commit">
    {files.length ? <GitStateNotice message={message} /> : null}
    <form className="commit-form" aria-label="Commit changes" aria-busy={busy} onSubmit={(event) => {
      event.preventDefault();
      void commit();
    }}>
      <div className="git-write-box">
        <textarea className="field" aria-label="Commit message" placeholder="Commit message" rows={1} title={`The first line is the subject. ${keysText("cmd+enter")} commits.`}
          value={message} disabled={busy} readOnly={writer.busy} onChange={(event) => setMessage(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== "Enter" || !(event.metaKey || event.ctrlKey)) return;
            event.preventDefault();
            void commit();
          }} />
        <WriteButton writer={writer} what="a commit message" disabled={busy} disabledReason={scope ? undefined : reason} />
      </div>
      <button className="review-commit-button" type="submit" disabled={Boolean(reason) || busy || writer.busy}
        title={reason ?? (plan.kind === "staged" ? `Commits ${plural(plan.count, "staged file")}; unstaged changes stay out.` : `Nothing is staged, so this commits all ${plural(files.length, "changed file")}. Stage files to commit only those.`)}>
        {busy ? "Committing…" : label}
      </button>
      {busy ? <GitCancel className="chip" /> : null}
    </form>
    <WriteNote writer={writer} text={message} />
    {error ? <p className="review-commit-note" role="alert">{error}</p>
      : !scope ? <p className="review-commit-note">{reason}</p>
        : plan.kind === "choose" && files.length > 1 ? <p className="review-commit-note">Nothing is staged, so this commits every changed file. {desktop ? "Stage files above to commit only those." : "Conversation details has the list to choose from."}</p>
          : null}
  </div>;
}
