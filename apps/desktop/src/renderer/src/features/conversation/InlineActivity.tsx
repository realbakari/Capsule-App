import { useOpened } from "../../lib/opened";
import { TurnPictures } from "./TurnPictures";
import { displayPrefs } from "../../lib/display-prefs";
import { useId, useMemo, useState, type ComponentType, type SVGProps } from "react";
import { changedLines, ENDED_RUN_STATUSES, parseUnifiedDiff, readChannelAnswer, summarizeToolRun, unwrapShell, type DiffFile, type Run, type ToolFileChange } from "@capsule/shared";
import { toolKindOrder, toolLabel, toolObservationState, type Thought, type ToolKind, type ToolObservation } from "../../lib/turn-timeline";
import {
  ChevronDownIcon,
  ChevronRightIcon,
  ArrowRightIcon,
  DiffIcon,
  FileIcon,
  GlobeIcon,
  ListTodoIcon,
  MessageSquareIcon,
  SearchIcon,
  SettingsIcon,
  SparkIcon,
  TerminalIcon,
  TrashIcon,
  WrenchIcon,
  CpuIcon,
} from "../shell/icons";
import { FileDiff } from "../shell/FileDiff";
import { ChannelAnswerCard } from "../channels/ChannelAnswerCard";
import { CopyButton } from "./CopyButton";
import { WorkNoteRow } from "./WorkNoteRow";
import { highlight } from "../../lib/highlight";

type Glyph = ComponentType<SVGProps<SVGSVGElement> & { size?: number }>;

const KIND_ICON: Record<ToolKind, Glyph> = {
  read: FileIcon,
  edit: DiffIcon,
  delete: TrashIcon,
  move: ArrowRightIcon,
  switch_mode: SettingsIcon,
  search: SearchIcon,
  execute: TerminalIcon,
  think: SparkIcon,
  fetch: GlobeIcon,
  browse: GlobeIcon,
  channel: MessageSquareIcon,
  todo: ListTodoIcon,
  delegate: CpuIcon,
  other: WrenchIcon,
};

function ToolKindIcon({ kind }: { kind: ToolKind }) {
  const Icon = KIND_ICON[kind];
  return <Icon size={14} data-kind={kind} />;
}

/*
 * A row says its state only when the state is news: running, waiting, stopped
 * or failed. A finished tool is the normal case and needs no label, and "not
 * reported" was noise on every row of an agent that never reports completion.
 */
const QUIET_STATES = new Set(["Completed", "Completion not reported", "Reported"]);
function StateLabel({ state }: { state: string }) {
  return QUIET_STATES.has(state) ? null : <span className="inline-activity-state">{state}</span>;
}

/** Lines added and removed, said the same way on a step and on the group it is in. */
function LineCount({ of: count }: { of: { added: number; removed: number } | undefined }) {
  if (!count) return null;
  return <span className="activity-lines">
    <span className="sr-only">{`${count.added} added, ${count.removed} removed`}</span>
    {count.added > 0 && <i aria-hidden>+{count.added}</i>}{count.removed > 0 && <b aria-hidden>−{count.removed}</b>}
  </span>;
}

/**
 * The work between two messages as one line, which opens to list it. It is
 * what was observed, never a claim that the turn was verified. The step under
 * way is told by the turn's live line, so it is left out here until it ends,
 * and a step or a thought on its own is shown as itself rather than counted.
 */
