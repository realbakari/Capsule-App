import { formatFullStamp, formatStamp } from "../../lib/display-prefs";
import { Fragment, memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ChatMessage, Run } from "@capsule/shared";
import { openedRows, useOpened } from "../../lib/opened";
import { useTurnEvents } from "../../lib/turn-events";
import { requestsFor, threadEnd, waitingBelow, type ThreadEnd } from "../../lib/thread-waiting";
import { changedFiles } from "../../lib/discard";
import { harnessDisplayName } from "../../lib/harness";
import { useMarkThreadViewed } from "../../lib/thread-triage";
import { Quotes } from "./Quotes";
import { addToMessage, QuoteSelection, useWrittenCopy } from "./QuoteSelection";
import { plainText } from "../../lib/spoken-text";
import { askToRead, canReadAloud, readAloud, stopReading, useReading } from "../../lib/read-aloud";
import { dayBreaks, dayLabel } from "../../lib/day-dividers";
import { isHarnessId, delegatedTasks, type DelegatedTask } from "@capsule/shared";
import { quietMinutes, workingAgents, stepUnderWay } from "../../lib/live-status";
import { AlertTriangleIcon, ChevronDownIcon, ChevronRightIcon, CpuIcon, DiffIcon, FileIcon, GoalIcon, HistoryIcon, SparkIcon, TerminalIcon, UsersIcon, VolumeIcon, XIcon } from "../shell/icons";
import { RunElapsed } from "./RunElapsed";
import { ThreadFind } from "./ThreadFind";
import type { FindMatch } from "./thread-find";
import { PromptJump } from "./PromptJump";
import { hasToolDetails, ToolBody, toolRowKey } from "./InlineActivity";
import { TurnMinimap } from "./TurnMinimap";
import { asDraft, goalCommand, ownWords, quotePart, readFindings, readQuotes, readWake, conversationTooLong, detectUsageLimit, formatResetTime, tasksFromRunEvents } from "@capsule/shared";
import { useWorkspace } from "../../lib/workspace";
import { BackgroundWork } from "./BackgroundWork";
import { useScopedState } from "../../lib/scoped-state";
import { formatUserError } from "../../lib/errors";
import { ViewErrorBoundary } from "../shell/ErrorBoundary";
import { Composer } from "./Composer";
import { ArchivedBar } from "../threads/ArchivedBar";
import { PersistentTerminals } from "../terminal/TerminalDock";
import {
  formatDuration,
  reconcileTurns,
  turnsFromMessages,
  type Turn,
} from "../../lib/turns";
import { RunSummary } from "./RunSummary";
import { runActivityLabel } from "@capsule/shared";
import { summariseWork, extractTouchedFiles, startingAgent } from "../../lib/activity";
import { outcomesByTurn } from "../../lib/turn-outcomes";
import { stoppedEarly, threadFeedback } from "../../lib/thread-error";
import { latestTurn, promptExcerpt } from "../../lib/review-scope";
import { composerPageDirection, glideScroll, PAGE_OVERLAP_PX, shouldFollowLatest } from "../../lib/composer-rest";
import { ApprovalCards } from "./ApprovalCards";
import { ShelfNote } from "../triage/ShelfNote";
import { copyText } from "../share/copy-text";
import { ThreadAnnouncer } from "./ThreadAnnouncer";
import { TurnOutcome } from "./TurnOutcome";
import { TurnReviewLine } from "../review/TurnReviewLine";
import { TurnVerification } from "./TurnVerification";
import { LongPrompt } from "./LongPrompt";
import { CompactionDivider, isCompactionTurn } from "./CompactionDivider";
import { PlanHandoff } from "./PlanHandoff";
import { useHandoff } from "../handoff/Handoff";
import { SideChatWatch } from "../side-chat/use-side-chat";
import { ThreadOrigin } from "../import/ThreadOrigin";
import { EmptyThreadFolder } from "./EmptyThreadFolder";
import { FirstPrompts } from "../onboarding/FirstPrompts";
import { needsSignIn } from "./sign-in-failure";
import { TurnFilesCard } from "./TurnFilesCard";
import { LiveReply } from "./LiveReply";
import { AgentPage } from "./AgentPage";
import { MessageBody } from "./MessageBody";
import { replyProgress, useWriting } from "../../lib/reply-progress";
import { MessageAttachments } from "./MessageAttachments";
import { VirtualTurns } from "./VirtualTurns";
import { CopyButton } from "./CopyButton";
import { toolLabel, toolObservationState, turnTranscript, waitingNotice, type ToolObservation } from "../../lib/turn-timeline";
import { TurnTranscript } from "./TurnTranscript";
import { TurnPlan } from "./TurnPlan";
import { TurnPictures } from "./TurnPictures";
import { useBranching } from "./branching/use-branching";
import { TurnMenu, type TurnAction } from "./branching/TurnMenu";
import { RestoreDialog, type RestoreTarget } from "./branching/RestoreDialog";
import { RedoBanner } from "./branching/RedoBanner";
import { BranchSwitcher } from "./branching/BranchSwitcher";
import "./branching/branching.css";
import { TrustNotice } from "../customization/TrustNotice";
import { ConversationBackdrop } from "../appearance/ConversationBackdrop";

/*
 * One message. Memoized because a streamed frame appends a message rather
 * than editing one: without this, every row in the thread re-rendered on
 * every frame.
 */
