import { AgentGlyph } from "../../shell/AgentGlyph";
import { AlertTriangleIcon, ChevronRightIcon } from "../../shell/icons";
import { Reveal, Swap } from "../stage/Reveal";
import { Stage } from "../stage/Stage";
import type { Layout } from "../stage/layout";
import { Composer, LiveLine, Menu, Sidebar, Titlebar } from "./parts";
import { Browser, ShippedEmail } from "./shop";

export interface SwitchState {
  /** The first agent's turn: still going, or ended by its plan's limit. */
  stopped: boolean;
  picking: boolean;
  agent: "claude" | "codex";
  draft: string;
  asked: boolean;
  live: string;
  done: boolean;
  /** How many parts of the email are finished. */
  built: number;
  /** The phone design shows one pane at a time. */
  pane: "thread" | "browser";
}

export const CARRY_ON = "Carry on from here.";
const initial: SwitchState = { stopped: false, picking: false, agent: "claude", draft: "", asked: false, live: "", done: false, built: 0, pane: "thread" };
const poster: SwitchState = { ...initial, stopped: true, agent: "codex", asked: true, done: true, built: 4, pane: "browser" };

const AGENTS = [{ id: "claude", name: "Claude Code" }, { id: "codex", name: "Codex" }, { id: "antigravity", name: "Antigravity CLI" }] as const;

function draw(state: SwitchState, layout: Layout) {
  const compact = layout === "compact";
  const working = !state.stopped || Boolean(state.live);
  const when = working ? <span className="sc-working">Working</span> : state.done ? "now" : <span className="sc-del">Failed</span>;
  return <div className="sc sc-window switch-scene" data-layout={layout} data-pane={state.pane}>
    {compact ? null : <Sidebar row={{ project: "storefront", title: "Shipping emails", agent: state.asked ? "codex" : "claude", when }} />}
    <div className="sc-main">
      <Titlebar project="storefront" compact={compact}>Shipping emails</Titlebar>
      <div className="sc-column">
        <div className="sc-thread">
          <div className="sc-prompt" data-on="">Email the customer when an order ships.</div>
          <Reveal open={!state.stopped}><LiveLine text="Write the shipping email" time="6m 02s" /></Reveal>
          <Reveal open={state.stopped}><div className="sc-worked">Failed after 6m · 9 steps<ChevronRightIcon size={13} /></div>
            <div className="sw-limit"><AlertTriangleIcon size={13} /><span>Usage limit reached. It resets at 4:10 PM.</span></div></Reveal>
          <Reveal open={state.asked}><div className="sc-prompt" data-on="">{CARRY_ON}</div></Reveal>
          <Reveal open={Boolean(state.live)}><LiveLine text={state.live} time="8s" /></Reveal>
          <Reveal open={state.done}>
            <div className="sc-worked">Worked for 3m · 6 steps<ChevronRightIcon size={13} /></div>
            <div className="sc-reply">The email is finished and goes out once per order. I tested one that ships in two boxes.</div>
          </Reveal>
        </div>
        <Menu className="sw-menu" on={state.picking} chosen={state.agent} items={AGENTS.map(({ id, name }) => ({ id, name, icon: <AgentGlyph id={id} name="" size={14} /> }))} />
        <Composer draft={state.draft} placeholder={working ? "What should change now?" : "What’s next?"} working={working} branch="shipping-emails"
          agent={<Swap show={state.agent === "codex" ? 1 : 0} items={AGENTS.slice(0, 2).map(({ id, name }) => <span key={id} className="sw-agent"><AgentGlyph id={id} name="" size={14} />{name}</span>)} />} />
      </div>
    </div>
    <div className="sc-side-panel"><Browser address="/emails/shipped"><ShippedEmail built={state.built} /></Browser></div>
  </div>;
}

const load = () => import("./scripts").then((module) => module.switching);

export function SwitchScene() {
  return <Stage name="another agent takes over" width={1152} height={612} compactHeight={560} initial={initial} poster={poster} load={load}
    label="Claude Code reaches its usage limit with a shipping email half written; the browser beside the conversation still shows the gaps. Codex is picked in the message box of the same conversation and asked to carry on. It fills in the customer’s name and both boxes, and the email is finished.">{draw}</Stage>;
}
