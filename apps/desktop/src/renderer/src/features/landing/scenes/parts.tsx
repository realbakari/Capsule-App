/*
 * The pieces of Capsule's window the scenes are drawn from. They follow the
 * app's own labels, order and icons; nothing here is interactive.
 */
import type { ReactNode } from "react";
import { AgentGlyph } from "../../shell/AgentGlyph";
import { ProjectMark } from "../../shell/ProjectMark";
import { ArrowUpIcon, ChartIcon, CheckIcon, ChevronRightIcon, GitBranchIcon, ListIcon, MessageSquareIcon, MicIcon, PanelLeftIcon, PanelRightIcon, PaperclipIcon, SearchIcon, SettingsIcon, ShieldCheckIcon, TerminalIcon } from "../../shell/icons";
import { AGENTS } from "../site-content";
import { Reveal, Swap } from "../stage/Reveal";

export interface ThreadRow { project: string; title: string; agent: (typeof AGENTS)[number]["id"]; when: ReactNode; /** Another agent's work that finishes while the scene plays: its turn to. */ done?: number; }

/** Conversations that sit beside whichever one a scene is about. */
export const OTHER_THREADS: readonly ThreadRow[] = [
  { project: "storefront", title: "Dark mode", agent: "codex", when: "2h", done: 1 },
  { project: "help-center", title: "Order history pages", agent: "antigravity", when: "2h", done: 2 },
  { project: "ledger-api", title: "Flaky timezone test", agent: "cursor", when: "1d" },
  { project: "help-center", title: "React 19 upgrade", agent: "claude", when: "2d" },
  { project: "ledger-api", title: "Webhook retries", agent: "claude", when: "3d" },
];

function Row({ row, selected, others = Infinity }: { row: ThreadRow; selected?: boolean; others?: number }) {
  return <div className="sc-row" data-selected={selected || undefined}>
    <ProjectMark name={row.project} /><span className="sc-row-title">{row.title}</span><AgentGlyph id={row.agent} name="" size={12} /><span className="sc-row-when">{row.done === undefined ? row.when : <Swap show={others < row.done ? 0 : 1} items={[<span key="on" className="sc-working">Working</span>, <span key="done" className="sc-done"><CheckIcon size={12} />Done</span>]} />}</span>
  </div>;
}

export function Sidebar({ row, joined = true, others }: { row: ThreadRow; joined?: boolean; /** How many of the other agents have finished. All, unless said. */ others?: number }) {
  return <div className="sc-sidebar">
    <div className="sc-sidebar-top"><span className="sc-lights"><i /><i /><i /></span><PanelLeftIcon size={15} /></div>
    <div className="sc-search"><SearchIcon size={14} />Search<ListIcon size={14} /></div>
    <div className="sc-rows">
      <Reveal open={joined}><Row row={row} selected /></Reveal>
      {OTHER_THREADS.map((item) => <Row key={item.title} row={item} others={others} />)}
    </div>
    <div className="sc-projects">Projects<span>3</span><ChevronRightIcon size={13} /></div>
    <div className="sc-sidebar-foot"><SettingsIcon size={15} /><MessageSquareIcon size={15} /><ChartIcon size={15} /></div>
  </div>;
}

export function Titlebar({ project, children, compact, bare }: { project: string; children: ReactNode; compact?: boolean; bare?: boolean }) {
  return <div className="sc-titlebar">
    {bare ? <span className="sc-lights"><i /><i /><i /></span> : null}
    {compact ? <PanelLeftIcon size={16} /> : <><ProjectMark name={project} /><span className="sc-muted">{project}</span><span className="sc-faint">/</span></>}
    <span className="sc-titlebar-name">{children}</span>
    {bare ? null : <span className="sc-titlebar-tools">{compact ? null : <><ListIcon size={16} /><TerminalIcon size={16} /></>}<PanelRightIcon size={16} /></span>}
  </div>;
}

