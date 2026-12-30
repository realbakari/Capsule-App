import { AgentGlyph } from "../../shell/AgentGlyph";
import { CheckIcon } from "../../shell/icons";
import { AGENTS } from "../site-content";
import { Stage } from "../stage/Stage";
import type { Layout } from "../stage/layout";
import { Wire } from "./Wire";

/*
 * Capsule's mark, drawn large: the lines of twelve agents gather at one point
 * and open out again as the commits of one branch.
 */
/** Where a commit is: not begun, on its way in from its agent, on its way out to the branch, or there. */
export type Leg = "none" | "in" | "out" | "landed";
export interface FlowState {
  branch: number;
  /** The lines are drawn. */
  drawn: boolean;
  /** One for each commit, and the merge after them. */
  legs: readonly Leg[];
}

type Commit = readonly [agent: (typeof AGENTS)[number]["id"], title: string];
/** Three branches in turn, so that more than the first few agents are seen at work. */
export const BRANCHES: ReadonlyArray<readonly Commit[]> = [
  [["claude", "Email the customer"], ["codex", "Test split orders"], ["antigravity", "Fix the sender’s name"]],
  [["cursor", "Add a dark theme"], ["grok", "Raise the contrast"], ["opencode", "Remember the choice"]],
  [["copilot", "Limit sign-in attempts"], ["qwen", "Say when to try again"], ["kimi", "Test the reset"]],
];
/** Where your merge goes, after theirs. */
export const MERGE = 3;
export const NOTHING: readonly Leg[] = ["none", "none", "none", "none"];

const initial: FlowState = { branch: 0, drawn: false, legs: NOTHING };
const poster: FlowState = { branch: 0, drawn: true, legs: NOTHING.map(() => "landed") };

const SHAPE = {
  wide: { width: 1152, height: 440, top: 92, left: 48, gap: 96, waist: { x: 576, y: 226 }, node: (index: number) => ({ x: 174 + index * 268, y: 360 }) },
  compact: { width: 358, height: 432, top: 40, left: 14, gap: 30, waist: { x: 179, y: 128 }, node: (index: number) => ({ x: 24, y: 226 + index * 56 }) },
} as const;

function draw({ branch, drawn, legs }: FlowState, layout: Layout) {
  const { width, height, top, left, gap, waist, node } = SHAPE[layout];
  const compact = layout === "compact";
  const active = BRANCHES[branch]!.filter((_, index) => legs[index] === "in").map(([agent]) => agent);
  const landed = legs.filter((leg) => leg === "landed").length;
  const stops = [...BRANCHES[branch]!.map(([agent, title]) => ({ agent, title, by: AGENTS.find(({ id }) => id === agent)!.name })), { agent: undefined, title: "Merge into main", by: "You" }];
  const drop = (waist.y - top) * 0.55;
  const last = node(MERGE);
  const first = node(0);
  return <div className="sc flow-scene" data-layout={layout} data-drawn={drawn || undefined} data-merged={legs[MERGE] === "landed" || undefined}>
    <svg viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
      {AGENTS.map(({ id }, index) => {
        const x = left + index * gap;
        const lane = waist.x + (index - (AGENTS.length - 1) / 2) * (compact ? 1.6 : 2.6);
        return <Wire key={id} order={Math.abs(index - (AGENTS.length - 1) / 2)} on={active.includes(id)} d={`M${x} ${top} C${x} ${top + drop} ${lane} ${waist.y - drop} ${lane} ${waist.y}`} />;
      })}
      {stops.map((_, index) => {
        const { x, y } = node(index);
        const lane = waist.x + (index - 1.5) * 5;
        const reach = (first.y - waist.y) * 0.5;
        return <Wire key={index} order={14 + index * 2} on={legs[index] === "out"}
          d={`M${lane} ${waist.y} C${lane} ${waist.y + reach} ${x} ${first.y - 20 - reach} ${x} ${first.y - 20} V${y}`} />;
      })}
      <path className="flow-branch" d={compact ? `M${first.x} ${first.y} V${last.y}` : `M${first.x} ${first.y} H${last.x}`} pathLength={1} style={{ strokeDashoffset: 1 - Math.max(0, landed - 1) / MERGE }} />
    </svg>
    {AGENTS.map(({ id, name }, index) => <div key={id} className="flow-agent" data-on={active.includes(id) || undefined} style={{ left: left + index * gap }}><AgentGlyph id={id} name={name} size={compact ? 17 : 24} />{compact ? null : <span>{name}</span>}</div>)}
    <div className="flow-waist" data-on={legs.includes("out") || undefined} style={{ left: waist.x, top: waist.y }}><i className="empty-thread-mark" /></div>
    {stops.map(({ agent, by, title }, index) => {
      const { x, y } = node(index);
      return <div key={index} className="flow-commit" data-on={legs[index] === "landed" || undefined} data-you={!agent || undefined} style={{ left: x, top: y }}>
        <b>{agent ? <AgentGlyph id={agent} name={by} size={16} /> : <CheckIcon size={15} />}</b><span>{title}<small>{by}</small></span></div>;
    })}
  </div>;
}

const load = () => import("./scripts").then((module) => module.flow);

export function FlowScene() {
  return <Stage name="many agents, one branch" width={SHAPE.wide.width} height={SHAPE.wide.height} compactHeight={SHAPE.compact.height} initial={initial} poster={poster} load={load} loop
    label={`${AGENTS.map(({ name }) => name).join(", ")}, each with a line into Capsule. Claude Code, Codex and Antigravity CLI each add a commit to the same branch, and you merge it.`}>{draw}</Stage>;
}
