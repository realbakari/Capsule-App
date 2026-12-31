import { useOpened } from "../../lib/opened";
import { Fragment, useEffect, useState, type ReactNode } from "react";
import { answerBeforeSignOff, ENDED_RUN_STATUSES, type ChatMessage, type Run, type RunTask } from "@capsule/shared";
import type { TranscriptRow } from "../../lib/turn-timeline";
import type { UnreadSteps } from "../../lib/turn-events";
import { formatFullStamp } from "../../lib/display-prefs";
import { formatDuration } from "../../lib/turns";
import { stepSummary } from "../../lib/live-status";
import { ChevronRightIcon } from "../shell/icons";
import { InlineActivity } from "./InlineActivity";
import { WorkNoteRow } from "./WorkNoteRow";
import { TurnPlan } from "./TurnPlan";

interface Props {
  rows: TranscriptRow[];
  run?: Run;
  stopping?: boolean;
  /** The step the live line is telling, so it is not listed twice. */
  current?: string;
  partial?: boolean;
  /** An earlier turn whose steps have not been read; opening its work reads them. */
  unread?: UnreadSteps;
  /** Reads the steps before the ones listed, when `partial`. */
  earlierSteps?: UnreadSteps;
  /** The run's last reported plan; shown once the turn has settled. */
  plan?: readonly RunTask[];
  /** The turn's checks, kept at the foot of the folded work. */
  details?: ReactNode;
  onOpenFile?: (path: string, root?: string) => void;
  /** The message find has selected; the fold opens when that message is inside it. */
  reveal?: string;
  /** `aside` is a note the agent wrote on the way, not its answer. */
  children: (message: ChatMessage, aside: boolean) => ReactNode;
}

function workLabel(run: Run | undefined, elapsed: number): string {
  const duration = Number.isFinite(elapsed) && elapsed >= 0 ? formatDuration(elapsed) : undefined;
  const stoppedByYou = run?.status === "cancelled" && !run.error?.startsWith("Interrupted");
  if (stoppedByYou) return duration ? `You stopped after ${duration}` : "You stopped this turn";
  if (run?.status === "cancelled") return duration ? `Interrupted after ${duration}` : "Interrupted";
  if (run?.status === "failed" || run?.status === "blocked") return duration ? `Failed after ${duration}` : "Failed";
  return duration ? `Worked for ${duration}` : "Worked";
}

/**
 * Live work stays in order, one line for each stretch between messages. Once a turn settles, everything between the
 * prompt and the answer folds under one row: tool calls and the progress
 * notes the agent wrote along the way. Only the answer stays open.
 */