const MessageRow = memo(function MessageRow({
  message,
  aside,
  isNew,
  onOpenAttachment,
  onContinue,
  onRewind,
  onTurnAction,
  onQuote,
  onChoose,
  onNotice,
  loadText,
}: {
  message: ChatMessage;
  /** A note on the way to the answer. Work follows it closely, so its menu stands in the margin and never over that work. */
  aside?: boolean;
  isNew: boolean;
  onOpenAttachment: (path: string) => void;
  /** Start a fresh conversation with this prompt as the draft. */
  onContinue?: (content: string) => void;
  /** Remove this prompt and everything after it, putting the prompt back in the composer. */
  onRewind?: (message: ChatMessage) => void;
  /** Fork from or restore to this message's turn. Absent where the thread is read-only. */
  onTurnAction?: (message: ChatMessage, action: TurnAction) => void;
  /** Put the whole reply in the message as a quote. Absent where nothing can be sent. */
  onQuote?: (content: string) => void;
  /** Answer with one of the options the reply offers. Absent where nothing can be sent. */
  onChoose?: (name: string) => void;
  onNotice: (text: string) => void;
  /** Reads all of a message this conversation holds only the start of. */
  loadText: (messageId: string) => Promise<string>;
}) {
  const [whole, setWhole] = useState<string>();
  const [loading, setLoading] = useState(false);
  /* Asked for once, it is there again after its turn has been scrolled away and back. */
  const [wantWhole, setWantWhole] = useOpened(`whole:${message.id}`);
  const shown = whole ?? message.content;
  const cut = Boolean(message.contentTruncated) && whole === undefined;
  /* What acts on the message acts on all of it, whatever part is on screen. */
  const withText = (use: (text: string) => unknown, failed: string) => {
    if (!cut) return use(shown);
    return loadText(message.id).then(use).catch(() => onNotice(failed));
  };
  const showAll = () => {
    setLoading(true);
    setWantWhole(true);
    void loadText(message.id).then(setWhole).catch(() => { setWantWhole(false); onNotice("Couldn’t load the rest of this message. Try again."); }).finally(() => setLoading(false));
  };
  // Only on mount; after that the person's click loads it.
  useEffect(() => { if (wantWhole && cut) showAll(); }, []);
  const reading = useReading(message.id);
  /* Teammates or a reviewer wrote this turn, so it must not read as the person's own words. */
  const board = message.role === "user" ? readWake(shown) ?? readFindings(shown) : undefined;
  const typed = message.role === "user" && !board ? readQuotes(shown) : undefined;
  const command = typed && goalCommand(typed.text);
  const goal = command?.type === "set" || command?.type === "resume" ? command : undefined;
  const reply = message.role === "assistant" && message.content ? {
    copy: aside ? () => void Promise.resolve(withText(copyText, "Couldn’t copy the message.")).catch(() => onNotice("Couldn’t copy the message.")) : undefined,
    quote: onQuote ? () => void withText(onQuote, "Couldn’t quote the reply. Try again.") : undefined,
    copyPlain: () => void Promise.resolve(withText((text) => copyText(plainText(text)), "Couldn’t copy the reply.")).catch(() => onNotice("Couldn’t copy the reply.")),
    read: canReadAloud() ? () => { if (reading) { stopReading(); return; } const wanted = askToRead(); void withText(async (text) => { const problem = wanted() ? await readAloud(message.id, text) : undefined; if (problem) onNotice(problem); }, "Couldn’t load the reply to read it. Try again."); } : undefined,
    reading,
  } : undefined;
  return (
    <div className={`msg ${message.role}${aside ? " aside" : ""}${isNew ? " motion-enter-conversation" : ""}`} data-message-id={message.id}>
      <h2 className="sr-only">
        {message.role === "user" ? (message.kind === "steer" ? "You, steering" : board ? `From ${board.from}` : "You") : "Agent"}
      </h2>
      {typed ? <Quotes quotes={typed.quotes} messageId={message.id} /> : null}
      {message.content && typed?.text !== "" ? message.role === "user"
        ? <LongPrompt messageId={message.id}>{goal
          ? <div className="goal-prompt"><span className="goal-prompt-label"><GoalIcon size={13} aria-hidden />{goal.type === "set" ? "Goal" : "Resumed the goal"}</span>{goal.type === "set" ? <MessageBody content={goal.objective} threadImages asTyped /> : null}</div>
          : board ? <div className="goal-prompt"><span className="goal-prompt-label"><UsersIcon size={13} aria-hidden />From {board.from}</span><MessageBody content={board.text} threadImages /></div>
          : <MessageBody content={typed!.text} threadImages asTyped />}</LongPrompt>
        : <MessageBody content={shown} threadImages onChoose={onChoose} /> : null}
      {cut ? <p className="faint">This message is long, so only the start is shown. <button type="button" className="chip" disabled={loading} onClick={showAll}>{loading ? "Loading…" : "Show all"}</button></p> : null}
      <MessageAttachments message={message} onOpen={onOpenAttachment} />
      {/* Visual alignment carries authorship; the heading exposes it to
          assistive navigation. The time and actions follow the message, so
          the content leads and the chrome reads as a caption. */}
      <div className="who">
        {message.kind === "steer" && <span className="tag">Joined the running turn</span>}
        {!aside && <time className="when" dateTime={message.createdAt} title={formatFullStamp(message.createdAt)}>{formatStamp(message.createdAt)}</time>}
        <span className="msg-actions">
          {!aside && <CopyButton text={shown} load={cut ? () => loadText(message.id) : undefined} />}
          {message.role === "user" && message.kind !== "steer" && onRewind && !message.id.startsWith("local-") ? (
            <button type="button" className="icon-btn" title="Edit from here" aria-label="Edit from here" onClick={() => onRewind(message)}>
              <HistoryIcon size={13} />
            </button>
          ) : null}
          {message.kind !== "steer" && <TurnMenu reply={reply} title={aside ? `Turn actions · ${formatStamp(message.createdAt)}` : undefined}
            onAction={message.runId && onTurnAction && !message.id.startsWith("local-") ? (action) => onTurnAction(message, action) : undefined}
            onContinue={message.role === "user" && message.content && onContinue ? () => void withText(onContinue, "Couldn’t load this message. Try again.") : undefined} />}
        </span>
        {reading && <button type="button" className="chip msg-reading" onClick={stopReading}><VolumeIcon size={12} />Stop reading</button>}
      </div>
    </div>
  );
});

/** How long Stop may go unanswered before the line offers to force it. */
const STOP_UNANSWERED_MS = 8_000;

/* What Force stop can do, by who owns the agent's process. */
const FORCE_STOP = {
  direct: { label: "Force stop", detail: "Force stop ends the agent’s process." },
  gateway: { label: "Force stop", detail: "Force stop closes the agent’s session on the Gateway." },
  none: { label: "Stop waiting", detail: "The Gateway runs this agent, so Capsule can’t end it from here." },
} as const;

/** One live line at the end of the work: what is happening now, and for how long. The composer owns context usage. */
function TurnStatusLine({
  run,
  agentName,
  activity,
  tool,
  stopping,
  lastEventAt,
  helpers = [],
  waiting,
  onOpenFile,
}: {
  run: Run;
  agentName: string;
  activity?: string;
  /** The step under way, which opens here to show what it was given and has printed. */
  tool?: ToolObservation;
  onOpenFile?: (path: string) => void;
  stopping?: boolean;
  /** When this turn last reported anything. */
  lastEventAt?: string;
  /** Subagents still working for this turn. */
  helpers?: readonly DelegatedTask[];
  /** Why the agent is waiting, when it said so. */
  waiting?: string;
}) {
  // The agent's own most recent step when there is one; otherwise the honest
  // answer, which is that nothing has come back yet.
  const { pendingApproval, session, forceStopRun, openInspector } = useWorkspace();
  const asking = Boolean(pendingApproval?.runId === run.id && pendingApproval.details?.questions?.length);
  /* Stop is pending on this device only where it was pressed, which is also where Force stop is allowed. */
  const [unanswered, setUnanswered] = useState(false);
  const [forcing, setForcing] = useState(false);
  useEffect(() => {
    setUnanswered(false);
    if (!stopping) return;
    const timer = window.setTimeout(() => setUnanswered(true), STOP_UNANSWERED_MS);
    return () => window.clearTimeout(timer);
  }, [stopping, run.id]);
  const writing = useWriting(run.sessionId, run.id);
  const stuck = Boolean(stopping && unanswered);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 15_000);
    return () => window.clearInterval(timer);
  }, []);
  // Text is news too: an agent writing a long answer is not quiet.
  const textAt = replyProgress.heardAt(run.sessionId);
  /* Long silence is normal for a build or a hard problem, so this states it and leaves the judgement to the person. */
  const quiet = run.status === "running" && !stopping && !asking && !waiting ? quietMinutes([lastEventAt ?? run.createdAt, textAt ? new Date(textAt).toISOString() : ""].sort().at(-1), now) : undefined;
  const key = session?.id === run.sessionId ? session.openclawSessionKey : undefined;
  const force = FORCE_STOP[key?.startsWith("direct:") ? "direct" : key && session?.harnessId ? "gateway" : "none"];
  const [open, setOpen] = useOpened(tool && toolRowKey(run, tool), false);
  const opens = Boolean(tool && !stopping && !waiting && hasToolDetails(tool));
  const label = stuck ? "Not responding to Stop" : stopping ? "Stopping" : asking || run.status === "approval_required" ? runActivityLabel(run, false, asking)
    : waiting ? waiting : tool ? toolLabel(tool) : writing ? "Writing" : helpers.length ? `Waiting for ${helpers.length === 1 ? "a subagent" : `${helpers.length} subagents`}` : activity?.trim() || `Waiting for ${agentName}`;
  const line = <>
    <span className="turn-status-pulse" aria-hidden />
    <span className={stuck ? "turn-status-state turn-status-stuck" : "turn-status-state"} title={label}>{label}</span>
    {run.createdAt && run.status !== "approval_required" && <RunElapsed startedAt={run.createdAt} />}
  </>;
  return <>
    <div className="turn-status" role={stuck ? "alert" : undefined}>
      {opens ? <button type="button" className="turn-status-step" aria-expanded={open} onClick={() => setOpen((value) => !value)}>{line}<ChevronRightIcon size={12} className={open ? "open" : ""} aria-hidden /></button>
        : <span className="turn-status-step">{line}</span>}
      {stuck && <span className="turn-status-note">{force.detail}</span>}
      {quiet !== undefined && <span className="turn-status-note">quiet for {quiet}m</span>}
      {stuck && <button type="button" className="chip" disabled={forcing}
        onClick={() => { setForcing(true); void forceStopRun(run.id).finally(() => setForcing(false)); }}>
        {forcing ? "Stopping…" : force.label}
      </button>}
    </div>
    {opens && open && <ToolBody tool={tool!} runId={run.id} root={run.workingDirectory} onOpenFile={onOpenFile} />}
    {helpers.length > 0 && !stopping && <ul className="turn-status-agents" aria-label={`${helpers.length} ${helpers.length === 1 ? "subagent" : "subagents"} working`}>
      {helpers.slice(0, 4).map((task) => <li key={task.id}><button type="button" title={`Show in Subagents: ${task.title}`} onClick={() => openInspector("agents")}>
        <CpuIcon size={14} aria-hidden />
        <b>{task.title}</b>
        {task.step && <span>{task.step}</span>}
        {task.startedAt && <RunElapsed startedAt={task.startedAt} />}
      </button></li>)}
      {helpers.length > 4 && <li><button type="button" onClick={() => openInspector("agents")}><CpuIcon size={14} aria-hidden /><b>{helpers.length - 4} more</b></button></li>}
    </ul>}
  </>;
}

