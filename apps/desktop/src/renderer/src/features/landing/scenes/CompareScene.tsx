import { AgentGlyph } from "../../shell/AgentGlyph";
import { ArchiveIcon, CheckIcon, ColumnsIcon, DiffIcon, GitMergeIcon, XIcon } from "../../shell/icons";
import { Reveal, Swap } from "../stage/Reveal";
import { Stage } from "../stage/Stage";
import type { Layout } from "../stage/layout";
import { Lines } from "./parts";

export interface CompareState {
  /** Which of the readings below is showing while they work. */
  tick: number;
  /** Candidates that have finished, Codex first. */
  finished: number;
  choice: "open" | "applying" | "kept";
}

const initial: CompareState = { tick: 0, finished: 0, choice: "open" };
const poster: CompareState = { tick: 3, finished: 2, choice: "kept" };

const PROMPT = "The cart counts three copies of a book as one item. Fix the count.";
/** What each has written so far: when, files, lines added and removed. */
const READINGS = {
  claude: [["1m 05s", 0, 0, 0], ["1m 48s", 1, 6, 1], ["2m 31s", 1, 11, 3], ["3m 20s", 2, 13, 3]],
  codex: [["1m 05s", 2, 21, 9], ["1m 48s", 4, 57, 28], ["2m 10s", 6, 88, 41], ["2m 10s", 6, 88, 41]],
} as const;
const CANDIDATES = [
  { id: "claude", name: "Claude Code", order: 2, time: "3m 48s", files: 2, added: 14, removed: 3, reply: "The badge now adds up each item’s quantity. I changed the count and its test, and nothing else.", keep: true },
  { id: "codex", name: "Codex", order: 1, time: "2m 10s", files: 6, added: 88, removed: 41, reply: "I moved the count into a new cart store and updated the five components that read it.", keep: false },
] as const;

function draw(state: CompareState, layout: Layout) {
  const kept = state.choice === "kept";
  const working = 2 - state.finished;
  return <div className="sc sc-window compare-scene" data-layout={layout}>
    <div className="sc-panel-head"><ColumnsIcon size={15} />Compare<XIcon size={15} /></div>
    <div className="cs-body">
      <div className="cs-prompt">{PROMPT}</div>
      <div className="cs-meta"><Swap show={kept ? 2 : working ? 0 : 1} items={[`2 agents · ${working || 1} working`, "2 agents", <>2 agents · <CheckIcon size={13} /> Kept Claude Code</>]} /></div>
      <div className="cs-cards">{CANDIDATES.map((item) => {
        const done = state.finished >= item.order;
        const won = kept && item.keep;
        const [time, files, added, removed] = done ? [item.time, item.files, item.added, item.removed] : READINGS[item.id][state.tick]!;
        return <div key={item.id} className="cs-card" data-kept={won || undefined} data-quiet={(kept && !item.keep) || undefined}>
          <div className="cs-head"><AgentGlyph id={item.id} name="" size={17} /><span><b>{item.name}</b><small>Default model</small></span>
            <span className="cs-badge" data-kept={won || undefined}><Swap show={won ? 2 : done ? 1 : 0} items={[<><i className="cs-live" />Working · {time}</>, `Done · ${item.time}`, <><CheckIcon size={12} />Kept</>]} /></span></div>
          <div className="cs-facts">
            <span>Changes</span><span>{files ? <>{files} {files === 1 ? "file" : "files"} <Lines added={added} removed={removed} /></> : <span className="sc-faint">No changes</span>}</span>
            <span>Checks</span><Swap show={done ? 1 : 0} items={[<span key="wait" className="sc-faint">Not run</span>, <span key="done" className="sc-add">Passed</span>]} />
          </div>
          <div className="cs-reply"><Swap show={done ? 1 : 0} items={[<span key="wait" className="sc-faint">Waiting for a reply…</span>, item.reply]} /></div>
          <div className="cs-actions" data-on={done || undefined}><span><DiffIcon size={13} />View diff</span>
            <span className="sc-button sc-button-main" data-target={item.keep ? "keep" : undefined} data-gone={won || undefined} data-dim={(kept || (state.choice === "applying" && item.keep)) || undefined}><GitMergeIcon size={13} /><Swap show={item.keep && state.choice !== "open" ? 1 : 0} items={["Keep this one", "Applying…"]} /></span></div>
        </div>;
      })}</div>
      <Reveal open={kept}><div className="cs-after"><span>The other candidate is still in the sidebar with its worktree.</span><span className="sc-chip"><ArchiveIcon size={13} />Set aside the others…</span></div></Reveal>
    </div>
  </div>;
}

const load = () => import("./scripts").then((module) => module.compare);

export function CompareScene() {
  return <Stage name="comparing two agents" width={820} height={420} compactHeight={626} initial={initial} poster={poster} load={load}
    label="Capsule’s Compare panel. Claude Code and Codex both work on a cart that miscounts items. Codex changes six files and Claude Code changes two; the checks pass for both. Claude Code’s smaller change is kept and applied to the project.">{draw}</Stage>;
}