export function Composer({ draft, placeholder, caret, changed, branch, working, agent }: {
  draft: string; placeholder: string; caret?: boolean; changed?: number; branch?: string; working?: boolean; agent?: ReactNode;
}) {
  return <div className="sc-composer-area">
    <div className="sc-composer">
      <div className="sc-composer-text">{draft ? <span>{draft}</span> : null}{caret ? <i className="sc-caret" /> : null}{draft ? null : <span className="sc-faint">{placeholder}</span>}</div>
      <div className="sc-composer-tools"><PaperclipIcon size={15} />
        <span className="sc-model" data-target="agent">{agent ?? <><AgentGlyph id="claude" name="" size={14} />Claude Code</>}</span><MicIcon size={15} />
        <span className="sc-send" data-target="send" data-ready={Boolean(draft) || undefined} data-working={(working && !draft) || undefined}><ArrowUpIcon size={15} /><i /></span>
      </div>
    </div>
    <div className="sc-composer-foot">
      <span className="sc-branch" data-target="branch" data-on={branch ? "" : undefined}><GitBranchIcon size={13} />{branch}<b data-on={changed ? "" : undefined}>{changed || 3} changed</b></span>
      <span className="sc-permission"><ShieldCheckIcon size={13} />Auto</span>
    </div>
  </div>;
}

export function Step({ icon, children, added, removed }: { icon: ReactNode; children: ReactNode; added?: number; removed?: number }) {
  return <div className="sc-step">{icon}<span>{children}</span>{added === undefined ? null : <Lines added={added} removed={removed ?? 0} />}</div>;
}

export function Lines({ added, removed }: { added: number; removed: number }) {
  return <span className="sc-lines"><span className="sc-add">+{added}</span> <span className="sc-del">−{removed}</span></span>;
}

/** The one line that says what the agent is doing now. */
export function LiveLine({ text, time }: { text: string; time?: string }) {
  return <div className="sc-live"><i /><span key={text}>{text}</span>{time ? <time>{time}</time> : null}</div>;
}

export function Approval({ command, project, agent, reason, pressed }: { command: string; project: string; agent: string; reason: string; pressed: boolean }) {
  return <div className="sc-approval">
    <div className="sc-approval-head">Run <code>{command}</code> in {project}</div>
    <div className="sc-approval-foot">
      <span className="sc-approval-why"><b>{agent}</b>{reason}</span>
      <span className="sc-buttons" data-busy={pressed || undefined}><span className="sc-button">Deny</span><span className="sc-button sc-button-main" data-target="approve"><Swap show={pressed ? 1 : 0} items={["Approve once", "Approving…"]} /></span></span>
    </div>
  </div>;
}

/** A short list that opens from a control, with a tick beside what is in use. */
export function Menu({ className, on, chosen, items }: { className: string; on: boolean; chosen: string; items: ReadonlyArray<{ id: string; name: string; icon: ReactNode }> }) {
  return <div className={`sc-menu ${className}`} data-on={on || undefined}>{items.map(({ id, name, icon }) => <div key={id} data-target={id} data-over={id === chosen || undefined}>{icon}{name}{id === chosen ? <CheckIcon size={13} /> : null}</div>)}</div>;
}

/** A line of a diff: its number, what changed, and its text. */
export type Code = readonly [number: number, sign: "+" | "-" | " ", text: string];

const TOKENS = /("[^"]*")|\b(const|export|import|from|async|await|return|if|for|of|new)\b|\b(\d[\d_]*)\b/gu;
/** Colours strings, keywords and numbers, which is all a few lines need. */
function colored(code: string): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0;
  for (const match of code.matchAll(TOKENS)) {
    out.push(code.slice(last, match.index), <span key={match.index} className={match[1] ? "sc-string" : match[2] ? "sc-keyword" : "sc-number"}>{match[0]}</span>);
    last = match.index + match[0].length;
  }
  out.push(code.slice(last));
  return out;
}

/** One line of a diff. `sign` is what changed; the number is the line's own. */
export function CodeLine({ number, sign = " ", children }: { number?: number; sign?: "+" | "-" | " "; children: string }) {
  return <div className="sc-code" data-sign={sign === " " ? undefined : sign}><i>{number}</i><b>{sign === "-" ? "−" : sign}</b><span>{colored(children)}</span></div>;
}