export function InlineActivity({ tools: observed, thoughts = [], startOpen = false, run, stopping, current, onOpenFile }: { tools: ToolObservation[]; thoughts?: Thought[]; /** There is nothing else to see where it is, so it starts open. */ startOpen?: boolean; run: Run; stopping?: boolean; current?: string; onOpenFile?: (path: string) => void }) {
  const settled = Boolean(run.completedAt) || ENDED_RUN_STATUSES.has(run.status);
  // Subagents at work are listed under that line too, with what each is doing.
  const tools = observed.filter((tool) => tool.id !== current && !(tool.kind === "delegate" && !settled && !stopping && (tool.status === "running" || tool.status === "waiting")));
  /* Settings › Appearance › Tool calls: folded to one line, or listed from the start. */
  const [open, setOpen] = useOpened(observed[0] && `tools:${run.id}:${observed[0].id}`, startOpen || displayPrefs().toolCallDisplay === "expanded");
  const step = (tool: ToolObservation) => <ToolStep key={tool.id} tool={tool} runId={run.id} rowKey={toolRowKey(run, tool)} state={toolObservationState(tool, run, stopping)} root={run.workingDirectory} onOpenFile={onOpenFile} />;
  const thoughtsAt = (at: number) => thoughts.filter((thought) => thought.at === at).map(({ note }) => <WorkNoteRow key={note.id} note={note} rowKey={`${run.id}:${note.id}`} />);
  const rows = [...observed.flatMap((tool, index) => [...thoughtsAt(index), ...(tools.includes(tool) ? [step(tool)] : [])]), ...thoughtsAt(observed.length)];
  if (!rows.length) return null;
  if (rows.length === 1 || !tools.length) return <div className="inline-activity" data-state={tools[0] && toolObservationState(tools[0], run, stopping)}>{rows}</div>;
  const failedCount = tools.filter((tool) => tool.status === "failed").length;
  const newest = [...tools].reverse();
  const pending = newest.find((tool) => !["completed", "failed", "denied"].includes(tool.status));
  const active = newest.find((tool) => toolObservationState(tool, run, stopping) === "Running")
    ?? newest.find((tool) => ["Waiting", "Stopping"].includes(toolObservationState(tool, run, stopping)));
  // The summary already counts failures per kind ("ran 2 commands (1 failed)"); the
  // whole-row state says Failed only when nothing in the run succeeded.
  const state = active ? toolObservationState(active, run, stopping) : failedCount === tools.length ? "Failed" : pending ? toolObservationState(pending, run, stopping) : "Completed";
  const paused = state === "Waiting" && run.status === "approval_required";
  // One icon, for the kind of work there was most of, so every row's text starts on one edge.
  const kind = toolKindOrder(tools).map((item) => ({ item, count: tools.filter((tool) => tool.kind === item).length })).sort((a, b) => b.count - a.count)[0]!.item;
  return <div className="inline-activity" data-state={state}>
    <button type="button" className="inline-activity-toggle" aria-expanded={open} onClick={() => setOpen((value) => !value)}>
      <ToolKindIcon kind={kind} />
      <span className="inline-activity-summary">{tools.length === 1 ? toolLabel(tools[0]!) : summarizeToolRun(tools)}</span>
      <LineCount of={changedLines(tools)} />
      {!paused && <StateLabel state={state} />}
      <ChevronRightIcon size={12} className={open ? "open" : ""} aria-hidden />
    </button>
    {open && <ul className="inline-activity-tools">{rows.map((row) => <li key={row.key}>{row}</li>)}</ul>}
  </div>;
}

/** Where a step remembers that it was opened, shared with the live line so it stays open when it ends. */
export const toolRowKey = (run: Run, tool: ToolObservation) => `tool:${run.id}:${tool.id}`;

export function hasToolDetails(tool: ToolObservation): boolean {
  return Boolean(tool.allowed || tool.details?.blocked || tool.details?.input || tool.details?.output || tool.details?.pictures?.length || tool.details?.missedPictures || tool.details?.changes?.length || tool.details?.locations?.length);
}

