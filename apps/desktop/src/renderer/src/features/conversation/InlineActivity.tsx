import { openedRows, useOpened } from "../../lib/opened";
import { displayPrefs } from "../../lib/display-prefs";
import { useState, type ComponentType, type SVGProps } from "react";
import { summarizeToolRun, type Run } from "@capsule/shared";
import { toolKindOrder, toolObservationState, type ToolKind, type ToolObservation } from "../../lib/turn-timeline";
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
} from "../shell/icons";
import { CopyButton } from "./CopyButton";
import { RunElapsed } from "./RunElapsed";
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
  other: WrenchIcon,
};

function ToolKindIcon({ kind, size = 14 }: { kind: ToolKind; size?: number }) {
  const Icon = KIND_ICON[kind];
  return <Icon size={size} data-kind={kind} />;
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

/** Compact observed work, never a claim that the turn was verified. */
export function InlineActivity({ tools, run, stopping, onOpenFile }: { tools: ToolObservation[]; run: Run; stopping?: boolean; onOpenFile?: (path: string) => void }) {
  /* Settings › Appearance › Tool calls: folded to one line, or listed from the start. */
  const [open, setOpen] = useOpened(tools[0] && `tools:${run.id}:${tools[0].id}`, displayPrefs().toolCallDisplay === "expanded");
  const [expandedToolId, setExpandedToolId] = useState<string>();
  const failedCount = tools.filter((tool) => tool.status === "failed").length;
  const newest = [...tools].reverse();
  const pending = newest.find((tool) => tool.status !== "completed" && tool.status !== "failed");
  const active = newest.find((tool) => toolObservationState(tool, run, stopping) === "Running")
    ?? newest.find((tool) => ["Waiting", "Stopping"].includes(toolObservationState(tool, run, stopping)));
  // The summary already counts failures per kind ("ran 2 commands (1 failed)"); the
  // whole-row state says Failed only when nothing in the run succeeded.
  const state = active ? toolObservationState(active, run, stopping) : failedCount === tools.length ? "Failed" : pending ? toolObservationState(pending, run, stopping) : "Completed";
  const paused = state === "Waiting" && run.status === "approval_required";
  const kinds = toolKindOrder(active ? [active, ...tools] : tools);
  return <div className="inline-activity" data-state={state}>
    <button type="button" className="inline-activity-toggle" aria-expanded={open} onClick={() => setOpen((value) => !value)}>
      <span className="inline-activity-kinds" aria-hidden>
        {kinds.slice(0, 3).map((kind) => <ToolKindIcon key={kind} kind={kind} />)}
      </span>
      {kinds.length > 3 && <span className="inline-activity-overflow" title={`${kinds.length} tool categories`}>+{kinds.length - 3}</span>}
      <span className="inline-activity-summary">{paused ? "Awaiting approval" : summarizeToolRun(tools)}</span>
      {active && !paused && tools[0] ? <RunElapsed startedAt={tools[0].timestamp} className="inline-activity-elapsed" /> : null}
      {!paused && <StateLabel state={state} />}
      <ChevronRightIcon size={12} className={open ? "open" : ""} aria-hidden />
    </button>
    {!open && !paused && active && <div className="inline-activity-current">
      <button type="button" className="activity-step-toggle" aria-expanded={false}
        onClick={() => { openedRows.set(`tool:${run.id}:${active.id}`, hasToolDetails(active)); setExpandedToolId(hasToolDetails(active) ? active.id : undefined); setOpen(true); }}>
        <ToolKindIcon kind={active.kind} /><span className="activity-step-title" title={active.title}>{active.title}</span>
        <StateLabel state={toolObservationState(active, run, stopping)} /><ChevronRightIcon size={12} aria-hidden />
      </button>
    </div>}
    {open && <ul className="inline-activity-tools">{tools.map((tool) => <li key={tool.id}>
      <ToolStep tool={tool} rowKey={`tool:${run.id}:${tool.id}`} initiallyOpen={tool.id === expandedToolId} state={toolObservationState(tool, run, stopping)} onOpenFile={onOpenFile} />
    </li>)}</ul>}
  </div>;
}

function hasToolDetails(tool: ToolObservation): boolean {
  return Boolean(tool.details?.input || tool.details?.output || tool.details?.locations?.length);
}

function ToolStep({ tool, rowKey, state, initiallyOpen = false, onOpenFile }: { tool: ToolObservation; rowKey: string; state: string; initiallyOpen?: boolean; onOpenFile?: (path: string) => void }) {
  const [open, setOpen] = useOpened(rowKey, initiallyOpen);
  const details = tool.details;
  const hasDetails = hasToolDetails(tool);
  // A non-zero exit is news even on a row that otherwise reads as finished.
  const exit = details?.exitCode !== undefined && details.exitCode !== 0 ? details.exitCode : undefined;
  const heading = <>
    <ToolKindIcon kind={tool.kind} size={14} />
    <span className="activity-step-title" title={tool.title}>{tool.title}</span>
    <span className="activity-step-meta">
      {exit !== undefined && <span className="activity-step-exit" title={`The command exited with status ${exit}`}>exit {exit}</span>}
      <StateLabel state={state} />
    </span>
  </>;
  return <div className="activity-step" data-state={state}>
    {hasDetails ? <button type="button" className="activity-step-toggle" aria-expanded={open} onClick={() => setOpen((value) => !value)}>
      {heading}
      <ChevronRightIcon size={12} className={open ? "open" : ""} aria-hidden />
    </button> : <div className="activity-step-toggle activity-step-static">{heading}</div>}
    {open && hasDetails && <div className="activity-step-body">
      {details?.input && <ToolText label={tool.command ? "Command" : "Input"} text={details.input} language={tool.command ? "shell" : undefined} />}
      {details?.output && <ToolText label="Output" text={details.output} tail={details.outputTail} omitted={details.omittedLines} />}
      {details?.locations?.length ? <div className="activity-step-files" aria-label="Reported files">{details.locations.map((path, index) =>
        onOpenFile ? <button type="button" className="activity-file" key={`${index}:${path}`} title={path} onClick={() => onOpenFile(path)}><FileIcon size={13} />{path}</button>
          : <span key={`${index}:${path}`}>{path}</span>)}</div> : null}
      {details?.outputTail !== undefined && details.omittedLines ? <p className="muted">Showing the first {lineCount(details.output)} and last {lineCount(details.outputTail)} lines of the output. Only these are kept and copied.</p>
        : details?.truncated && <p className="muted">Preview shortened. Only the displayed text is copied.</p>}
    </div>}
  </div>;
}

function lineCount(text: string | undefined): number {
  return text ? text.replace(/\n$/u, "").split("\n").length : 0;
}

function ToolText({ label, text, language, tail, omitted }: { label: string; text: string; language?: string; tail?: string; omitted?: number }) {
  const gap = tail !== undefined && omitted ? `… ${omitted.toLocaleString()} ${omitted === 1 ? "line" : "lines"} not kept …` : undefined;
  return <div className="activity-tool-text">
    <div className="activity-tool-text-heading"><span>{label}</span><CopyButton text={gap ? `${text}\n${gap}\n${tail}` : text} label={`Copy ${label.toLowerCase()} preview`} /></div>
    <pre tabIndex={0} aria-label={`${label} preview`} data-shell={language === "shell" ? "true" : undefined}>
      {language === "shell" ? <span className="shell-prompt" aria-hidden>$ </span> : null}{highlight(text, language)}
      {gap ? <><span className="activity-tool-gap">{`\n${gap}\n`}</span>{highlight(tail!, language)}</> : null}
    </pre>
  </div>;
}