export function TurnTranscript({ rows, run, stopping, current, partial, unread, earlierSteps, plan, details, onOpenFile, reveal, children }: Props) {
  const [expanded, setExpanded] = useOpened(run && ENDED_RUN_STATUSES.has(run.status) ? `turn:${run.id}` : undefined);
  // Once opened, the fold stays mounted while closed, so what was opened inside it stays open.
  const [visited, setVisited] = useState(expanded);
  const [revealed, setRevealed] = useState<string>();
  const wanted = expanded && unread?.state === "unread";
  // Once per opened turn; `unread` is new each render.
  useEffect(() => { if (wanted) unread?.load(); }, [wanted, run?.id]);
  // Read and found empty: the row the person opened stays, and says so.
  const [asked, setAsked] = useState(false);
  if (wanted && !asked) setAsked(true);
  const settled = !run || ENDED_RUN_STATUSES.has(run.status);
  const finalIndex = rows.reduce((last, row, index) => row.kind === "message" && row.message.role === "assistant" ? index : last, -1);
  const replies = rows.flatMap((row) => row.kind === "message" && row.message.role === "assistant" ? [row.message] : []);
  const answer = replies.at(-1), answered = answerBeforeSignOff(replies.slice(0, -1), answer);
  const renderRow = (row: TranscriptRow, alone = false) => <Fragment key={row.id}>{row.kind === "message"
    ? children(row.message, row.message.role === "assistant" && (!settled || row !== rows[finalIndex] && row.message !== answered))
    : row.kind === "note" ? <WorkNoteRow note={row.note} rowKey={`${run?.id ?? ""}:${row.id}`} />
      : run && <InlineActivity tools={row.tools} thoughts={row.thoughts} startOpen={alone} run={run} stopping={stopping} current={current}
        onOpenFile={onOpenFile ? (path) => onOpenFile(path, run.workingDirectory) : undefined} />}</Fragment>;
  const promptEnd = rows[0]?.kind === "message" && rows[0].message.role === "user" ? 1 : 0;
  // A turn that was stopped, or ended without a reply, folds what it did as well. A failure keeps its log in view.
  const unanswered = finalIndex < 0 && (run?.status === "cancelled" || run?.status === "completed") && rows.slice(promptEnd).every((row) => row.kind !== "message");
  const between = unanswered ? rows.slice(promptEnd) : finalIndex < 0 ? [] : rows.slice(promptEnd, finalIndex);
  // A compaction changes what the agent remembers, so it stays in view rather than inside the fold.
  // Neither is a message the person sent along the way: what they said is never the agent's work.
  const staysInView = (row: TranscriptRow) => row.kind === "message" ? row.message.role === "user" || row.message === answered : row.kind === "note" && row.note.kind === "compaction";
  // Tools can settle after the final text arrives, particularly on Stop.
  // Keep those events in the same disclosure without burying a later prompt.
  const tail = rows.slice(finalIndex + 1);
  const foldTail = finalIndex >= 0 && tail.every(row => row.kind === "activity");
  const work = between.filter((row) => !staysInView(row));
  if (foldTail) work.push(...tail);
  if (reveal !== revealed) {
    setRevealed(reveal);
    if (work.some((row) => row.kind === "message" && row.message.id === reveal)) { setVisited(true); setExpanded(true); }
  }
  const earlier = partial && (earlierSteps
    ? <p className="faint" role={earlierSteps.state === "error" ? "alert" : undefined}>{earlierSteps.state === "error" ? `Couldn’t load the earlier steps. ${earlierSteps.detail ?? ""} ` : "Showing the latest steps. "}
      <button type="button" className="chip" disabled={earlierSteps.state === "loading"} onClick={earlierSteps.load}>{earlierSteps.state === "loading" ? "Loading earlier steps…" : earlierSteps.state === "error" ? "Retry" : "Show earlier steps"}</button></p>
    : <p className="faint">Showing recent activity.{run?.status === "failed" || run?.status === "blocked" ? " Turn details below have the rest." : ""}</p>);
  const planCard = settled && plan?.length ? <TurnPlan tasks={plan} runId={run?.id} /> : null;
  const foldable = Boolean(run) && (finalIndex >= 0 || unanswered) && (Boolean(unread) || asked);
  const folds = settled && (work.length > 0 || foldable);
  const prompt = rows[0]?.kind === "message" ? rows[0].message : undefined;
  const startedAt = run?.createdAt ?? prompt?.createdAt ?? "";
  const endedAt = run?.completedAt ?? answer?.createdAt ?? "";
  const steps = stepSummary(work.flatMap((row) => row.kind === "activity" ? row.tools : []), partial);
  const elapsed = Date.parse(endedAt) - Date.parse(startedAt);
  // One order for both, so that a turn that ends keeps its rows, and what was selected in them.
  return <>
    {!folds && earlier}
    {rows.slice(0, promptEnd).map((row) => renderRow(row))}
    {planCard}
    {folds && <section className="turn-work">
      <button type="button" className="turn-work-toggle"
        title={endedAt && Number.isFinite(Date.parse(endedAt)) ? formatFullStamp(endedAt) : undefined}
        aria-expanded={expanded} onClick={() => { setVisited(true); setExpanded((value) => !value); }}>
        <span>{workLabel(run, elapsed)}{steps ? ` · ${steps}` : ""}</span>
        <ChevronRightIcon size={13} className={expanded ? "open" : ""} aria-hidden />
      </button>
      {visited && <div className="turn-work-body" hidden={!expanded}>
        {earlier}{work.map((row) => renderRow(row, work.length === 1))}
        {unread?.state === "error" ? <p className="faint" role="alert">Couldn’t load what the agent did. {unread.detail} <button type="button" className="chip" onClick={unread.load}>Retry</button></p>
          : unread ? <p className="faint" role="status">Loading what the agent did…</p>
            : work.length === 0 && <p className="faint">No steps were recorded for this turn.</p>}
        {details}
      </div>}
    </section>}
    {(folds ? [...between.filter(staysInView), ...(finalIndex < 0 ? [] : rows.slice(finalIndex, foldTail ? finalIndex + 1 : undefined))] : rows.slice(promptEnd)).map((row) => renderRow(row))}
  </>;
}
