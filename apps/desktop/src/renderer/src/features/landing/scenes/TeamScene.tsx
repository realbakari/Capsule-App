import type { CSSProperties } from "react";
import { AgentGlyph } from "../../shell/AgentGlyph";
import { CheckIcon } from "../../shell/icons";
import { Reveal, Swap } from "../stage/Reveal";
import { Stage } from "../stage/Stage";
import type { Layout } from "../stage/layout";
import { Lines } from "./parts";
import { Wire } from "./Wire";

export interface TeamState {
  goal: boolean;
  /** What the lead is doing: nothing yet, splitting, waiting, finished. */
  lead: 0 | 1 | 2 | 3;
  /** Teammates that have their part, and those that are done with it. */
  given: number;
  done: readonly number[];
  /** Codex's message to Cursor: not sent, on its way, read. */
  told: 0 | 1 | 2;
  ask: "none" | "waiting" | "answered";
  /** The signal on its way: from you, to one teammate, or back again. */
  signal?: "goal" | "split" | "asking" | "question" | "answer" | "answered" | "report";
}

const initial: TeamState = { goal: false, lead: 0, given: 0, done: [], told: 0, ask: "none" };
const poster: TeamState = { goal: true, lead: 2, given: 3, done: [0], told: 2, ask: "waiting" };
const ending: TeamState = { goal: true, lead: 3, given: 3, done: [0, 1, 2], told: 2, ask: "answered" };

const MATES = [
  { id: "codex", name: "Codex", part: "Checkout", work: "Move the charge call", lines: [46, 31] },
  { id: "cursor", name: "Cursor", part: "Tests", work: "Cover both routes", lines: [84, 0] },
  { id: "antigravity", name: "Antigravity CLI", part: "Refunds", work: "Move the refund route", lines: [28, 19] },
] as const;
/** The teammate with a question. */
const ASKER = 2;

interface Box { x: number; y: number; w: number; h: number }
const SHAPE: Record<Layout, { width: number; height: number; you: Box; lead: Box; mate: (index: number) => Box }> = {
  wide: { width: 1152, height: 420, you: { x: 0, y: 92, w: 336, h: 216 }, lead: { x: 416, y: 105, w: 324, h: 210 }, mate: (index) => ({ x: 836, y: 26 + index * 130, w: 316, h: 108 }) },
  compact: { width: 358, height: 742, you: { x: 0, y: 0, w: 358, h: 176 }, lead: { x: 24, y: 212, w: 334, h: 210 }, mate: (index) => ({ x: 24, y: 454 + index * 96, w: 334, h: 84 }) },
};
const at = ({ x, y, w, h }: Box): CSSProperties => ({ left: x, top: y, width: w, height: h });

/** The middle of a part's row in the lead's card. */
const rowAt = (lead: Box, index: number) => lead.y + 71 + index * 32;

/** From a part in the lead's card to whoever has it: across on a wide page, down a spine on a phone. */
function toMate(layout: Layout, lead: Box, mate: Box, index: number) {
  const y = mate.y + mate.h / 2;
  if (layout === "compact") return `M${lead.x} ${lead.y + 28} H22 Q10 ${lead.y + 28} 10 ${lead.y + 40} V${y - 12} Q10 ${y} 22 ${y} H${mate.x}`;
  const from = { x: lead.x + lead.w, y: rowAt(lead, index) };
  const middle = (from.x + mate.x) / 2;
  return `M${from.x} ${from.y} C${middle} ${from.y} ${middle} ${y} ${mate.x} ${y}`;
}