/**
 * What kind of work a row is, at a glance. The status glyph says whether it
 * finished; this says what it was, so a list of rows can be skimmed without
 * reading every label.
 */
function StepIcon({ id }: { id: string; }) {
  const action = id.startsWith("work:") ? id.slice(5) : id;
  const Icon =
    action === "ran"
      ? TerminalIcon
      : action === "read"
        ? FileIcon
        : action === "changed"
          ? DiffIcon
          : action === "thinking"
            ? SparkIcon
            : undefined;
  if (!Icon) return null;
  return (
    <span className="step-icon" aria-hidden>
      <Icon size={12} />
    </span>
  );
}

export function Conversation() {
  const handoff = useHandoff();
  const {
    project,
    session,
    messages: workspaceMessages,
    git,
    hasOlderMessages,
    loadingOlder,
    harnessStatuses,
    loadOlderMessages,
    hasNewerMessages,
    returnToLatest,
    historyLoad,
    loadSession,
    agents,
    agentId,
    activeRun: workspaceActiveRun,
    harnesses,
    steps,
    events: workspaceEvents,
    pendingApproval,
    pendingApprovals = [],
    api,
    notice,
    ready,
    runs: workspaceRuns,
    setNotice,
    setView,
    openAgents,
    openFile,
    createTask,
    settings,
    openPath,
    terminalOpen,
    setDraft,
    takeBackPrompt,
    threadFind,
    setThreadFind,
    threadFindQuery,
    threadFindMessage,
    promptJump,
    setPromptJump,
    shownMessage,
    pendingResume,
    scheduleResume,
    cancelResume,
    retryPrompt,
    view,
    setTerminalOpen,
    setInspectorOpen,
    setInspectorTab,
    gitDiscard,
    openInspector,
    setConfirm,
    stoppingRunIds,
    setSessionId,
    reloadThread,
    projectSettings,
  } = useWorkspace();
  /* A paired device that can only read, or an archived conversation: write controls are hidden or explain why. */
  const archived = session?.state === "archived";
  const readOnlyViewer = archived || (api.isDesktop === false && api.remoteMode !== "control");
  const branching = useBranching({ withBranches: true });
  /* Restoring files and branching change the conversation, so an archived one offers neither. */
  const canBranch = branching.writable && !archived;
  const [restoreTarget, setRestoreTarget] = useState<RestoreTarget>();
  const [dismissedRedo, setDismissedRedo] = useState<string>();

  // Selection changes before asynchronous history loads finish. Never render
  // a previous repository's outcomes while waiting for the next thread.
  const messages = useMemo(() => workspaceMessages.filter((message) => message.sessionId === session?.id), [workspaceMessages, session?.id]);
  const runs = useMemo(() => workspaceRuns.filter((run) => run.sessionId === session?.id && run.projectId === project?.id), [workspaceRuns, session?.id, project?.id]);
  const events = useMemo(() => {
    const ids = new Set(runs.map((run) => run.id));
    return workspaceEvents.filter((event) => ids.has(event.runId));
  }, [workspaceEvents, runs]);
  const activeRun = workspaceActiveRun?.sessionId === session?.id && workspaceActiveRun?.projectId === project?.id ? workspaceActiveRun : undefined;

  /* The turn names a file from the thread's folder and Git from the repository's, so a project in a subfolder needs the two matched. */
  const discardFile = (filePath: string) => {
    const changed = changedFiles(git?.files ?? [], filePath);
    if (changed.length === 1) gitDiscard(changed[0]!);
    else if (changed.length === 0) setNotice(`Git shows no uncommitted changes in ${filePath}.`);
    else {
      setNotice(`${changed.length} changed files end in ${filePath}. Choose the one to discard in Review.`);
      openInspector("changes");
    }
  };

  /* Every streamed frame rebuilds the turn list. Handing the rows the objects
     from the last render wherever the messages did not move is what lets the
     memoized rows below skip a re-render of the whole thread per frame. */
  const previousTurns = useRef<Turn[]>([]);
  const turns = useMemo(() => {
    const next = reconcileTurns(previousTurns.current, turnsFromMessages(messages));
    previousTurns.current = next;
    return next;
  }, [messages]);
  useMarkThreadViewed(view === "chat");
  /* Where the person left off, read once per opening: marking the thread read
     must not move the line while they are reading below it. */
  const [visit, setVisit] = useState<{ id?: string; mark?: string; openedAt?: string }>({});
  if (session && visit.id !== session.id) setVisit({ id: session.id, mark: session.lastViewedAt, openedAt: new Date().toISOString() });
  const firstNewTurnId = useMemo(() => {
    if (!visit.mark || visit.id !== session?.id) return undefined;
    const index = turns.findIndex((turn) => turn.messages.some((message) => message.role === "assistant" && message.createdAt > visit.mark!));
    // A reply to something sent since opening the thread is not news from while the person was away.
    return index > 0 && turns[index]!.messages[0]!.createdAt <= visit.openedAt! ? turns[index]!.id : undefined;
  }, [session?.id, turns, visit]);
  const days = useMemo(() => dayBreaks(turns.map((turn) => ({ id: turn.id, at: turn.messages[0]?.createdAt }))), [turns]);
  const dayRule = (id: string) => days.has(id) ? <div className="thread-day" role="note"><time dateTime={days.get(id)}>{dayLabel(days.get(id)!)}</time></div> : null;
  const visibleMessageCount = useMemo(() => turns.reduce((count, turn) => count + turn.messages.length, 0), [turns]);
  const historyPending = !ready || Boolean(session && historyLoad?.state === "loading");
  const historyError = session && historyLoad?.state === "error" ? historyLoad.detail : undefined;
  const retryHistory = () => { if (session) void loadSession(session.id).catch(() => { /* History owns its error state. */ }); };
  // Per conversation: an error opened here does not arrive open in the next one.
  const [expandedErrorIn, setExpandedErrorIn] = useState<string>();
  const errorExpanded = Boolean(session) && expandedErrorIn === session?.id;
  const toggleError = () => setExpandedErrorIn(errorExpanded ? undefined : session?.id);
  const turnOutcomes = useMemo(() => outcomesByTurn(turns, runs, session?.id, project?.id), [turns, runs, session?.id, project?.id]);
  /* Settings › reasoning: hidden keeps thoughts out of the work log too. */
  const reasoning = projectSettings?.reasoningSummary;
  const turnEvents = useTurnEvents(session?.id, events, (runId, before) => api.listRunEventPage(runId, before));
  const transcripts = useMemo(() => {
    const currentRuns = activeRun ? [activeRun, ...runs.filter((run) => run.id !== activeRun.id)] : runs;
    const owners = outcomesByTurn(turns, currentRuns, session?.id, project?.id, { includeInFlight: true });
    return new Map(turns.flatMap((turn) => {
      const run = (owners.get(turn.id) ?? []).find((item) => item.id === turn.prompt?.runId)
        ?? owners.get(turn.id)?.[0];
      return run ? [[turn.id, { ...turnTranscript(turn.messages, turnEvents.byRun.get(run.id) ?? [], run, { reasoning, all: turnEvents.asked(run.id) }), run, plan: tasksFromRunEvents(turnEvents.byRun.get(run.id) ?? []) }] as const] : [];
    }));
  }, [turns, runs, activeRun, turnEvents.byRun, session?.id, project?.id, reasoning]);
  const modelNames = harnessStatuses?.[session?.id ?? ""]?.parsed?.models?.availableModels;
  /* Where another agent or model took over. A new agent read what was said, not the first one's steps, so the change is worth seeing later. */
  const takeovers = useMemo(() => {
    const found = new Map<string, string>();
    let last: Run | undefined;
    for (const turn of turns) {
      const run = transcripts.get(turn.id)?.run;
      if (!run) continue;
      if (last && isHarnessId(last.agentId) && isHarnessId(run.agentId)) {
        if (run.agentId !== last.agentId) found.set(turn.id, harnessDisplayName(harnesses, run.agentId, "another agent"));
        else if (run.model !== undefined && last.model !== undefined && run.model !== last.model) found.set(turn.id, run.model ? modelNames?.find((item) => item.modelId === run.model)?.name ?? run.model : "the agent’s own model");
      }
      last = run;
    }
    return found;
  }, [turns, transcripts, harnesses, modelNames]);
  const earlierSteps = (turnId: string) => { const run = transcripts.get(turnId)?.run; return run && turnEvents.earlier(run); };
  const unreadSteps = (turnId: string) => { const run = transcripts.get(turnId)?.run; return run && turnEvents.unread(run, latestRun?.id); };
  const planTasks = useMemo(() => activeRun ? tasksFromRunEvents(workspaceEvents.filter((event) => event.runId === activeRun.id)) : [], [activeRun?.id, workspaceEvents]);
  const activeTurnId = activeRun && [...transcripts].find(([, transcript]) => transcript.run.id === activeRun.id)?.[0];

  /*
   * Where each turn starts in the flat message list, so a row can tell whether
   * it arrived after the thread was opened.
   */
  const messageOffsets = useMemo(() => {
    const offsets = new Map<string, number>();
    let total = 0;
    for (const turn of turns) {
      for (const message of turn.messages) offsets.set(message.id, total++);
    }
    return offsets;
  }, [turns]);
  /* The shell opens where the conversation works: its worktree when it has
     one, the project folder otherwise. */
  const terminalCwd = session?.workingDirectory ?? project?.workingDirectory;

  // In-flight activity may show only this run's evidence. Saved outcomes have
  // their own per-run loader below the originating reply.
  const touchedFiles = useMemo(() => activeRun
    ? extractTouchedFiles(events.filter((event) => event.runId === activeRun.id), terminalCwd).filter((file) => file.action !== "read")
    : [], [events, activeRun?.id, terminalCwd]);

  /*
   * What the turn is doing, right now.
   *
   * A step once there is one. Before that there is a real wait — starting the
   * agent can take seconds — and the lifecycle events carry the only account
   * of it, so the line says "Starting Claude Code" rather than sitting blank
   * with a spinner. Once it has started, the line's own words return.
   */
  const lastEventAt = useMemo(() => activeRun && events.reduce<string | undefined>((latest, event) => event.runId === activeRun.id && (!latest || event.timestamp > latest) ? event.timestamp : latest, undefined), [activeRun?.id, events]);
  const waiting = useMemo(() => activeRun && waitingNotice(activeRun, events), [activeRun?.id, events]);
  const helpers = useMemo(() => activeRun ? workingAgents(delegatedTasks(activeRun, events)) : [], [activeRun, events]);
  /* A counted label such as "Ran 1 command" is about work that has ended, which its own row already says. */
  const lastStep = steps.at(-1);
  const liveActivity = useMemo(() => (lastStep?.id.startsWith("work:") ? "Working" : lastStep?.label) || startingAgent(events, activeRun?.id), [activeRun?.id, events, lastStep?.id, lastStep?.label]);

  // A failed run owns its error; the send rejection is only a fallback until
  // that run arrives. Remember dismissals per attempt, not per error string.
  const [dismissedFailures, setDismissedFailures] = useState<ReadonlySet<string>>(() => new Set());
  const { notice: shownNotice, failure, failureKey } = threadFeedback({ sessionId: session?.id, runs, notice, dismissed: dismissedFailures });
  const latestRun = useMemo(() => latestTurn(runs, session?.id), [runs, session?.id]);
  const limitStop = useMemo(() => {
    if (!failure || !session || latestRun?.status !== "failed") return undefined;
    const limit = detectUsageLimit(latestRun.error);
    return limit.limited ? { runId: latestRun.id, prompt: latestRun.prompt, resetsAt: limit.resetsAt } : undefined;
  }, [failure, latestRun, session]);

  /* Any failed turn can be sent again; a sign-in failure also points to where it is fixed. */
  const failedRun = useMemo(() => {
    if (!failure || !session || limitStop) return undefined;
    if (!latestRun || (latestRun.status !== "failed" && latestRun.status !== "blocked")) return undefined;
    // The message box offers what helps when the conversation is too long; the same message would fail again.
    return { runId: latestRun.id, prompt: conversationTooLong(latestRun.error) ? undefined : latestRun.prompt, signIn: needsSignIn(latestRun.error ?? failure, [latestRun.workingDirectory, session.workingDirectory, project?.workingDirectory]) };
  }, [failure, limitStop, latestRun, session, project?.workingDirectory]);
  const dismissFailure = () => { if (failureKey) setDismissedFailures((current) => new Set(current).add(failureKey)); };

  // Activity names files from the turn's folder, which the system opener would not know.
  openedRows.enter(session?.id);
  const openTurnFile = (path: string) => openFile(path, activeRun?.workingDirectory ?? session?.workingDirectory);
  const openAttachment = useCallback((path: string) => void openPath(path), [openPath]);
  const [focusTurn, setFocusTurn] = useState<{ id: string; nonce: number; flash?: boolean }>();
  // Following belongs to the selected thread. Reading an older turn must not
  // leave the next thread stranded at an unrelated scroll offset.
  const followingScope = useMemo(() => ({ sessionId: session?.id }), [session?.id]);
  const [stick, setStick] = useScopedState(followingScope, true);
  const lastScrollTop = useRef(0);
  /* Going to a turn stops following the latest, or the next layout change pins the view back to the end. */
  const locateMessage = useCallback((messageId: string, flash = false) => {
    const turn = turns.find((item) => item.messages.some((message) => message.id === messageId));
    if (!turn) return;
    // A scroll event still on its way from settling at the end would read as the reader returning there.
    lastScrollTop.current = scroller.current?.scrollTop ?? 0;
    setStick(false);
    setFocusTurn((current) => ({ id: turn.id, nonce: (current?.nonce ?? 0) + 1, flash }));
  }, [setStick, turns]);
  const jumpToPrompt = useCallback((messageId: string) => locateMessage(messageId, true), [locateMessage]);
  /* Another surface asked for a message, once per ask: the turns change as the agent works. */
  const shown = useRef(shownMessage?.nonce);
  useEffect(() => {
    if (!shownMessage || shown.current === shownMessage.nonce) return;
    shown.current = shownMessage.nonce;
    jumpToPrompt(shownMessage.id);
  }, [jumpToPrompt, shownMessage]);
  /* Find's current match: its turn's folded work opens, and an unmounted message is scrolled to so find can highlight it. */
  const [findReveal, setFindReveal] = useState<FindMatch>();
  const revealMatch = useCallback((match: FindMatch | undefined) => {
    setFindReveal(match);
    if (match && !scroller.current?.querySelector(`[data-message-id="${CSS.escape(match.messageId)}"]`)) locateMessage(match.messageId);
  }, [locateMessage]);
  useEffect(() => {
    if (!focusTurn?.flash) return;
    const timer = window.setTimeout(() => setFocusTurn((current) => current === focusTurn ? undefined : current), 1800);
    return () => window.clearTimeout(timer);
  }, [focusTurn]);
  /*
   * Edit from here: the conversation is cut at this prompt. The dialog says
   * what is lost and offers the file restore as a second choice rather than a
   * hidden checkbox, since restoring files is the bigger decision.
   */
  const rewindFrom = useCallback((message: ChatMessage) => {
    const target = session?.id;
    if (!target) return;
    if (api.isDesktop === false) { setNotice("Editing from here is available in the desktop app."); return; }
    const perform = async (restoreFiles: boolean) => {
      setConfirm(undefined);
      try {
        const result = await api.rewindSession(target, message.id, { restoreFiles });
        if (!result.ok) { setNotice(result.detail); return; }
        branching.setRedo(result.redo);
        await reloadThread(target);
        const kept = takeBackPrompt({ prompt: result.prompt ?? message.content, attachments: result.attachments ?? [], ...(result.skillId ? { skillId: result.skillId } : {}) });
        setNotice(kept ? `${result.detail} What you were writing is in Stash.` : result.detail);
      } catch (error) {
        setNotice(formatUserError(error));
      }
    };
    setConfirm({
      title: "Edit from here?",
      detail: "This prompt and every reply after it leave the conversation, and the prompt goes back into the composer. The agent starts a fresh session on the next turn that is given the turns you keep, not the ones removed. Files stay as they are unless you also restore them to how they were when you sent it. Redo puts everything back until you send another message.",
      confirmLabel: "Edit from here",
      danger: true,
      onConfirm: () => void perform(false),
      secondary: { label: "Edit and restore files", onConfirm: () => void perform(true) },
    });
  }, [api, branching.setRedo, reloadThread, session?.id, takeBackPrompt, setConfirm, setNotice]);
  /* Turn numbers as the thread counts them, oldest first, for menus and the redo banner. */
  const turnOrder = useMemo(() => new Map([...runs].sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0)).map((run, index) => [run.id, index + 1])), [runs]);
  /* With earlier turns not loaded, a count from here would be a different number later. */
  const turnNumber = (id: string | undefined) => id && !hasOlderMessages ? turnOrder.get(id) : undefined;
  const { fork } = branching;
  const openRestore = useCallback((run: Run, scope: RestoreTarget["scope"]) => {
    const place = turnOrder.get(run.id) ?? 0;
    setRestoreTarget({ run, turnNumber: hasOlderMessages ? undefined : place, laterTurns: Math.max(0, turnOrder.size - place), scope });
  }, [turnOrder, hasOlderMessages]);
  const turnAction = useCallback((message: ChatMessage, action: TurnAction) => {
    const run = runs.find((item) => item.id === message.runId);
    if (!run) { setNotice("That turn is no longer in this conversation."); return; }
    if (action === "fork" || action === "fork-worktree") { void fork(run.id, action === "fork" ? "same" : "worktree"); return; }
    openRestore(run, action === "restore-files" ? "files" : action === "restore-conversation" ? "conversation" : "both");
  }, [fork, openRestore, runs, setNotice]);
  const branchGroups = useMemo(() => new Map(branching.groups.map((group) => [group.anchorRunId, group])), [branching.groups]);
  const branchSwitcherFor = (turn: Turn) => {
    const runId = transcripts.get(turn.id)?.run.id ?? turn.prompt?.runId;
    const group = runId ? branchGroups.get(runId) : undefined;
    return group ? <BranchSwitcher key={`branches-${runId}`} group={group} onOpen={setSessionId} /> : null;
  };
  const quoteReply = useCallback((content: string) => addToMessage(setDraft, quotePart(content)), [setDraft]);
  const chooseOption = useCallback((name: string) => addToMessage(setDraft, `Go with “${name}”.`), [setDraft]);
  const loadText = useCallback(async (messageId: string) => {
    const text = await api.messageText(messageId);
    if (text === undefined) throw new Error("That message is no longer here.");
    return text;
  }, [api]);
  /* A reply being read belongs to the conversation on screen. */
  useEffect(() => stopReading, [session?.id]);
  const continueInNewConversation = useCallback((content: string) => {
    void createTask(undefined, asDraft(content));
  }, [createTask]);

  const scroller = useRef<HTMLDivElement>(null);
  useWrittenCopy(scroller);
  const endSpace = useRef<HTMLDivElement>(null);
  // Page through requests in the order the agent asked.
  const threadRequests = useMemo(() => requestsFor(pendingApprovals, runs, session?.id)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt)), [pendingApprovals, runs, session?.id]);
  // A pending card already explains the pause. Stop recovery must remain reachable.
  const showClock = activeRun && (stoppingRunIds?.includes(activeRun.id) || !threadRequests.some(request => request.runId === activeRun.id));
  const currentTool = useMemo(() => activeRun && activeTurnId && !stoppingRunIds?.includes(activeRun.id)
    ? stepUnderWay(transcripts.get(activeTurnId)?.rows.flatMap((row) => row.kind === "activity" ? row.tools : []).filter((tool) => tool.kind !== "delegate" && toolObservationState(tool, activeRun) === "Running") ?? [])
    : undefined, [activeRun, activeTurnId, stoppingRunIds, transcripts]);
  const inlineTools = !!activeTurnId && transcripts.get(activeTurnId)?.hasActivity;
  // The rows in the reply already show the turn's work, so live activity has one
  // place. Beside them this card keeps only what they cannot: the files, with
  // Discard, and a failure that belongs to no tool.
  const logSteps = inlineTools ? steps.filter((step) => step.status === "error" && !step.id.startsWith("work:")) : steps;
  const showLog = touchedFiles.length > 0 || logSteps.some((step) => step.status === "error" || step.body || step.id.startsWith("work:") || (step.id !== "message" && step.detail));
  const announced = useMemo(() => ({
    threadId: session?.id,
    run: latestRun && { id: latestRun.id, status: latestRun.status },
    reply: settings?.announceReplies && latestRun ? messages.findLast((message) => message.role === "assistant" && message.runId === latestRun.id)?.content : undefined,
    requests: threadRequests.map((request) => ({ id: request.id, question: Boolean(request.details?.questions?.length), agent: harnessDisplayName(harnesses, request.agentName, request.agentName), action: request.action })),
  }), [session?.id, latestRun, threadRequests, harnesses, settings?.announceReplies, messages]);
  /* PageUp and PageDown in the composer page the transcript, so reading back never means leaving the draft. */
  const stopGlide = useRef(() => {});
  const pageFromComposer = (event: React.KeyboardEvent) => {
    const field = event.target;
    const node = scroller.current;
    // An open menu in the composer may already use the key.
    if (event.defaultPrevented || !node || !(field instanceof HTMLTextAreaElement) || !field.classList.contains("composer-field")) return;
    const direction = composerPageDirection({ key: event.key, modified: event.altKey || event.ctrlKey || event.metaKey || event.shiftKey, composing: event.nativeEvent.isComposing, field });
    if (!direction) return;
    event.preventDefault();
    if (direction < 0 && node.scrollTop > 0) setStick(false);
    stopGlide.current();
    stopGlide.current = glideScroll(node, direction * Math.max(0, node.clientHeight - PAGE_OVERLAP_PX), window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  };
  /*
   * Messages already shown in this conversation. Only one that arrives after
   * the conversation has loaded animates in, once: switching conversations,
   * a virtualized turn scrolling back into view, or a turn settling never
   * replays it. Reseeded (without animating) while history loads.
   */
  const seenMessages = useRef<{ scope?: string; ids: Set<string> }>({ ids: new Set() });
  if (historyPending || seenMessages.current.scope !== session?.id) {
    seenMessages.current = { scope: historyPending ? undefined : session?.id, ids: new Set(messageOffsets.keys()) };
  }
  useEffect(() => { for (const id of messageOffsets.keys()) seenMessages.current.ids.add(id); });
  /* What the end looked like when the reader left it, so the way back can say what has arrived. */
  const end = threadEnd(messages, latestRun);
  const [leftEnd, setLeftEnd] = useState<{ thread?: string; end: ThreadEnd }>();
  if (stick ? leftEnd : !leftEnd || leftEnd.thread !== session?.id) setLeftEnd(stick ? undefined : { thread: session?.id, end });
  const asks = threadRequests.some((request) => !request.details?.questions?.length) ? "Approval needed" : "Question waiting";
  const below = stick ? undefined : threadRequests.length ? asks : hasNewerMessages ? undefined : waitingBelow(leftEnd?.end, end);
  /* Reading up to the oldest message loaded brings the ones before it; a failed read waits for the button. */
  const olderEdge = useRef<HTMLDivElement>(null);
  const [olderFailed, setOlderFailed] = useScopedState(followingScope, false);
  useEffect(() => {
    const edge = olderEdge.current;
    if (!edge || stick || loadingOlder || olderFailed) return;
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      observer.disconnect();
      void loadOlderMessages().catch((error) => { setOlderFailed(true); setNotice(formatUserError(error)); });
    }, { root: scroller.current, rootMargin: "400px 0px 0px" });
    observer.observe(edge);
    return () => observer.disconnect();
  }, [hasOlderMessages, loadingOlder, loadOlderMessages, olderFailed, setNotice, setOlderFailed, stick, turns]);
  const historyNavigation = hasNewerMessages ? <div className="load-older" role="status">
    <span>You’re viewing older messages. Newer ones are saved.</span>
    <button className="chip" onClick={() => { setStick(true); void returnToLatest().catch((error) => setNotice(formatUserError(error))); }}>Return to latest</button>
  </div> : null;

  useEffect(() => {
    lastScrollTop.current = scroller.current?.scrollTop ?? 0;
  }, [session?.id]);
  /* Sending is a reason to be at the end again, wherever the person had scrolled to. */
  const sentId = messages.findLast((message) => message.id.startsWith("local-"))?.id;
  useEffect(() => { if (sentId) { stopGlide.current(); setStick(true); } }, [sentId]);
  useEffect(() => {
    if (!stick) return;
    const node = scroller.current;
    if (node) node.scrollTop = node.scrollHeight;
  }, [messages, activeRun, stick]);
  /*
   * The follow decision as of the latest scroll. A scroll changes it before
   * React renders the new `stick`; a resize landing in between must not pin a
   * reader who just scrolled away back to the end.
   */
  const following = useRef(stick);
  following.current = stick;
  /*
   * The transcript's own box shrinks when the composer grows (a queue, a
   * notice, a taller draft). Re-pin to the latest message then too, or the
   * end of the thread slides under the composer while following it.
   */
  useEffect(() => {
    const node = scroller.current;
    if (!node) return;
    let height = node.clientHeight;
    const observer = new ResizeObserver(() => {
      if (node.clientHeight === height) return;
      height = node.clientHeight;
      if (following.current) node.scrollTop = node.scrollHeight;
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, [session?.id]);

  const turnStatus = activeRun && showClock && <TurnStatusLine
    run={activeRun} agentName={harnessDisplayName(harnesses, session?.harnessId, activeTurnId ? "the agent" : agents.find((item) => item.id === agentId)?.name ?? "the agent")}
    tool={currentTool} onOpenFile={openTurnFile} activity={liveActivity} lastEventAt={lastEventAt} helpers={helpers} waiting={waiting} stopping={stoppingRunIds?.includes(activeRun.id)} />;
  /* Above the live line while the turn works. Once it ends, the plan stays under its prompt. */
  const livePlan = activeRun && planTasks.length > 0 && <TurnPlan tasks={planTasks} runId={activeRun.id} live />;
  const resend = (run: Run, label: string) => run.prompt && !readOnlyViewer ? <> <button type="button" className="chip" onClick={() => retryPrompt(run.prompt, run.id)}>{label}</button></> : null;

  return (
    <section className={`main page-content${!historyPending && !historyError && visibleMessageCount === 0 ? " conversation-empty" : ""}`} onKeyDown={pageFromComposer}>
      <ConversationBackdrop />
      <ThreadAnnouncer activity={announced} />
      {shownNotice && (
        <div className="notice notice-dismissable" role="status">
          <span>{shownNotice}</span>
          <button
            type="button"
            className="icon-btn"
            title="Dismiss"
            aria-label="Dismiss"
            onClick={() => setNotice(undefined)}
          >
            <XIcon size={12} />
          </button>
        </div>
      )}
      <SideChatWatch />
      {api.isDesktop !== false && !archived && <QuoteSelection key={session?.id ?? "new"} scroller={scroller} />}
      <TrustNotice />
      {threadFind && <ThreadFind key={`${threadFindMessage ?? ""}:${threadFindQuery}`} initialQuery={threadFindQuery} initialMessage={threadFindMessage} turns={turns} scroller={scroller} onReveal={revealMatch} onClose={() => setThreadFind(false)} />}
      <div
        className="conversation"
        ref={scroller}
        onScroll={(event) => {
          if (event.target !== event.currentTarget) return;
          const node = event.currentTarget;
          const distanceFromBottom = node.scrollHeight - node.scrollTop - node.clientHeight;
          const scrollDelta = node.scrollTop - lastScrollTop.current;
          lastScrollTop.current = node.scrollTop;
          following.current = shouldFollowLatest({ following: following.current, distanceFromBottom, scrollDelta });
          setStick(following.current);
        }}
      >
        {session && visibleMessageCount > 0 && <PromptJump messages={messages} open={promptJump} onOpenChange={setPromptJump} onLocate={jumpToPrompt}
          hasOlder={hasOlderMessages} loadingOlder={loadingOlder}
          onLoadOlder={() => { void loadOlderMessages().catch((error) => setNotice(formatUserError(error))); }} />}
        <div className="thread">
          {session && <ThreadOrigin session={session} />}
          {historyError && <div className="thread-history-error" role="alert">
            <div><strong>Could not load this conversation</strong><p>{historyError}</p></div>
            <button className="chip" onClick={retryHistory}>Retry</button>
          </div>}
          {historyPending && visibleMessageCount === 0 ? (
            <div className="thread-hydrating" role="status" aria-label="Loading conversation">
              <span className="history-skeleton history-skeleton-prompt" aria-hidden />
              <span className="history-skeleton" aria-hidden />
              <span className="history-skeleton history-skeleton-short" aria-hidden />
              <span className="history-loading-label">Loading conversation…</span>
            </div>
          ) : historyError && visibleMessageCount === 0 ? null : visibleMessageCount === 0 ? (
            <div className="empty-thread">
              <span className="empty-thread-mark" aria-hidden />
              {/*
                * A project with a folder and no thread selected is a draft:
                * the composer below starts the thread on send, so the
                * heading asks the same question either way.
                */}
              <h1>
                {project?.workingDirectory && project.name !== "Inbox" ? (
                  <>What needs doing in <span>{project.name}</span>?</>
                ) : (
                  "What should we work on?"
                )}
              </h1>
              {project?.workingDirectory ? <FirstPrompts /> : <EmptyThreadFolder />}
            </div>
          ) : (
            <>
              {hasOlderMessages && (
                <div className="load-older" ref={olderEdge}>
                  <button className="ghost" disabled={loadingOlder} onClick={() => { setStick(false); void loadOlderMessages().catch((error) => setNotice(formatUserError(error))); }}>
                    {loadingOlder ? "Loading…" : "Load older messages"}
                  </button>
                </div>
              )}
              {historyNavigation}
              <VirtualTurns key={`${session?.id}:${settings?.timeFormat ?? "system"}:${settings?.toolCallDisplay ?? "compact"}`} turns={turns} scroller={scroller} stick={stick} following={following} running={Boolean(activeRun)} endSpace={endSpace} focus={focusTurn} restoreKey={session?.id} onRestore={() => setStick(false)} onDisclosure={() => setStick(false)} onDisclosureAtEnd={() => { if (!hasNewerMessages) setStick(true); }}>{(turn) =>
                isCompactionTurn(turn.prompt) ? (
                  <Fragment key={turn.id}>
                    {dayRule(turn.id)}
                    <CompactionDivider run={transcripts.get(turn.id)?.run ?? turnOutcomes.get(turn.id)?.at(-1)} />
                    {branchSwitcherFor(turn)}
                  </Fragment>
                ) : (
                  <Fragment key={turn.id}>
                  {dayRule(turn.id)}
                  {takeovers.has(turn.id) && <div className="thread-takeover" role="note">Switched to {takeovers.get(turn.id)}</div>}
                  {turn.id === firstNewTurnId && <div className="thread-visit-rule" role="note">New since your last visit</div>}
                  <TurnTranscript key={transcripts.get(turn.id)?.run.id ?? turn.id}
                    onOpenFile={openFile} reveal={findReveal?.turnId === turn.id ? findReveal.messageId : undefined}
                    rows={transcripts.get(turn.id)?.rows ?? turn.messages.map((message) => ({ kind: "message" as const, id: message.id, message }))}
                    run={transcripts.get(turn.id)?.run} partial={transcripts.get(turn.id)?.partial} unread={unreadSteps(turn.id)} earlierSteps={earlierSteps(turn.id)} plan={transcripts.get(turn.id)?.plan}
                    stopping={stoppingRunIds?.includes(transcripts.get(turn.id)?.run.id ?? "")}
                    current={turn.id === activeTurnId && showClock ? currentTool?.id : undefined}
                    details={(() => {
                      const run = transcripts.get(turn.id)?.run;
                      return run?.status === "completed" && <TurnVerification run={run} />;
                    })()}>
                    {(message, aside) => <MessageRow message={message} aside={aside}
                      isNew={!seenMessages.current.ids.has(message.id) && replyProgress.get(message.sessionId)?.finishedBy !== message.id}
                      onOpenAttachment={openAttachment} onContinue={continueInNewConversation}
                      onQuote={readOnlyViewer ? undefined : quoteReply} onChoose={readOnlyViewer ? undefined : chooseOption} onNotice={setNotice} loadText={loadText}
                      /* Rewinding or forking needs a settled conversation on this computer. */
                      onRewind={activeRun || archived || api.isDesktop === false ? undefined : rewindFrom}
                      onTurnAction={canBranch && !activeRun ? turnAction : undefined} />}
                  </TurnTranscript>
                    {turn.id === activeTurnId && !hasNewerMessages && <LiveReply sessionId={session?.id} runId={activeRun?.id} shown={messageOffsets} />}
                    {session && api.isDesktop !== false && !hasNewerMessages && turn === turns.at(-1) && <AgentPage key={session.id} sessionId={session.id} working={Boolean(activeRun)} />}
                    {turn.id === activeTurnId && <>{livePlan}{turnStatus}</>}
                    {(turnOutcomes.get(turn.id) ?? []).map((run) => {
                      const answered = turn.messages.some((message) => message.role === "assistant");
                      /* What a turn did folds under its own "Worked for" row. */
                      const worked = Boolean(unreadSteps(turn.id)) || transcripts.get(turn.id)?.rows.some((row) => row.kind === "activity");
                      return <Fragment key={run.id}>
                      {run.status === "completed" && !run.hasResult && !run.result?.trim() && !answered && <p className="muted turn-missing-reply" role="status">The agent finished without replying.{resend(run, "Send again")}</p>}
                      {/* A failure after part of a reply raises no banner (the reply is there), so say here that it stopped early. */}
                      {stoppedEarly(run) && <p className="muted turn-missing-reply" role="status">{stoppedEarly(run)}{resend(run, "Retry")}</p>}
                      {run.status === "cancelled" && !run.error?.startsWith("Interrupted") && !answered && !worked && run.id !== activeRun?.id && <p className="muted turn-missing-reply" role="status">You stopped this turn.</p>}
                      {/* Interrupted by Capsule quitting is not the same as a Stop you pressed: say so, and offer to send it again. */}
                      {run.status === "cancelled" && run.error?.startsWith("Interrupted") && <p className="muted turn-missing-reply" role="status">Capsule quit before it finished.{resend(run, "Send again")}</p>}
                      {run.pictures?.length ? <TurnPictures runId={run.id} pictures={run.pictures} made /> : null}
                      <TurnOutcome run={run} cwd={terminalCwd} onRestore={canBranch ? () => openRestore(run, "files") : undefined} />
                      {run.review ? <TurnReviewLine review={run.review} /> : null}
                      {/* The log of a normal turn sits inside its "Worked for" fold. It
                          stays its own row only where the turn went wrong or left no
                          answer, which is when someone needs it. */}
                      {(run.status === "failed" || run.status === "blocked" || (run.status === "completed" && !answered && !worked)) && run.id !== activeRun?.id && <RunSummary run={run} label="Turn details" told={Boolean(stoppedEarly(run))}>
                        <RunEventLog runId={run.id} />
                        <TurnVerification run={run} />
                      </RunSummary>}
                    </Fragment>; })}
                    {branchSwitcherFor(turn)}
                  </Fragment>
                )
              }</VirtualTurns>
            </>
          )}
          {activeRun && !activeTurnId && !hasNewerMessages && <LiveReply sessionId={session?.id} runId={activeRun.id} shown={messageOffsets} />}
          {activeRun && (showLog || (showClock && !activeTurnId)) && (
            <div className="msg active-run-msg">
              {!activeTurnId && <>{livePlan}{turnStatus}</>}
              {showLog && <RunSummary
                key={activeRun.id}
                label={inlineTools ? [touchedFiles.length ? `${touchedFiles.length} ${touchedFiles.length === 1 ? "file" : "files"} changed so far` : "", logSteps.length ? `${logSteps.length} ${logSteps.length === 1 ? "problem" : "problems"}` : ""].filter(Boolean).join(", ") : `${events.some((event) => event.data?.earlierEvents) ? "Recent activity · " : ""}${summariseWork(steps).label}`}
                run={activeRun}
                stopping={stoppingRunIds?.includes(activeRun.id)}
                asking={Boolean(pendingApproval?.runId === activeRun.id && pendingApproval?.details?.questions?.length)}
                files={Boolean(inlineTools && touchedFiles.length)}
                touchedFiles={inlineTools ? undefined : touchedFiles}
                onOpenFile={openTurnFile}
              >
                {touchedFiles.length > 0 && (
                  <TurnFilesCard
                    files={touchedFiles}
                    onOpenFile={openTurnFile}
                    onOpenDiff={(path) => {
                      // A row opens its own file; a deleted one, and the header, open the changes.
                      if (path && touchedFiles.find((file) => file.path === path)?.action !== "deleted") { openTurnFile(path); return; }
                      setInspectorTab("changes");
                      setInspectorOpen(true);
                    }}
                    onDiscardFile={readOnlyViewer ? undefined : discardFile}
                  />
                )}
                <div className="progress">
                  {logSteps.map((step, index) => (
                    <div key={`${step.id}-${index}`}>
                      <div className={`step ${step.status}`}>
                        <span className="glyph">
                          {step.status === "error" ? "✕" : step.status === "complete" ? "✓" : "●"}
                        </span>
                        <StepIcon id={step.id} />
                        <span className="step-label">{step.label}</span>
                        {step.detail && (
                          <span className={`step-detail${step.status === "active" ? " shimmer-text" : ""}`}>
                            {step.detail}
                            {step.status === "active" && (
                              <span className="shimmer-overlay" aria-hidden>{step.detail}</span>
                            )}
                          </span>
                        )}
                      </div>
                      {step.id === "thinking" && step.body && (
                        <details className="thinking">
                          <summary>Show recorded reasoning</summary>
                          <div className="thinking-body">{step.body}</div>
                        </details>
                      )}
                    </div>
                  ))}
                </div>
                {/* Full history and checks share one expansion, not three cards. */}
                {events.some((event) => event.data?.earlierEvents) && <p className="faint">Showing recent activity only.</p>}
              </RunSummary>}
            </div>
          )}
          {!archived && <PlanHandoff />}
          {!archived && branching.redo && branching.redo.sessionId === session?.id && dismissedRedo !== branching.redo.id && (
            <RedoBanner point={branching.redo} turnNumber={turnNumber(branching.redo.targetRunId)}
              onRedo={branching.redoLast} onDismiss={() => setDismissedRedo(branching.redo?.id)} />
          )}
          {restoreTarget && (
            <RestoreDialog target={restoreTarget} onClose={() => setRestoreTarget(undefined)}
              onRestore={(scope) => branching.restore(restoreTarget.run.id, scope)} />
          )}
          {pendingResume && pendingResume.sessionId === session?.id && (
            <div className="thread-resume" role="status">
              <span>Resuming at {formatResetTime(new Date(pendingResume.at))}: “{promptExcerpt(ownWords(pendingResume.prompt))}”</span>
              <button type="button" className="chip" onClick={cancelResume}>Cancel</button>
            </div>
          )}
          {failure && failureKey && limitStop ? (
            <div className="thread-error thread-limit" role="status">
              <AlertTriangleIcon size={13} aria-hidden />
              <span className="thread-error-text" title={failure}>
                Usage limit reached.{limitStop.resetsAt ? ` It resets at ${formatResetTime(limitStop.resetsAt)}.` : " The agent didn’t say when it resets."}
              </span>
              {!readOnlyViewer && limitStop.resetsAt && limitStop.prompt && !pendingResume && (
                <button type="button" className="chip" onClick={() => { scheduleResume(limitStop.runId, limitStop.prompt!, limitStop.resetsAt!.getTime()); dismissFailure(); }}>Resume at reset</button>
              )}
              {!readOnlyViewer && limitStop.prompt && (
                <button type="button" className="chip" onClick={() => { retryPrompt(limitStop.prompt!, limitStop.runId); dismissFailure(); }}>Retry now</button>
              )}
              {/* Another subscription can carry on now instead of waiting for this one to reset. */}
              {session && !handoff.disabledReason && (
                <button type="button" className="chip" onClick={() => handoff.openHandoff(session.id, { otherAgent: true })}>Continue with another agent</button>
              )}
              <button type="button" className="icon-btn" aria-label="Dismiss error" onClick={dismissFailure}><XIcon size={12} /></button>
            </div>
          ) : failure && failureKey ? (
            <div className="thread-error" role="status">
              <AlertTriangleIcon size={13} aria-hidden />
              {/* Long errors clamp to three lines, with the rest a click away. The text itself stays selectable. */}
              <span className={`thread-error-text${errorExpanded ? " expanded" : ""}`}>{failure}</span>
              {(failure.length > 240 || failure.split("\n").length > 3) && (
                <button type="button" className="chip" aria-expanded={errorExpanded} onClick={() => toggleError()}>{errorExpanded ? "Show less" : "Show more"}</button>
              )}
              <CopyButton text={failure} label="Copy error" />
              {failedRun?.signIn && !readOnlyViewer && (
                <button type="button" className="chip" onClick={openAgents}>Open Agents</button>
              )}
              {failedRun?.prompt && !readOnlyViewer && (
                <button type="button" className="chip" onClick={() => { retryPrompt(failedRun.prompt!, failedRun.runId); dismissFailure(); }}>Retry</button>
              )}
              <button
                type="button"
                className="icon-btn"
                aria-label="Dismiss error"
                onClick={() => {
                  dismissFailure();
                  if (notice && !shownNotice) setNotice(undefined);
                }}
              >
                <XIcon size={12} />
              </button>
            </div>
          ) : null}
          <BackgroundWork key={`background:${session?.id}`} readOnly={readOnlyViewer} />
          {threadRequests.length > 0 && <ViewErrorBoundary compact label="Requests">
            <ApprovalCards key={session?.id} requests={threadRequests} session={session} readOnly={readOnlyViewer} />
          </ViewErrorBoundary>}
          {session && <ShelfNote session={session} />}
          <div ref={endSpace} className="thread-end-space" aria-hidden />

        </div>
      </div>
      {session && <TurnMinimap turns={turns} numbered={!hasOlderMessages} scroller={scroller} onJump={(item) => jumpToPrompt(item.messageId)} />}
      {/* A zero-height anchor: the pill floats above the composer instead of taking room from the transcript. */}
      <div className="jump-latest-anchor">
        {!stick && messages.length > 0 && (
          <button
            type="button"
            className="jump-latest"
            // A pointer press leaves focus where it was, so the draft keeps its caret; Tab still reaches it.
            onPointerDown={(event) => event.preventDefault()}
            onClick={() => {
              setStick(true);
              // In an older stretch of history the end of this page is not the latest; load the latest.
              if (hasNewerMessages) { void returnToLatest().catch((error) => setNotice(formatUserError(error))); return; }
              // A page still gliding up would carry the view away from the end again.
              stopGlide.current();
              const node = scroller.current;
              if (node) node.scrollTop = node.scrollHeight;
            }}
          >
            <span>Scroll to end{below ? ` · ${below}` : ""}</span>
            <ChevronDownIcon size={14} aria-hidden />
          </button>
        )}
      </div>
      <ViewErrorBoundary compact label="Composer">
        {archived ? <ArchivedBar /> : <Composer awayFromLatest={!stick && visibleMessageCount > 0} />}
      </ViewErrorBoundary>
      <ViewErrorBoundary compact label="Terminal">
        <PersistentTerminals cwd={terminalCwd} visible={terminalOpen && view === "chat"} onClose={() => setTerminalOpen(false)} />
      </ViewErrorBoundary>
    </section>
  );
}
import { RunEventLog } from "./RunEventLog";
