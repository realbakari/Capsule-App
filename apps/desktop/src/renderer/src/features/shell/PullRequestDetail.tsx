import { useToasts } from "../../lib/toasts";
import { addressReviewPrompt, fixChecksPrompt } from "../../lib/pull-request-prompts";
import { useViewedFiles } from "../review/useViewedFiles";
import { displayPrefs } from "../../lib/display-prefs";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  diffPlace,
  parseUnifiedDiff,
  sanitizeUntrusted,
  type GitPullRequest,
  type GitPullRequestDetail as PullRequestDetail,
  type GitPullRequestLabel,
  type GitPullRequestStackAction,
  type DiffFile,
  type PullRequestReviewInput,
  type PullRequestReviewReceipt,
} from "@capsule/shared";
import { openPullRequest } from "../../lib/pull-requests";
import { pullRequestNotesKey } from "../../lib/pull-request-notes";
import { sameLine, startReviewDraft, useReviewComments, useReviewDrafts } from "../../lib/review-comments";
import { PullRequestReview, type ReviewConfirm } from "../pull-request/PullRequestReview";
import { usePullRequestActions, type PullRequestActionHost } from "../pull-request/usePullRequestActions";
import { DraftNote, SavedNote } from "../review/ReviewNotes";
import { mergeLayersThrough, mergePrompt, rebasePrompt, stackActionFromDetail } from "../../lib/pull-request-stack";
import { MessageBody } from "../conversation/MessageBody";
import { compactRelativeTime } from "../../lib/sidebar";
import { formatUserError } from "../../lib/errors";
import { activityTime, reviewStateLabel } from "../../lib/pull-request-activity";
import { DiffView } from "./DiffView";
import { PagedFileDiffs } from "./PagedFileDiffs";
import { HeaderPopover } from "./HeaderPopover";
import { ChecksBadge, PullRequestChecks } from "./PullRequestChecks";
import { Avatar, PullRequestComment, PullRequestTimeline } from "./PullRequestActivity";
import {
  ChevronDownIcon,
  BookOpenIcon,
  ChevronRightIcon,
  CopyIcon,
  ExternalLinkIcon,
  GitMergeIcon,
  GitPullRequestIcon,
  MessageSquareIcon,
  MoreHorizontalIcon,
  RefreshIcon,
  XIcon,
  WrenchIcon,
  GitBranchIcon,
  ArrowLeftIcon,
} from "./icons";

type PullRequestTab = "summary" | "timeline" | "code";

const TAB_LABELS: Record<PullRequestTab, string> = {
  summary: "Summary",
  timeline: "Timeline",
  code: "Code",
};

function dateLabel(value?: string): string {
  if (!value) return "";
  const date = new Date(value);
  return Number.isNaN(date.valueOf()) ? value : compactRelativeTime(value);
}

function exactDate(value?: string): string | undefined {
  if (!value) return undefined;
  const date = new Date(value);
  return Number.isNaN(date.valueOf()) ? undefined : date.toLocaleString();
}

function dirOf(path: string): string {
  const cut = path.lastIndexOf("/");
  return cut < 0 ? "" : path.slice(0, cut + 1);
}

function nameOf(path: string): string {
  const cut = path.lastIndexOf("/");
  return cut < 0 ? path : path.slice(cut + 1);
}

/**
 * Labels in the colours the repository chose for them.
 *
 * The colour is the label's whole point — green for a vouched author, orange
 * for a large change — and this rendered every one of them the same grey. The
 * dot carries the colour rather than the pill: a repository is free to pick
 * something unreadable against either theme, and a dot cannot be unreadable.
 */
function LabelPills({ values, empty }: { values: GitPullRequestLabel[]; empty: string }) {
  if (values.length === 0) return <b className="faint">{empty}</b>;
  return (
    <b className="pr-pills">
      {values.map((label) => (
        <span
          className="pr-pill pr-label"
          key={label.name}
          title={label.description ? `${label.name} — ${label.description}` : label.name}
        >
          {label.color ? (
            <span className="pr-label-dot" style={{ background: `#${label.color}` }} aria-hidden />
          ) : null}
          {label.name}
        </span>
      ))}
    </b>
  );
}

