import { useOpened } from "../../lib/opened";
import { TurnPictures } from "./TurnPictures";
import { displayPrefs } from "../../lib/display-prefs";
import { useMemo, type ComponentType, type SVGProps } from "react";
import { changedLines, ENDED_RUN_STATUSES, parseUnifiedDiff, summarizeToolRun, unwrapShell, type DiffFile, type Run, type ToolFileChange } from "@capsule/shared";
import { toolKindOrder, toolLabel, toolObservationState, type ToolKind, type ToolObservation } from "../../lib/turn-timeline";
import {
  ChevronRightIcon,
  ArrowRightIcon,
  DiffIcon,
  FileIcon,
  GlobeIcon,
  ListTodoIcon,
  SearchIcon,
  SettingsIcon,
  SparkIcon,
  TerminalIcon,
  TrashIcon,
  WrenchIcon,
  CpuIcon,
} from "../shell/icons";
import { FileDiff } from "../shell/FileDiff";
import { CopyButton } from "./CopyButton";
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
 * Compact observed work, never a claim that the turn was verified. The step
 * under way is told by the turn's live line, so it is left out here until it
 * ends, and a step on its own is shown as itself rather than counted.
 */
export function InlineActivity({ tools: observed, run, stopping, current, onOpenFile }: { tools: ToolObservation[]; run: Run; stopping?: boolean; current?: string; onOpenFile?: (path: string) => void }) {
  const settled = Boolean(run.completedAt) || ENDED_RUN_STATUSES.has(run.status);
  // Subagents at work are listed under that line too, with what each is doing.
  const tools = observed.filter((tool) => tool.id !== current && !(tool.kind === "delegate" && !settled && !stopping && (tool.status === "running" || tool.status === "waiting")));
  /* Settings › Appearance › Tool calls: folded to one line, or listed from the start. */
  const [open, setOpen] = useOpened(observed[0] && `tools:${run.id}:${observed[0].id}`, displayPrefs().toolCallDisplay === "expanded");
  if (!tools.length) return null;
  const step = (tool: ToolObservation) => <ToolStep tool={tool} runId={run.id} rowKey={toolRowKey(run, tool)} state={toolObservationState(tool, run, stopping)} root={run.workingDirectory} onOpenFile={onOpenFile} />;
  const only = tools.length === 1 ? tools[0]! : undefined;
  if (only) return <div className="inline-activity" data-state={toolObservationState(only, run, stopping)}>{step(only)}</div>;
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
      <span className="inline-activity-summary">{summarizeToolRun(tools)}</span>
      <LineCount of={changedLines(tools)} />
      {!paused && <StateLabel state={state} />}
      <ChevronRightIcon size={12} className={open ? "open" : ""} aria-hidden />
    </button>
    {open && <ul className="inline-activity-tools">{tools.map((tool) => <li key={tool.id}>{step(tool)}</li>)}</ul>}
  </div>;
}

/** Where a step remembers that it was opened, shared with the live line so it stays open when it ends. */
export const toolRowKey = (run: Run, tool: ToolObservation) => `tool:${run.id}:${tool.id}`;

export function hasToolDetails(tool: ToolObservation): boolean {
  return Boolean(tool.allowed || tool.details?.input || tool.details?.output || tool.details?.pictures?.length || tool.details?.missedPictures || tool.details?.changes?.length || tool.details?.locations?.length);
}

function ToolStep({ tool, runId, rowKey, state, root, onOpenFile }: { tool: ToolObservation; runId?: string; rowKey: string; state: string; root?: string; onOpenFile?: (path: string) => void }) {
  const [open, setOpen] = useOpened(rowKey, false);
  const details = tool.details;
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
  if (details?.changes?.length && tool.status !== "failed") return <div className="activity-step-body activity-changes">
    {details.changes.map((change, index) => <StepChange key={`${index}:${change.path}`} change={change} root={root} alone={details.changes!.length === 1} onOpenFile={onOpenFile} />)}
    {details.truncated && <p className="muted">This step changed more files than are listed here.</p>}
  </div>;
  return <div className="activity-step-body">
    {details?.input && <ToolText label={tool.command ? "Command" : "Input"} text={tool.command ? unwrapShell(details.input) : details.input} language={tool.command ? "shell" : undefined} />}
    {details?.output && <ToolText label="Output" text={details.output} tail={details.outputTail} omitted={details.omittedLines} />}
    {runId && details?.pictures?.length ? <TurnPictures runId={runId} pictures={details.pictures} /> : null}
    {details?.missedPictures ? <p className="muted">{details.missedPictures === 1 ? "A picture this step returned could not be kept." : `${details.missedPictures} pictures this step returned could not be kept.`}</p> : null}
    {details?.locations?.length ? <div className="activity-step-files" aria-label="Reported files">{details.locations.map((path, index) =>
      onOpenFile ? <button type="button" className="activity-file" key={`${index}:${path}`} title={path} onClick={() => onOpenFile(path)}><FileIcon size={13} />{path}</button>
        : <span key={`${index}:${path}`}>{path}</span>)}</div> : null}
    {details?.outputTail !== undefined && details.omittedLines ? <p className="muted">Showing the first {lineCount(details.output)} and last {lineCount(details.outputTail)} lines of the output. Only these are kept and copied.</p>
      : details?.truncated && <p className="muted">Preview shortened. Only the displayed text is copied.</p>}
    {tool.allowed ? <p className="muted">{tool.allowed === "session" ? "You allowed this for the conversation." : "You allowed this."}</p> : null}
  </div>;
}

function StepChange({ change, root, alone, onOpenFile }: { change: ToolFileChange; root?: string; alone: boolean; onOpenFile?: (path: string) => void }) {
  const file = useMemo(() => changeAsDiff(change, root), [change, root]);
  return <>
    <FileDiff file={file} split={false} defaultOpen={false} headless={alone} headerActions={onOpenFile && change.status !== "deleted"
      ? <button type="button" className="icon-btn" aria-label={`Open ${file.path}`} title="Open file" onClick={() => onOpenFile(change.path)}><FileIcon size={13} /></button> : undefined} />
    {alone && <div className="activity-step-files">{onOpenFile && change.status !== "deleted"
      ? <button type="button" className="activity-file" title={change.path} onClick={() => onOpenFile(change.path)}><FileIcon size={13} />{file.path}</button> : <span>{file.path}</span>}</div>}
    {change.cut && <p className="muted">Only the start of this change is kept here. Review shows all of it.</p>}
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

function lineCount(text: string | undefined): number {
  return text ? text.replace(/\n$/u, "").split("\n").length : 0;
}

function ToolText({ label, text, language, tail, omitted }: { label: string; text: string; language?: string; tail?: string; omitted?: number }) {
  const gap = tail !== undefined && omitted ? `… ${omitted.toLocaleString()} ${omitted === 1 ? "line" : "lines"} not kept …` : undefined;
  return <div className="activity-tool-text" data-part={label.toLowerCase()}>
    <CopyButton text={gap ? `${text}\n${gap}\n${tail}` : text} label={`Copy ${label.toLowerCase()} preview`} />
    <pre tabIndex={0} aria-label={`${label} preview`} data-shell={language === "shell" ? "true" : undefined}>
      {language === "shell" ? <span className="shell-prompt" aria-hidden>$ </span> : null}{highlight(text, language)}
      {gap ? <><span className="activity-tool-gap">{`\n${gap}\n`}</span>{highlight(tail!, language)}</> : null}
    </pre>
  </div>;
}
