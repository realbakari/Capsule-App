import { useState, type KeyboardEvent } from "react";
import { inDiff, reviewNeeds, type DiffFile, type GitPullRequestDetail, type PullRequestReviewInput, type PullRequestReviewReceipt, type PullRequestReviewVerdict } from "@capsule/shared";
import { formatUserError } from "../../lib/errors";
import { clearUsedReview, pullRequestNotesKey, usePullRequestReviewDraft, whilePosting } from "../../lib/pull-request-notes";
import { openPullRequest } from "../../lib/pull-requests";
import { reviewCommentsBlock, useReviewComments, useReviewDrafts } from "../../lib/review-comments";
import { DraftNote, SavedNote } from "../review/ReviewNotes";
import { copyText } from "../share/copy-text";
import { MessageSquareIcon, XIcon } from "../shell/icons";
import "./pull-request-review.css";

const VERDICTS: ReadonlyArray<{ id: PullRequestReviewVerdict; label: string }> = [
  { id: "comment", label: "Comment" },
  { id: "approve", label: "Approve" },
  { id: "request-changes", label: "Request changes" },
];

const TITLES: Record<PullRequestReviewVerdict, (number: number) => string> = {
  comment: (number) => `Comment on #${number}?`,
  approve: (number) => `Approve #${number}?`,
  "request-changes": (number) => `Request changes on #${number}?`,
};

export interface ReviewConfirm { title: string; detail: string; confirmLabel: string; danger?: boolean; onConfirm: () => void }

/** What the reader said last time, and whether it was about what they see now. */
export function lastReviewLabel(detail: Pick<GitPullRequestDetail, "viewer" | "headCommit">): string | undefined {
  const last = detail.viewer?.review;
  const did = last && ({ APPROVED: "approved", CHANGES_REQUESTED: "requested changes on", COMMENTED: "commented on" } as Record<string, string>)[last.state];
  if (!did) return undefined;
  return `You ${did} ${last.commit && detail.headCommit && last.commit !== detail.headCommit ? "an earlier version of this" : "this"}.`;
}

/**
 * A review being written: line notes, a summary and a verdict. It goes to
 * GitHub, or to the agent as a message. Shown on every tab, since a verdict is
 * as likely to follow the summary as the code.
 */
