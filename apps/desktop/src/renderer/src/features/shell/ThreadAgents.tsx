import { useEffect, useMemo, useRef, useState } from "react";
import { ACTIVE_RUN_STATUSES, delegatedTasks, sanitizeUntrusted, turnPrompt, type DelegatedTask, type Run, type RunEvent, type RunEventPage } from "@capsule/shared";
import { useWorkspace } from "../../lib/workspace";
import { formatUserError } from "../../lib/errors";
import { delegationTime } from "../../lib/live-status";
import { AlertTriangleIcon, CheckIcon, ChevronRightIcon, ClockIcon, CpuIcon } from "./icons";
import { RelativeTime } from "./RelativeTime";
import "./review-panel.css";
import "./thread-agents.css";

/** Earlier turns read without being asked. Each is a local read, and most conversations are shorter. */
const TURNS_AT_ONCE = 10;
/** Pages of one turn's events, so a subagent that started early in a long turn is still found. */
const PAGES_PER_TURN = 5;
const TASK_LIMIT = 100;

const live = (run: Run | undefined) => Boolean(run && ACTIVE_RUN_STATUSES.has(run.status));
const oneLine = (text: string, maxChars = 160) => sanitizeUntrusted(text, { maxChars, singleLine: true });

type Look = "working" | "waiting" | "done" | "failed" | "unknown";

/** What the mark shows, and the words that go with it. Only "Done" goes without saying. */
export function taskState(task: DelegatedTask, turnActive: boolean): { look: Look; label: string; quiet?: boolean } {
  const going = task.status === "running" || task.status === "pending";
  // The parent turn ending does not prove that its subagent stopped.
  if (going && !turnActive) return { look: "unknown", label: `Last reported ${task.status === "running" ? "running" : "waiting"}` };
  if (task.status === "running") return { look: "working", label: "Running", quiet: true };
  if (task.status === "pending") return { look: "waiting", label: "Waiting" };
  if (task.status === "failed") return { look: "failed", label: "Failed" };
  if (task.status === "completed") return task.background && !task.finished ? { look: "unknown", label: "Started in the background" } : { look: "done", label: "Done", quiet: true };
  return { look: "unknown", label: "No status reported", quiet: true };
}

function Mark({ look }: { look: Look }) {
  return <span className="subagent-mark" data-look={look} aria-hidden>
    {look === "done" ? <CheckIcon size={14} /> : look === "failed" ? <AlertTriangleIcon size={14} /> : look === "waiting" ? <ClockIcon size={14} /> : <i />}
  </span>;
}

function TaskRow({ task, turnActive, now }: { task: DelegatedTask; turnActive: boolean; now: number }) {
  const state = taskState(task, turnActive);
  const time = delegationTime(task, turnActive, now);
  const [open, setOpen] = useState(false);
  const steps = task.steps ?? [];
  const doing = task.error ?? (state.look === "working" ? task.activity : undefined);
  const about = [
    state.quiet ? undefined : state.label,
    task.role === task.title ? undefined : task.role,
    task.model,
    task.totalTokens === undefined ? undefined : `${task.totalTokens.toLocaleString()} tokens`,
  ].filter(Boolean).join(" · ");
  return (
    <li className="subagent-row" aria-label="Delegated task">
      <Mark look={state.look} />
      <div className="subagent-text">
        <div className="subagent-line">
          {steps.length > 1 ? <button type="button" title={task.title} aria-expanded={open} onClick={() => setOpen((value) => !value)}><span>{task.title}</span><ChevronRightIcon size={12} aria-hidden /></button> : <strong title={task.title}>{task.title}</strong>}
          {state.quiet && <span className="sr-only">{state.label}</span>}
          {time && <time>{time}</time>}
        </div>
        {about && <div className="subagent-about">{about}</div>}
        {doing && doing !== task.title && <div className="subagent-doing" data-failed={task.error ? "" : undefined} title={doing}>{doing}</div>}
        {open && <ol className="subagent-steps" aria-label="What it did">{steps.map((step, index) => <li key={index} title={step}>{step}</li>)}</ol>}
      </div>
    </li>
  );
}

function Turn({ run, tasks, partial, active, onShow }: { run: Run; tasks: DelegatedTask[]; partial?: boolean; active: boolean; onShow?: () => void }) {
  const going = active && tasks.some((task) => task.startedAt && !task.endedAt);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!going) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [going]);
  const prompt = oneLine(turnPrompt(run.prompt ?? ""), 200) || "Turn";
  return (
    <section className="subagent-turn" aria-label={prompt}>
      <header>
        {onShow ? <button type="button" title={`Show in the conversation: ${prompt}`} onClick={onShow}>{prompt}</button> : <span title={prompt}>{prompt}</span>}
        {active ? null : <RelativeTime at={run.createdAt} />}
      </header>
      <ul>{tasks.map((task) => <TaskRow key={task.id} task={task} turnActive={active} now={now} />)}</ul>
      {tasks.length >= TASK_LIMIT ? <p className="subagent-note">Showing the first {TASK_LIMIT}.</p> : partial && <p className="subagent-note">This turn was long. Some of its subagents may be missing.</p>}
    </section>
  );
}

interface Past { tasks: DelegatedTask[]; partial?: boolean; error?: string }