/** A person, as a face and a name. */
function Actor({
  login,
  avatars,
  size = 20,
}: {
  login?: string;
  avatars?: Record<string, string>;
  size?: number;
}) {
  if (!login) return null;
  return (
    <span className="pr-actor">
      <Avatar login={login} avatars={avatars} size={size} />
      <span className="pr-actor-name">{login}</span>
    </span>
  );
}

function ActorPills({
  values,
  avatars,
  empty,
}: {
  values: string[];
  avatars?: Record<string, string>;
  empty: string;
}) {
  if (values.length === 0) return <b className="faint">{empty}</b>;
  return (
    <b className="pr-pills">
      {values.map((login) => (
        <span className="pr-pill pr-pill--actor" key={login}>
          <Actor login={login} avatars={avatars} size={16} />
        </span>
      ))}
    </b>
  );
}

export function GitPullRequestDetail({
  summary,
  detail,
  loading,
  error,
  onRefresh,
  onLoadCommitDiff,
  onBack,
  onOpenBrowser,
  onSteerAgent,
  onOpenUrl,
  onSelectLayer,
  onMergeStack,
  onRebaseStack,
  stackBusy,
  onWork,
  onPostReview,
  actions,
  confirm,
}: {
  summary: GitPullRequest;
  detail?: PullRequestDetail;
  loading: boolean;
  error?: string;
  onRefresh: () => void;
  onLoadCommitDiff: (oid: string) => Promise<string>;
  onBack: () => void;
  onOpenBrowser: () => void;
  onSteerAgent?: (prompt: string) => void;
  onOpenUrl: (url: string) => void;
  onSelectLayer?: (number: number) => void;
  onMergeStack?: (action: GitPullRequestStackAction) => void;
  onRebaseStack?: (action: GitPullRequestStackAction) => void;
  stackBusy?: boolean;
  /** Check the pull request out and open a thread on it. Absent on a read-only viewer. */
  onWork?: () => void;
  /** Post a review to GitHub. Absent where nothing may be posted from. */
  onPostReview?: (review: PullRequestReviewInput) => Promise<PullRequestReviewReceipt>;
  /** Merge, close, mark ready and re-run checks. Absent where nothing may be changed from. */
  actions?: PullRequestActionHost;
  confirm?: (request: ReviewConfirm) => void;
}) {
  const [tab, setTab] = useState<PullRequestTab>("summary");
  const [newestFirst, setNewestFirst] = useState(true);
  const [split, setSplit] = useState(() => displayPrefs().diffLayout === "split");
  const [wrap, setWrap] = useState(true);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuAnchor = useRef<HTMLDivElement>(null);
  const [selectedCommit, setSelectedCommit] = useState("");
  const [commitDiff, setCommitDiff] = useState("");
  const [commitLoading, setCommitLoading] = useState(false);
  const [commitError, setCommitError] = useState<string>();
  const commitRequest = useRef(0);
  const { show: showNotice } = useToasts();
  // Marks are keyed by each file's diff, so a new push to a file clears its mark by itself.
  const viewed = useViewedFiles(`pr:${summary.url}`);
  useEffect(() => () => { commitRequest.current += 1; }, []);

  async function selectCommit(oid: string) {
    const request = ++commitRequest.current;
    setSelectedCommit(oid);
    setCommitDiff("");
    setCommitError(undefined);
    setCommitLoading(Boolean(oid));
    if (!oid) return;
    try {
      const diff = await onLoadCommitDiff(oid);
      if (request === commitRequest.current) setCommitDiff(diff);
    } catch (error) {
      if (request === commitRequest.current) setCommitError(formatUserError(error));
    } finally {
      if (request === commitRequest.current) setCommitLoading(false);
    }
  }

  // Accordion open states
  const [descriptionOpen, setDescriptionOpen] = useState(true);
  const [checksOpen, setChecksOpen] = useState(true);
  const [commentsOpen, setCommentsOpen] = useState(true);

  const shownDiff = selectedCommit ? commitDiff : detail?.diff ?? "";
  const allFiles = useMemo(() => parseUnifiedDiff(detail?.diff ?? ""), [detail?.diff]);
  const commitFiles = useMemo(() => parseUnifiedDiff(commitDiff), [commitDiff]);
  const diffFiles = selectedCommit ? commitFiles : allFiles;
  const diffStats = selectedCommit
    ? { changedFiles: diffFiles.length, additions: diffFiles.reduce((sum, file) => sum + file.additions, 0), deletions: diffFiles.reduce((sum, file) => sum + file.deletions, 0) }
    : detail;

  const shownComments = useMemo(() => [...(detail?.activity ?? [])].sort((a, b) =>
    (activityTime(a.createdAt) - activityTime(b.createdAt)) * (newestFirst ? -1 : 1)), [detail?.activity, newestFirst]);

  const showToast = (msg: string, tone: "success" | "error" | "info" = "success") => {
    showNotice({ key: "pull-request", tone, title: msg });
  };

  const { ask, busy: changing } = usePullRequestActions({ detail, host: actions, confirm, onDone: onRefresh, onNotice: showToast });

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(summary.url);
      showToast("Link copied to clipboard");
    } catch {
      showToast("Could not copy the link. Try again.", "error");
    }
    setMenuOpen(false);
  };

  const notesKey = pullRequestNotesKey(summary.url);
  const notes = useReviewComments(notesKey);
  const drafts = useReviewDrafts(notesKey);
  const noteUnder = (file: DiffFile) => (line: number, side: "left" | "right") => {
    const place = notes.length || drafts.length ? diffPlace(file, line, side) : undefined;
    // Side by side asks for an unchanged line once per column; it is one line, noted once.
    if (!place || place.side !== side) return null;
    const here = notes.filter((note) => sameLine(note, place));
    const unfinished = drafts.filter((draft) => sameLine(draft, place));
    return here.length || unfinished.length ? <>
      {here.map((note) => <SavedNote key={note.id} thread={notesKey} comment={note} placeholder="Leave a comment on this line" />)}
      {unfinished.map((draft) => <DraftNote key={draft.id} thread={notesKey} draft={draft} placeholder="Leave a comment on this line" />)}
    </> : null;
  };

  /*
   * The title is the other side's writing.
   *
   * Lower stakes than the watcher's prompt — these land in the composer and
   * the person sending them reads them first — so this sanitizes rather than
   * fencing: a wall of markup in a draft someone is about to edit costs more
   * than it protects. What it removes is the part a glance would miss, a title
   * carrying invisible characters or shaped like the app's own scaffolding.
   */
  const safeTitle = sanitizeUntrusted(summary.title, { singleLine: true, maxChars: 200 });
  const stack = detail?.stackDetail;
  const membership = detail?.stack ?? summary.stack;
  const mergeLayers = stack ? mergeLayersThrough(stack, summary.number) : undefined;
  const mergeAction = stack && mergeLayers && onMergeStack
    ? stackActionFromDetail(summary.url, summary.number, stack, mergeLayers)
    : undefined;
  const rebaseAction = stack && onRebaseStack && stack.layers.at(-1)?.number === summary.number
    ? stackActionFromDetail(summary.url, summary.number, stack, stack.layers.filter((layer) => layer.state.toLowerCase() === "open"))
    : undefined;
  const layered = Boolean(stack && stack.layers.length >= 2);
  const stackPosition = membership ? `Stack ${membership.position}/${membership.size} · ${membership.base}` : `Stack of ${stack?.layers.length} · ${stack?.base}`;
  const base = detail?.baseRefName ?? "its base branch";
  const mergeNote = !openPullRequest(detail) ? undefined
    : detail?.mergeState === "DIRTY" ? `Conflicts with ${base}.`
      : detail?.mergeState === "BEHIND" ? `Behind ${base}.` : undefined;
  const canMergeStack = Boolean(mergeAction);
  const canRebaseStack = Boolean(rebaseAction);

  const preparePrompt = async (prompt: string) => {
    try {
      if (onSteerAgent) onSteerAgent(prompt);
      else {
        await navigator.clipboard.writeText(prompt);
        showToast("Prompt copied to clipboard");
      }
    } catch {
      showToast("Could not prepare the prompt. Try again.", "error");
    }
    setMenuOpen(false);
  };

  const handleExplainPR = () => preparePrompt(`Please explain PR #${summary.number} (${safeTitle}) and walk through the diff. Highlight key architectural changes and what to review closely.`);
  const handleFixFindings = () => preparePrompt(`Please inspect PR #${summary.number} and fix any outstanding issues or review comments.`);
  const handleAskQuestion = () => preparePrompt(`Regarding PR #${summary.number} (${safeTitle}): `);
  /* Hand the pull request's own state back to the agent: what is failing, and what reviewers said. */
  const checksPrompt = detail ? fixChecksPrompt(summary.number, detail.checkRuns) : undefined;
  const reviewPrompt = detail ? addressReviewPrompt(summary.number, detail.activity, summary.author) : undefined;

  return (
    <section className="pr-detail">
      <div className="pr-detail-actions">
        <button className="ghost" type="button" onClick={onBack}>
          <ArrowLeftIcon size={14} /> Pull requests
        </button>
        <div className="pr-action-button-group">
          <button className="pr-icon-btn" type="button" disabled={loading || commitLoading} title={error ? "Retry loading pull request" : "Refresh pull request"} aria-label={loading ? "Refreshing pull request" : error ? "Retry loading pull request" : "Refresh pull request"} onClick={() => {
            onRefresh();
            if (selectedCommit) void selectCommit(selectedCommit);
          }}>
            <RefreshIcon size={16} />
          </button>
          <button className="pr-icon-btn" type="button" onClick={onOpenBrowser} title="Open on GitHub" aria-label="Open on GitHub">
            <ExternalLinkIcon size={16} />
          </button>
          <div className="pr-menu-wrapper" ref={menuAnchor}>
            <button
              className="ghost pr-icon-btn"
              type="button"
              onClick={() => setMenuOpen((v) => !v)}
              title="More options"
              aria-label="More pull request options"
              aria-expanded={menuOpen}
              aria-haspopup="dialog"
            >
              <MoreHorizontalIcon size={16} />
            </button>
            {menuOpen && (
              <HeaderPopover anchor={menuAnchor} label="Pull request actions" className="pr-action-menu" onClose={() => setMenuOpen(false)}>
                <button
                  type="button"
                  className="pr-action-item"
                  onClick={handleAskQuestion}
                >
                  <MessageSquareIcon size={16} /> Ask a question
                </button>
                <button
                  type="button"
                  className="pr-action-item"
                  onClick={handleExplainPR}
                >
                  <BookOpenIcon size={16} /> Explain this PR
                </button>
                {checksPrompt || reviewPrompt ? null : (
                  <button type="button" className="pr-action-item" onClick={() => void handleFixFindings()}>
                    <WrenchIcon size={16} /> Fix findings in this thread
                  </button>
                )}
                {checksPrompt ? (
                  <button type="button" className="pr-action-item" onClick={() => void preparePrompt(checksPrompt)}>
                    <WrenchIcon size={16} /> Fix failing checks
                  </button>
                ) : null}
                {reviewPrompt ? (
                  <button type="button" className="pr-action-item" onClick={() => void preparePrompt(reviewPrompt)}>
                    <MessageSquareIcon size={16} /> Address review comments
                  </button>
                ) : null}
                {onWork ? (
                  <button
                    type="button"
                    className="pr-action-item"
                    onClick={() => {
                      setMenuOpen(false);
                      onWork();
                    }}
                  >
                    <GitBranchIcon size={16} /> Work on this PR
                  </button>
                ) : null}
                <hr className="pr-menu-divider" />
                <button
                  type="button"
                  className="pr-action-item"
                  onClick={handleCopyLink}
                >
                  <CopyIcon size={16} /> Copy link
                </button>
                {ask.close ? (
                  <button type="button" className="pr-action-item" disabled={Boolean(changing)} onClick={() => { setMenuOpen(false); ask.close?.(); }}>
                    <XIcon size={16} /> Close pull request…
                  </button>
                ) : null}
              </HeaderPopover>
            )}
          </div>
        </div>
      </div>

      <div className="pr-detail-hero">
        <div className="pr-detail-kicker">
          <div className="pr-kicker-left">
            <span className="pr-number">#{summary.number}</span>
            <span className="panel-pr-checks">
              {(detail ?? summary).isDraft ? "Draft" : (detail ?? summary).state.toLowerCase().replace(/^./, (letter) => letter.toUpperCase())}
            </span>
          </div>
          {/*
            * The tally lives with the tabs, and only there. It was also here,
            * a hundred pixels above the same words — the same fact twice on
            * one screen, which reads as two facts until you compare them.
            */}
        </div>
        <h3>{detail?.title ?? summary.title}</h3>
        <p className="pr-byline" title={exactDate(summary.updatedAt)}>
          {summary.author ? (
            <Actor login={summary.author} avatars={detail?.avatars} size={18} />
          ) : null}
          {summary.author && dateLabel(summary.updatedAt) ? <span aria-hidden>·</span> : null}
          <span>{dateLabel(summary.updatedAt) || (summary.author ? "" : summary.state)}</span>
        </p>
        <div className="pr-branch-line mono">
          <span title={detail?.baseRefName}>{detail?.baseRefName ?? "base"}</span>
          <span>←</span>
          <span title={summary.headRefName}>{summary.headRefName ?? "head"}</span>
          {detail ? (
            <span className="pr-diff-stat">
              {detail.changedFiles} {detail.changedFiles === 1 ? "file" : "files"}{" "}
              <i className="pr-add">+{detail.additions}</i>{" "}
              <b className="pr-del">−{detail.deletions}</b>
            </span>
          ) : null}
        </div>
        {mergeNote ? <p className="pr-merge-note">{mergeNote}</p> : null}
        {ask.merge || ask.ready || changing ? (
          <div className="pr-stack-actions pr-own-actions">
            {ask.ready ? <button className="chip" type="button" disabled={Boolean(changing)} onClick={ask.ready}><GitPullRequestIcon size={13} />Ready for review…</button> : null}
            {ask.merge ? <button className="chip" type="button" disabled={Boolean(changing)} onClick={ask.merge}><GitMergeIcon size={13} />Merge…</button> : null}
            {changing ? <span className="faint" role="status">{changing}</span> : null}
          </div>
        ) : null}
        {membership && !layered ? <p className="pr-stack-kicker faint">{stackPosition}</p> : null}
        {stack && layered ? (
          <div className="pr-stack">
            <details className="pr-stack-fold">
            <summary>{stackPosition}</summary>
            <ol className="pr-stack-layers">
              {[...stack.layers].reverse().map((layer) => {
                const current = layer.number === summary.number;
                const label = layer.title ?? layer.headBranch;
                return (
                  <li key={layer.number}>
                    <button
                      type="button"
                      className={current ? "pr-stack-layer is-current" : "pr-stack-layer"}
                      aria-current={current ? "page" : undefined}
                      disabled={current || !onSelectLayer}
                      onClick={() => onSelectLayer?.(layer.number)}
                    >
                      <span className="panel-pr-number">#{layer.number}</span>
                      <span className="truncate">{label}</span>
                      {layer.isDraft ? <span className="panel-pr-checks draft">Draft</span> : null}
                      {layer.state.toLowerCase() !== "open" ? (
                        <span className="faint">{layer.state.toLowerCase()}</span>
                      ) : null}
                    </button>
                  </li>
                );
              })}
            </ol>
            <p className="faint">The stack base is at the bottom. Merge includes this pull request and every open layer below it.</p>
            </details>
            {canMergeStack || canRebaseStack ? (
              <div className="pr-stack-actions">
                {canMergeStack && mergeAction && stack ? (
                  <button
                    className="chip"
                    type="button"
                    disabled={stackBusy}
                    title={mergePrompt(stack, summary.number)}
                    onClick={() => onMergeStack?.(mergeAction)}
                  >
                    {stackBusy ? "Working…" : "Merge stack"}
                  </button>
                ) : null}
                {canRebaseStack && rebaseAction && stack ? (
                  <button
                    className="chip"
                    type="button"
                    disabled={stackBusy}
                    title={rebasePrompt(stack)}
                    onClick={() => onRebaseStack?.(rebaseAction)}
                  >
                    Rebase stack
                  </button>
                ) : null}
              </div>
            ) : null}
          </div>
        ) : null}
      </div>

      <div className="pr-tabrow">
        <div className="pr-tabs" role="tablist" aria-label="Pull request detail">
          {(["summary", "timeline", "code"] as const).map((value) => (
            <button
              type="button"
              role="tab"
              id={`pr-tab-${value}`}
              aria-selected={tab === value}
              aria-controls={`pr-panel-${value}`}
              className={tab === value ? "active" : ""}
              key={value}
              onClick={() => setTab(value)}
            >
              {TAB_LABELS[value]}
            </button>
          ))}
        </div>
        {detail ? <ChecksBadge checks={detail.checkRuns} /> : null}
      </div>

      {loading && !detail ? <p className="faint pr-loading">Loading pull request…</p> : null}
      {error ? <p className="notice" role="alert">{error}{detail ? " Showing the last successful result." : ""}</p> : null}
      {!loading && !detail && !error ? (
        <p className="notice">GitHub did not return details for this pull request.</p>
      ) : null}

      {detail && tab === "summary" ? (
        <div className="pr-summary" role="tabpanel" id="pr-panel-summary" aria-labelledby="pr-tab-summary">
          <div className="pr-meta-grid">
            <div>
              <span>Reviewers</span>
              <ActorPills values={detail.reviewers} avatars={detail.avatars} empty="None yet" />
            </div>
            <div>
              <span>Labels</span>
              <LabelPills values={detail.labels} empty="None" />
            </div>
            <div>
              <span>Review</span>
              <b>{detail.reviewDecision ? reviewStateLabel(detail.reviewDecision) : "Not decided"}</b>
            </div>
          </div>

          <section className="pr-accordion-section">
            <button
              type="button"
              className="pr-accordion-header"
              onClick={() => setDescriptionOpen((v) => !v)}
              aria-expanded={descriptionOpen}
            >
              <span className="pr-accordion-caret">
                {descriptionOpen ? <ChevronDownIcon size={14} /> : <ChevronRightIcon size={14} />}
              </span>
              <h4>Description</h4>
            </button>
            {descriptionOpen && (
              <div className="pr-accordion-content">
                {detail.body.trim() ? (
                  <MessageBody content={detail.body} githubBaseUrl={summary.url} />
                ) : (
                  <p className="faint">No description provided.</p>
                )}
              </div>
            )}
          </section>

          {detail.checkRuns.length ? <section className="pr-accordion-section">
            <button
              type="button"
              className="pr-accordion-header"
              onClick={() => setChecksOpen((v) => !v)}
              aria-expanded={checksOpen}
            >
              <span className="pr-accordion-caret">
                {checksOpen ? <ChevronDownIcon size={14} /> : <ChevronRightIcon size={14} />}
              </span>
              <h4>Checks</h4>
              {/* A count, the way Comments below it does: the pass tally is
                  already stated beside the tabs. */}
              <span className="faint pr-accordion-badge">{detail.checkRuns.length}</span>
            </button>
            {checksOpen && (
              <div className="pr-accordion-content">
                <PullRequestChecks checks={detail.checkRuns} onOpenUrl={onOpenUrl} />
                {ask.rerun ? <button className="chip pr-rerun" type="button" disabled={Boolean(changing)} onClick={ask.rerun}><RefreshIcon size={13} />Run failed checks again…</button> : null}
              </div>
            )}
          </section> : null}

          <section className="pr-accordion-section">
            <div className="pr-section-heading">
            <button
              type="button"
              className="pr-accordion-header"
              onClick={() => setCommentsOpen((v) => !v)}
              aria-expanded={commentsOpen}
            >
              <span className="pr-accordion-caret">
                {commentsOpen ? <ChevronDownIcon size={14} /> : <ChevronRightIcon size={14} />}
              </span>
              <h4>Comments</h4>
              <span className="faint pr-accordion-badge">
                {detail.activity.length}
              </span>
            </button>
            <button type="button" className="pr-sort-button" aria-pressed={newestFirst} onClick={() => setNewestFirst((value) => !value)}>{newestFirst ? "Newest first" : "Oldest first"}</button>
            </div>
            {commentsOpen && (
              <div className="pr-accordion-content">
                {detail.activity.length === 0 ? (
                  <p className="faint">No comments on this pull request yet.</p>
                ) : (
                  <div className="pr-comments-list">
                    {shownComments.map((act) => <PullRequestComment key={`${act.kind}-${act.id}`} activity={act} avatars={detail.avatars} baseUrl={summary.url} onOpenUrl={onOpenUrl} />)}
                  </div>
                )}
              </div>
            )}
          </section>

        </div>
      ) : null}

      {detail && tab === "timeline" ? (
        <div className="pr-timeline" role="tabpanel" id="pr-panel-timeline" aria-labelledby="pr-tab-timeline">
          <div className="pr-toolbar">
            <span className="faint">
                {detail.activity.length} {detail.activity.length === 1 ? "comment" : "comments"} · {detail.commits.length} {detail.commits.length === 1 ? "commit" : "commits"}
            </span>
            <button
              type="button"
              className="pr-sort-button"
              aria-pressed={newestFirst}
              onClick={() => setNewestFirst((value) => !value)}
            >
              {newestFirst ? "Newest first" : "Oldest first"}
            </button>
          </div>
          <PullRequestTimeline detail={detail} newestFirst={newestFirst} onOpenUrl={onOpenUrl} onSelectCommit={(oid) => { setTab("code"); void selectCommit(oid); }} />
        </div>
      ) : null}

      {detail && tab === "code" ? (
        <div className="pr-code" role="tabpanel" id="pr-panel-code" aria-labelledby="pr-tab-code">
          <div className="pr-toolbar pr-code-toolbar">
            <div className="pr-code-toolbar-left">
              <select aria-label="Commit to review" className="pr-commit-select" value={selectedCommit} onChange={(event) => void selectCommit(event.target.value)}>
                <option value="">All commits</option>
                {[...detail.commits].reverse().map((commit) => (
                  <option key={commit.oid} value={commit.oid}>{commit.oid.slice(0, 7)} · {commit.title}</option>
                ))}
              </select>
              {!commitLoading && !commitError && diffStats ? <span className="faint">
                {diffStats.changedFiles} {diffStats.changedFiles === 1 ? "file" : "files"} <i className="pr-add">+{diffStats.additions}</i>{" "}
                <b className="pr-del">−{diffStats.deletions}</b>
              </span> : null}
            </div>
            <div className="pr-code-toolbar-right">
              <div className="pr-view-toggle" role="group" aria-label="Diff layout">
                <button type="button" aria-pressed={!split} onClick={() => setSplit(false)}>Unified</button>
                <button type="button" aria-pressed={split} onClick={() => setSplit(true)}>Split</button>
              </div>
              <button type="button" className="pr-wrap-toggle" aria-pressed={wrap} onClick={() => setWrap((value) => !value)} title="Wrap long lines to fit the panel">Wrap lines</button>
            </div>
          </div>

          {selectedCommit ? <p className="faint">Viewing this commit's changes. Choose All commits to comment on lines.</p> : null}
          {commitLoading ? <p className="faint" role="status">Loading commit diff…</p> : null}
          {commitError ? <div className="notice" role="alert">{commitError} <button className="chip" type="button" onClick={() => void selectCommit(selectedCommit)}>Retry diff</button></div> : null}

          {diffFiles.length > 0 ? (
            <PagedFileDiffs key={selectedCommit || "all"} files={diffFiles} split={split} wrap={wrap} onAddComment={selectedCommit ? undefined : (file, line, side) => { const place = diffPlace(file, line, side); if (place) startReviewDraft(notesKey, place); }}
              lineNote={selectedCommit ? undefined : noteUnder} viewed={selectedCommit ? undefined : viewed} />
          ) : shownDiff.trim() ? (
            <DiffView text={shownDiff} />
          ) : !commitLoading && !commitError ? (
            <div className="pr-nodiff">
              <p className="notice">
                {selectedCommit ? "This commit has no text diff." : detail.diffUnavailable ?? "GitHub returned no diff for this pull request."}
              </p>
              {!selectedCommit && detail.files.length > 0 ? (
                <>
                  <p className="faint">
                    Showing {detail.files.length} of {detail.changedFiles} changed files.
                  </p>
                  <div className="pr-file-list">
                    {detail.files.map((file) => (
                      <div key={file.path}>
                        <span className="mono pr-file-path" title={file.path}>
                          <span className="pr-file-dir">{dirOf(file.path)}</span>
                          <span className="pr-file-name">{nameOf(file.path)}</span>
                        </span>
                        <span className="pr-diff-stat">
                          {file.additions ? <i>+{file.additions}</i> : null} {file.deletions ? <b>−{file.deletions}</b> : null}
                        </span>
                      </div>
                    ))}
                  </div>
                </>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}

      {detail ? <PullRequestReview key={summary.url} url={summary.url} number={summary.number} detail={detail} files={allFiles} confirm={confirm}
        onPost={onPostReview} onUse={onSteerAgent} onRefresh={onRefresh} onNotice={showToast} /> : null}
    </section>
  );
}
