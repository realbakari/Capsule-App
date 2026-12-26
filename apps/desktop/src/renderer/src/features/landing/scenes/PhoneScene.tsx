import { AgentGlyph } from "../../shell/AgentGlyph";
import { ChevronRightIcon, DiffIcon, MoreHorizontalIcon, PlusIcon, SearchIcon, TerminalIcon } from "../../shell/icons";
import { Phone } from "../stage/Phone";
import { Reveal, Swap } from "../stage/Reveal";
import { Stage } from "../stage/Stage";
import type { Layout } from "../stage/layout";
import { Approval, Composer, LiveLine, Step, Titlebar } from "./parts";

export interface PhoneState {
  asking: boolean;
  allowed: boolean;
  steps: number;
  live: string;
}

export const PHONE_STEPS = ["Find where orders are read", "Add the orders table", "Apply the migration", "Run the order tests"] as const;
const initial: PhoneState = { asking: false, allowed: false, steps: 1, live: PHONE_STEPS[1] };
const poster: PhoneState = { asking: false, allowed: true, steps: 3, live: PHONE_STEPS[3] };

const ICONS = [<SearchIcon key="0" size={14} />, <DiffIcon key="1" size={14} />, <TerminalIcon key="2" size={14} />];
const COMMAND = "pnpm db:migrate";
const REASON = "The order tests read the new table.";

function draw(state: PhoneState, layout: Layout) {
  const compact = layout === "compact";
  const steps = PHONE_STEPS.slice(0, 3).map((step, index) => <Reveal key={step} open={state.steps > index}><Step icon={ICONS[index]}>{step}</Step></Reveal>);
  const live = <Reveal open={Boolean(state.live)}><LiveLine text={state.live} /></Reveal>;
  return <div className="sc phone-scene" data-layout={layout}>
    <div className="sc-window">
      <div className="sc-main">
        <Titlebar project="storefront" bare>Orders table</Titlebar>
        {compact ? <div className="ps-now"><LiveLine text={state.live || "Waiting for your approval"} /></div> : <div className="sc-column">
          <div className="sc-thread">
            <div className="sc-prompt" data-on="">Store each order so people can see past ones.</div>
            {steps}
            <Reveal open={state.asking}><Approval command={COMMAND} project="storefront" agent="Claude Code" reason={REASON} pressed={state.allowed} /></Reveal>
            {live}
          </div>
          <Composer draft="" placeholder="What should change now?" working branch="orders-table" />
        </div>}
      </div>
    </div>
    <Phone width={compact ? 292 : 304}>
      <div className="ph-bar"><span className="ph-round"><ChevronRightIcon size={22} style={{ rotate: "180deg" }} /></span><span><b>Orders table</b><small><Swap show={state.asking ? 1 : 0} items={["storefront", <span key="ask" className="ph-ask">Needs you</span>]} /></small></span><span className="ph-round"><MoreHorizontalIcon size={20} /></span></div>
      <div className="ph-thread">
        <div className="ph-prompt">Store each order so people can see past ones.</div>
        {steps}
        <Reveal open={state.asking}><div className="ph-card">
          <div className="ph-sentence">Run <code>{COMMAND}</code> in storefront</div>
          <div className="ph-why"><AgentGlyph id="claude" name="" size={15} /><span>Claude Code: {REASON}</span></div>
          <div className="ph-actions"><span>Deny</span><span data-target="allow" data-main="">Allow once</span><span><MoreHorizontalIcon size={20} /></span></div>
        </div></Reveal>
        {live}
      </div>
      <div className="ph-composer"><span className="ph-round"><PlusIcon size={20} /></span><span>Add to this turn</span></div>
    </Phone>
  </div>;
}

const load = () => import("./scripts").then((module) => module.phone);

export function PhoneScene() {
  return <Stage name="answering from an iPhone" width={820} height={520} compactHeight={560} touch initial={initial} poster={poster} load={load}
    label="Capsule on a computer with an iPhone in front of it, both showing one conversation. The agent asks to run a database migration. Allow once is tapped on the iPhone, the request clears on both, and the agent goes on to run the tests on the computer.">{draw}</Stage>;
}