/** The subagents of earlier turns, read one turn at a time and kept. A turn with one still at work is read again when `background` changes. */
function useEarlierTurns(runs: readonly Run[], attempt: number, background: string): ReadonlyMap<string, Past> {
  const { api } = useWorkspace();
  const [read, setRead] = useState<ReadonlyMap<string, Past>>(new Map());
  const known = useRef(read);
  known.current = read;
  const wanted = useRef(runs);
  wanted.current = runs;
  const key = runs.map((run) => run.id).join(" ");
  useEffect(() => {
    let current = true;
    void (async () => {
      for (const run of wanted.current) {
        const before = known.current.get(run.id);
        if (before && !before.error && !before.tasks.some((task) => taskState(task, false).look === "unknown")) continue;
        let past: Past;
        try {
          let events: RunEvent[] = [];
          let page: RunEventPage | undefined;
          for (let count = 0; count < PAGES_PER_TURN && (!page || page.hasMore); count++) {
            page = await api.listRunEventPage(run.id, page?.before);
            events = [...page.events, ...events];
            if (!current) return;
          }
          past = { tasks: delegatedTasks(run, events), partial: page?.hasMore };
        } catch (error) { past = { tasks: [], error: formatUserError(error) }; }
        if (!current) return;
        setRead((all) => new Map(all).set(run.id, past));
      }
    })();
    return () => { current = false; };
  }, [api, key, attempt, background]);
  return read;
}

/**
 * Everything this conversation's agent handed to subagents, newest turn first.
 * Turns without any are left out, so nobody has to guess which one to open.
 */
export function ThreadAgents() {
  const { session } = useWorkspace();
  return <Subagents key={session?.id ?? ""} />;
}

function Subagents() {
  const { session, projectId, runs, activeRun, events, eventLoad, loadSession, messages, showMessage, setNotice, harnessStatuses, api } = useWorkspace();
  const turns = useMemo(() => [...new Map([activeRun, ...runs].flatMap((run) => run && run.sessionId === session?.id && run.projectId === projectId ? [[run.id, run] as const] : [])).values()],
    [activeRun, runs, session?.id, projectId]);
  const [reach, setReach] = useState(TURNS_AT_ONCE);
  const [attempt, setAttempt] = useState(0);
  const [latest, ...older] = turns;
  const earlier = older.slice(0, reach);
  const working = session ? harnessStatuses?.[session.id]?.parsed?.background ?? [] : [];
  const [stopping, setStopping] = useState<readonly string[]>([]);
  const past = useEarlierTurns(earlier, attempt, working.map((task) => task.id).join("\n"));
  const latestTasks = useMemo(() => latest ? delegatedTasks(latest, events) : [], [latest, events]);
  const load = latest && eventLoad?.runId === latest.id ? eventLoad : undefined;

  /* What the agent says is still going, whichever turn began it. While a turn runs its own tasks have their rows, and Stop ends them with it. */
  const own = new Set(latestTasks.flatMap((task) => [task.title, task.role]));
  const background = latest && live(latest) ? working.filter((task) => !own.has(task.name)) : working;

  const groups = [
    ...(latest && latestTasks.length ? [{ run: latest, tasks: latestTasks, active: live(latest), partial: events.some((event) => event.runId === latest.id && Boolean(event.data?.earlierEvents)) }] : []),
    ...earlier.flatMap((run) => { const found = past.get(run.id); return found?.tasks.length ? [{ run, tasks: found.tasks, active: false, partial: found.partial }] : []; }),
  ];
  const reading = load?.state === "loading" || earlier.some((run) => !past.has(run.id));
  const failure = load?.state === "error" ? load.detail ?? "" : earlier.map((run) => past.get(run.id)?.error).find((error) => error !== undefined);
  const more = !reading && older.length > reach;
  const empty = !groups.length && !background.length && failure === undefined;

  async function stop(id: string) {
    setStopping((ids) => [...ids, id]);
    try { await api.stopBackgroundTask(session!.id, id); }
    catch (error) { setNotice(formatUserError(error)); }
    finally { setStopping((ids) => ids.filter((item) => item !== id)); }
  }

  function retry() {
    setAttempt((value) => value + 1);
    if (load?.state === "error" && session) void loadSession(session.id).catch((error) => setNotice(formatUserError(error)));
  }

  return (
    <div className="subagents" data-empty={empty ? "" : undefined} aria-busy={reading || undefined}>
      {failure !== undefined && <p className="subagent-failure" role="alert">
        <span>Could not read some of this conversation’s activity. {failure}</span>
        <button type="button" className="chip" onClick={retry}>Try again</button>
      </p>}
      {background.length > 0 && <section className="subagent-turn" aria-label="Still running">
        <header><span>Still running after the reply</span></header>
        <ul>{background.map(({ id, name }) => <li key={id} className="subagent-row"><Mark look="working" /><div className="subagent-text"><div className="subagent-line"><strong title={name}>{oneLine(name)}</strong></div></div>
          {api.isDesktop !== false && <button type="button" className="chip" disabled={stopping.includes(id)} aria-label={`Stop ${oneLine(name)}`} onClick={() => void stop(id)}>{stopping.includes(id) ? "Stopping…" : "Stop"}</button>}
        </li>)}</ul>
      </section>}
      {groups.map(({ run, ...group }) => {
        const prompt = messages.find((message) => message.runId === run.id && message.role === "user");
        return <Turn key={run.id} run={run} {...group} onShow={prompt ? () => showMessage(prompt.id) : undefined} />;
      })}
      {empty && <div className="panel-empty" role="status">
        <CpuIcon size={22} />
        <p>{reading ? "Looking through this conversation…" : more ? `No subagents in the last ${reach + 1} turns` : "No subagents yet"}</p>
        {!reading && !more && <span>When the agent splits up a task, each part shows here with what it is doing and how long it took.</span>}
      </div>}
      {more && <button type="button" className="chip subagents-more" onClick={() => setReach((value) => value + TURNS_AT_ONCE)}>Look further back</button>}
    </div>
  );
}