export function PullRequestReview({ url, number, detail, files, confirm, onPost, onUse, onRefresh, onNotice }: {
  url: string;
  number: number;
  detail: GitPullRequestDetail;
  files: readonly DiffFile[];
  confirm?: (request: ReviewConfirm) => void;
  /** Absent where nothing may be posted from. */
  onPost?: (review: PullRequestReviewInput) => Promise<PullRequestReviewReceipt>;
  /** Put the notes in the message being written. Absent where nothing can be sent. */
  onUse?: (text: string) => void;
  onRefresh: () => void;
  onNotice: (title: string, tone?: "success" | "error") => void;
}) {
  const key = pullRequestNotesKey(url);
  const notes = useReviewComments(key);
  const drafts = useReviewDrafts(key);
  const { summary, setSummary, busy } = usePullRequestReviewDraft(url);
  const [open, setOpen] = useState(false);
  const [chosen, setChosen] = useState<PullRequestReviewVerdict>("comment");
  const [error, setError] = useState<string>();
  const author = detail.viewer?.author === true;
  const verdict = author ? "comment" : chosen;
  const live = openPullRequest(detail);
  const postable = Boolean(onPost && confirm && live && detail.headCommit);
  const written = notes.length > 0 || Boolean(summary.trim());
  const lost = notes.filter((note) => !inDiff(files, note));
  const unfinished = drafts.length > 0 || notes.some((note) => note.editing !== undefined);
  const waits = unfinished ? "Finish or cancel the note you are writing first."
    : detail.viewer?.pending ? "You have an unfinished review on GitHub. Submit or discard it there first."
      : lost.length ? `${lost.length === 1 ? "A note is" : `${lost.length} notes are`} on a line that has changed. Write it again on the new line, or remove it.`
        : reviewNeeds({ verdict, body: summary, comments: notes.map((note) => ({ body: note.text })) });

  if (!live && !written && !drafts.length) return null;

  const post = () => {
    if (!postable || waits || busy) return;
    const used = { summary, notes };
    const review: PullRequestReviewInput = { url, number, headCommit: detail.headCommit!, verdict, body: summary.trim(),
      comments: notes.map(({ path, line, side, lineText, text }) => ({ path, line, side, lineText, body: text })) };
    const count = notes.length ? `, with ${notes.length} line ${notes.length === 1 ? "note" : "notes"}` : "";
    confirm!({
      title: TITLES[verdict](number),
      detail: `This posts to GitHub as you${count}.`,
      confirmLabel: VERDICTS.find((item) => item.id === verdict)!.label,
      onConfirm: () => {
        setError(undefined);
        void whilePosting(url, () => onPost!(review)).then((receipt) => {
          if (!receipt) return;
          clearUsedReview(url, used);
          setChosen("comment");
          setOpen(false);
          onNotice(receipt.detail);
          onRefresh();
        }, (reason: unknown) => {
          setError(formatUserError(reason));
          setOpen(true);
        });
      },
    });
  };

  const text = () => [`Review notes for ${url}:`, summary.trim(), notes.length ? reviewCommentsBlock(notes, (note) => inDiff(files, note)) : ""].filter(Boolean).join("\n\n");
  const use = () => {
    onUse?.(text());
    clearUsedReview(url, { summary, notes });
    setOpen(false);
    onNotice("Review notes added to your message");
  };
  const copy = () => copyText(text()).then(() => onNotice("Review notes copied"), () => onNotice("Could not copy the notes. They are still here.", "error"));
  const move = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    if (!step || author) return;
    event.preventDefault();
    const next = VERDICTS[(VERDICTS.findIndex((item) => item.id === verdict) + step + VERDICTS.length) % VERDICTS.length]!;
    setChosen(next.id);
    event.currentTarget.querySelector<HTMLButtonElement>(`[data-verdict="${next.id}"]`)?.focus();
  };
  const last = lastReviewLabel(detail);

  if (!open) {
    return <button type="button" className="pr-floating-review-btn" onClick={() => setOpen(true)}>
      <MessageSquareIcon size={14} /> {busy ? "Posting review…" : postable ? "Review" : "Review notes"}
      {notes.length ? <span className="pr-staged-count-badge" aria-label={`${notes.length} line ${notes.length === 1 ? "note" : "notes"}`}>{notes.length}</span> : null}
    </button>;
  }
  return (
    <section className="pr-review-drawer" aria-label="Your review" onKeyDown={(event) => { if (event.key === "Escape" && !event.defaultPrevented) { event.stopPropagation(); setOpen(false); } }}>
      <div className="pr-review-drawer-head">
        <b>Your review</b>
        <button type="button" className="ghost pr-icon-btn" onClick={() => setOpen(false)} aria-label="Close your review"><XIcon size={14} /></button>
      </div>
      <div className="pr-review-drawer-body">
        {last ? <p className="faint pr-review-line">{last}</p> : null}
        {notes.length || drafts.length ? <ul className="review-notes-list pr-review-notes">
          {notes.map((note) => <li key={note.id}>
            <span className="review-notes-where" title={`${note.path}:${note.line}`}><span className="mono">{note.path}:{note.line}{note.side === "left" ? " (removed)" : ""}</span>{lost.includes(note) ? " · This line has changed" : ""}</span>
            <SavedNote thread={key} comment={note} placeholder="Leave a comment on this line" />
          </li>)}
          {drafts.map((draft) => <li key={draft.id}>
            <span className="review-notes-where"><span className="mono">{draft.path}:{draft.line}</span></span>
            <DraftNote thread={key} draft={draft} placeholder="Leave a comment on this line" />
          </li>)}
        </ul> : detail.diff ? <p className="faint pr-review-line">Use + beside a line in Code to comment on it.</p> : null}
        <textarea className="field pr-review-summary" rows={3} value={summary} aria-label="Review summary" placeholder={verdict === "approve" ? "Add a summary (optional)" : "Summarize your review"}
          onChange={(event) => setSummary(event.target.value)}
          onKeyDown={(event) => { if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) { event.preventDefault(); post(); } }} />
        {postable ? <>
          {author ? <p className="faint pr-review-line">You opened this pull request, so GitHub only lets you comment.</p>
            : <div role="radiogroup" aria-label="Verdict" className="pr-verdicts" onKeyDown={move}>
              {VERDICTS.map((item) => <button type="button" role="radio" key={item.id} data-verdict={item.id} aria-checked={item.id === verdict} tabIndex={item.id === verdict ? 0 : -1}
                disabled={busy} onClick={() => setChosen(item.id)}>{item.label}</button>)}
            </div>}
          {waits && (written || drafts.length) ? <p className="pr-review-line pr-review-waits" role="status">{waits}</p> : null}
        </> : null}
        {error ? <div className="notice" role="alert">{error} <button type="button" className="chip" onClick={() => { setError(undefined); onRefresh(); }}>Refresh</button></div> : null}
      </div>
      <div className="pr-review-drawer-footer">
        <button type="button" className="ghost" disabled={!written || unfinished} onClick={() => void copy()}>Copy</button>
        {onUse ? <button type="button" className="chip" disabled={!written || unfinished} onClick={use} title="Hand your notes to the agent in this conversation">Add to message</button> : null}
        {postable ? <button type="button" className="send" disabled={busy || Boolean(waits)} title={waits} onClick={post}>{busy ? "Posting…" : "Post to GitHub"}</button> : null}
      </div>
    </section>
  );
}