function ToolStep({ tool, runId, rowKey, state, root, onOpenFile }: { tool: ToolObservation; runId?: string; rowKey: string; state: string; root?: string; onOpenFile?: (path: string) => void }) {
  const details = tool.details;
  // Nobody was asked about one that was blocked, so it is open with the reason until it is closed.
  const blocked = Boolean(details?.blocked);
  const [open, setOpen] = useOpened(blocked ? `${rowKey}:blocked` : rowKey, blocked);
  const hasDetails = hasToolDetails(tool);
  // A non-zero exit is news even on a row that otherwise reads as finished.
  const exit = details?.exitCode !== undefined && details.exitCode !== 0 ? details.exitCode : undefined;
  const heading = <>
    <ToolKindIcon kind={tool.kind} />
    <span className="activity-step-title" title={toolLabel(tool)}>{toolLabel(tool)}</span>
    <span className="activity-step-meta">
      <LineCount of={changedLines([tool])} />
      {exit !== undefined && <span className="activity-step-exit" title={`The command exited with status ${exit}`}>exit {exit}</span>}
      {/* The exit status already says it failed. */}
      {!(exit !== undefined && state === "Failed") && <StateLabel state={state} />}
    </span>
  </>;
  return <div className="activity-step" data-state={state}>
    {hasDetails ? <button type="button" className="activity-step-toggle" aria-expanded={open} onClick={() => setOpen((value) => !value)}>
      {heading}
      <ChevronRightIcon size={12} className={open ? "open" : ""} aria-hidden />
    </button> : <div className="activity-step-toggle activity-step-static">{heading}</div>}
    {open && hasDetails && <ToolBody tool={tool} runId={runId} root={root} onOpenFile={onOpenFile} />}
  </div>;
}

/** What a step was given and gave back. */
export function ToolBody({ tool, runId, root, onOpenFile }: { tool: ToolObservation; /** The turn it is a step of, which its pictures are read by. */ runId?: string; /** The folder the turn worked in, which every path in it is read from. */ root?: string; onOpenFile?: (path: string) => void }) {
  const details = tool.details;
  // The change itself says more than the texts the edit was given, or the sentence that says it worked.
  if (details?.changes?.length && tool.status !== "failed" && !details.blocked) return <div className={`activity-step-body activity-changes${details.changes.length === 1 ? " activity-step-card" : ""}`}>
    {details.changes.map((change, index) => <StepChange key={`${index}:${change.path}`} change={change} root={root} alone={details.changes!.length === 1} onOpenFile={onOpenFile} />)}
    {details.truncated && <p className="muted">This step changed more files than are listed here.</p>}
  </div>;
  const answer = readChannelAnswer(tool.title, details?.output);
  if (answer) return <ChannelAnswerCard answer={answer} />;
  const failed = tool.status === "failed" || Boolean(details?.exitCode);
  const notes = [
    details?.missedPictures ? details.missedPictures === 1 ? "A picture this step returned could not be kept." : `${details.missedPictures} pictures this step returned could not be kept.` : "",
    details?.truncated && !details.omittedLines ? "Shortened. Only what is shown is kept and copied." : "",
    tool.allowed ? tool.allowed === "session" ? "You allowed this for the conversation." : "You allowed this." : "",
  ].filter(Boolean);
  // A command that ended without a word says so; a frame that just stops would look cut off.
  const silent = tool.command && tool.status === "completed" && !details?.output && !details?.pictures?.length;
  return <div className="activity-step-body activity-step-card">
    {details?.input && <ToolText label={tool.command ? "Command" : inputLabel(tool)} text={tool.command ? unwrapShell(details.input) : details.input} language={tool.command ? "shell" : undefined} />}
    {details?.blocked ? <ToolText label="Reason" text={details.blocked} /> : details?.output && <ToolText label="Output" text={details.output} tail={details.outputTail} omitted={details.omittedLines} fromEnd={failed} />}
    {silent && <p className="activity-part-empty">No output</p>}
    {runId && details?.pictures?.length ? <div className="activity-part"><TurnPictures runId={runId} pictures={details.pictures} /></div> : null}
    {details?.locations?.length ? <div className="activity-part activity-step-files" aria-label="Reported files">{details.locations.map((path, index) =>
      onOpenFile ? <button type="button" className="activity-file" key={`${index}:${path}`} title={path} onClick={() => onOpenFile(path)}><FileIcon size={13} />{path}</button>
        : <span key={`${index}:${path}`}>{path}</span>)}</div> : null}
    {notes.length > 0 && <p className="activity-part-note">{notes.join(" ")}</p>}
  </div>;
}