function draw(state: TeamState, layout: Layout) {
  const { width, height, you, lead, mate } = SHAPE[layout];
  const { signal } = state;
  const spine = layout === "compact" ? `M${lead.x + 60} ${you.h} V${lead.y}` : `M${you.w} ${lead.y + lead.h / 2} H${lead.x}`;
  return <div className="sc team-scene" data-layout={layout} data-split={state.lead > 0 || undefined}>
    <svg viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
      <Wire d={spine} on={signal === "goal" || signal === "answer" || signal === "question"} back={signal === "question"} />
      {MATES.map(({ id }, index) => <Wire key={id} order={8 + index * 2} d={toMate(layout, lead, mate(index), index)}
        on={signal === "split" || signal === "report" || ((signal === "asking" || signal === "answered") && index === ASKER)} back={signal === "asking" || signal === "report"} />)}
    </svg>
    {/* Grows with what is said in it, and stays on its line. */}
    <div className="tm-you" style={layout === "compact" ? { left: 0, bottom: height - you.h, width } : { left: 0, top: lead.y + lead.h / 2, width: you.w, translate: "0 -50%" }}>
      <div className="tm-name">You</div>
      <div className="tm-said" data-on={state.goal || undefined}>Move checkout to the new payments API.</div>
      <Reveal open={state.ask !== "none"}><div className="tm-asked"><b>{MATES[ASKER].name} asks</b>Keep the old refund route for a week?</div></Reveal>
      <Reveal open={state.ask === "answered"}><div className="tm-said" data-on="">Yes, for a week.</div></Reveal>
    </div>
    <div className="tm-card tm-lead" data-on={state.lead > 0 || undefined} style={layout === "compact" ? { left: lead.x, top: lead.y, width: lead.w } : { left: lead.x, top: lead.y + lead.h / 2, width: lead.w, translate: "0 -50%" }}>
      <div className="tm-head"><AgentGlyph id="claude" name="Claude Code" size={18} /><b>Claude Code</b><small>Lead</small></div>
      <Reveal open={state.lead > 0}><div className="tm-parts">{MATES.map(({ id, name, part }, index) => {
        const done = state.done.includes(index);
        return <div key={id} data-done={done || undefined}><Swap show={done ? 2 : state.given > index ? 1 : 0} items={[<i key="open" />, <i key="on" data-live="" />, <CheckIcon key="done" size={15} />]} />{part}<AgentGlyph id={id} name={name} size={14} /></div>;
      })}</div></Reveal>
      <div className="tm-doing" data-live={state.lead === 1 || state.lead === 2 || undefined}><Swap show={state.lead} items={["Waiting for a goal", "Split the work in three", "Read what comes back", <><CheckIcon size={14} />The parts fit together<Lines added={158} removed={50} /></>]} /></div>
    </div>
    {MATES.map(({ id, name, part, work, lines }, index) => {
      const given = state.given > index;
      const done = state.done.includes(index);
      const asks = index === ASKER && state.ask === "waiting";
      return <div key={id} className="tm-card" data-on={given || undefined} data-asks={asks || undefined} style={at(mate(index))}>
        <div className="tm-head"><AgentGlyph id={id} name={name} size={18} /><b>{name}</b><small>{part}</small></div>
        <div className="tm-doing" data-live={(given && !done && !asks) || undefined}><Swap show={asks ? 2 : done ? 3 : index === 1 && state.told === 2 ? 4 : given ? 1 : 0} items={["Not started", work, "Needs you", <><CheckIcon size={14} />Done<Lines added={lines[0]} removed={lines[1]} /></>, "Check the amounts in cents"]} /></div>
      </div>;
    })}
    <div className="tm-told" data-told={state.told} style={{ left: mate(0).x + mate(0).w - 236, top: (mate(0).y + mate(0).h + mate(1).y) / 2 }}><AgentGlyph id="codex" name="Codex" size={13} />Amounts are in cents now.</div>
  </div>;
}

const load = () => import("./scripts").then((module) => module.team);

export function TeamScene() {
  return <Stage name="a team on one goal" width={SHAPE.wide.width} height={SHAPE.wide.height} compactHeight={SHAPE.compact.height} initial={initial} poster={poster} ending={ending} load={load}
    label="You ask for checkout to move to a new payments API. Claude Code leads and splits the work between Codex, Cursor and Antigravity CLI. Codex tells Cursor that amounts are now in cents. Antigravity CLI asks you whether to keep the old refund route, you answer, and all three parts are finished.">{draw}</Stage>;
}