/** What a step that is no command was given. */
function inputLabel(tool: ToolObservation): string {
  if (/^https?:\/\/\S+$/u.test(tool.details?.input?.trim() ?? "")) return "Address";
  return tool.kind === "search" ? "Search" : "Input";
}

function StepChange({ change, root, alone, onOpenFile }: { change: ToolFileChange; root?: string; alone: boolean; onOpenFile?: (path: string) => void }) {
  const file = useMemo(() => changeAsDiff(change, root), [change, root]);
  return <>
    {alone && <div className="activity-part activity-step-files">{onOpenFile && change.status !== "deleted"
      ? <button type="button" className="activity-file" title={change.path} onClick={() => onOpenFile(change.path)}><FileIcon size={13} />{file.path}</button> : <span>{file.path}</span>}</div>}
    <FileDiff file={file} split={false} defaultOpen={false} headless={alone} headerActions={onOpenFile && change.status !== "deleted"
      ? <button type="button" className="icon-btn" aria-label={`Open ${file.path}`} title="Open file" onClick={() => onOpenFile(change.path)}><FileIcon size={13} /></button> : undefined} />
    {change.cut && <p className={alone ? "activity-part-note" : "muted"}>Only the start of this change is kept here. Review shows all of it.</p>}
  </>;
}

/** The step's own hunks as the diff viewer reads them, under the path as seen from the workspace. */
export function changeAsDiff(change: ToolFileChange, root?: string): DiffFile {
  const base = root?.replace(/\/$/u, "");
  const parsed = change.patch && parseUnifiedDiff(`diff --git a/file b/file\n${change.patch.join("")}`)[0];
  return {
    path: base && change.path.startsWith(`${base}/`) ? change.path.slice(base.length + 1) : change.path,
    status: change.status ?? "modified", additions: change.added, deletions: change.removed, binary: false, hunks: parsed?.hunks ?? [],
  };
}

/** What fits without asking: about as much as a glance takes in. */
const SHOWN_LINES = 14, SHOWN_CHARS = 1_600;

/**
 * One labelled part of a step's frame. A long one shows one end of itself: the
 * start, or for a step that failed the end, where the reason is. The rest opens
 * in place, so nothing here scrolls inside the conversation.
 */
function ToolText({ label, text, language, tail, omitted, fromEnd = false }: { label: string; text: string; language?: string; tail?: string; omitted?: number; fromEnd?: boolean }) {
  const [all, setAll] = useState(false);
  const id = useId();
  const head = text.replace(/\s+$/u, ""), end = tail?.replace(/\s+$/u, "");
  const gap = end !== undefined && omitted ? `${omitted.toLocaleString()} ${omitted === 1 ? "line" : "lines"} not kept` : undefined;
  const lines = head.split("\n").length + (gap ? end!.split("\n").length : 0);
  const long = lines > SHOWN_LINES || head.length + (end?.length ?? 0) > SHOWN_CHARS;
  const more = long && <button type="button" className="activity-part-more" aria-expanded={all} aria-controls={id} onClick={() => setAll((value) => !value)}>
    {all ? "Show less" : lines > SHOWN_LINES ? `Show all ${lines} lines` : "Show all"}<ChevronDownIcon size={12} className={all ? "open" : ""} aria-hidden /></button>;
  return <section className="activity-part activity-tool-text" data-part={label.toLowerCase()} aria-label={label}>
    <header><span>{label}</span><CopyButton text={gap ? `${head}\n… ${gap} …\n${end}` : head} label={`Copy ${label.toLowerCase()}`} /></header>
    {fromEnd && !all && more}
    <div id={id} className="activity-part-text" data-cut={long && !all ? fromEnd ? "start" : "end" : undefined}>
      <pre data-shell={language === "shell" ? "true" : undefined}>{language === "shell" ? <span className="shell-prompt" aria-hidden>$ </span> : null}{highlight(head, language)}</pre>
      {gap ? <><p className="activity-tool-gap">{gap}</p><pre>{highlight(end!, language)}</pre></> : null}
    </div>
    {(all || !fromEnd) && more}
  </section>;
}
