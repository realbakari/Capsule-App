import { AgentGlyph } from "../../shell/AgentGlyph";
import { ArchiveIcon, CheckIcon, ChevronDownIcon, ChevronRightIcon, CompareIcon, DiffIcon, DiffSquareIcon, GitMergeIcon, GlobeIcon, XIcon } from "../../shell/icons";
import { Reveal, Swap } from "../stage/Reveal";
import { Stage } from "../stage/Stage";
import type { Layout } from "../stage/layout";
import { CodeLine, Composer, Lines, LiveLine, Menu, Titlebar, type Code } from "./parts";
import { Browser, CartPage } from "./shop";

export interface CompareState {
  sent: boolean;
  panel: "browser" | "compare";
  /** Which of the readings below is showing while they work. */
  tick: number;
  /** Candidates that have finished, Codex first. */
  finished: number;
  by: "candidates" | "file";
  choice: "open" | "applying" | "kept";
  picking: boolean;
}

const initial: CompareState = { sent: false, panel: "browser", tick: 0, finished: 0, by: "candidates", choice: "open", picking: false };
const poster: CompareState = { ...initial, sent: true, panel: "compare", tick: 3, finished: 2, by: "file" };
const ending: CompareState = { ...poster, by: "candidates", panel: "browser", choice: "kept" };

const PROMPT = "The cart counts three copies of a book as one item. Fix the count.";
/** What each has written so far: when, files, lines added and removed. */
const READINGS = {
  claude: [["1m 05s", 0, 0, 0], ["1m 48s", 1, 6, 1], ["2m 31s", 1, 11, 3], ["3m 20s", 2, 13, 3]],
  codex: [["1m 05s", 2, 21, 9], ["1m 48s", 4, 57, 28], ["2m 10s", 6, 88, 41], ["2m 10s", 6, 88, 41]],
} as const;
const STEPS = ["Find where the badge gets its number", "Count copies instead of books", "Count copies instead of books", "Run the cart tests"] as const;
const REPLY = "The badge now adds up each book’s quantity. I changed the count and its test, and nothing else.";
const CANDIDATES = [
  { id: "claude", name: "Claude Code", order: 2, time: "3m 48s", files: 2, added: 14, removed: 3, tokens: "41k tokens", reply: REPLY, keep: true, code: [
    [1, " ", 'import { useCart } from "./useCart";'], [2, " ", ""],
    [3, " ", "export function CartBadge() {"], [4, " ", "  const { items } = useCart();"],
    [5, "-", "  const count = items.length;"], [5, "+", "  const count = items.reduce("], [6, "+", "    (sum, item) => sum + item.quantity, 0);"],
    [7, " ", "  if (!count) return null;"], [8, " ", "  return <b>{count}</b>;"], [9, " ", "}"]] },
  { id: "codex", name: "Codex", order: 1, time: "2m 10s", files: 6, added: 88, removed: 41, tokens: "96k tokens", reply: "I moved the count into a new cart store and updated the five components that read it.", keep: false, code: [
    [1, "-", 'import { useCart } from "./useCart";'], [1, "+", 'import { useStore } from "../store";'], [2, "+", 'import { cartCount } from "../store/cart";'], [3, " ", ""],
    [4, " ", "export function CartBadge() {"],
    [4, "-", "  const { items } = useCart();"], [5, "-", "  const count = items.length;"], [5, "+", "  const count = useStore(cartCount);"],
    [6, " ", "  if (!count) return null;"], [7, " ", "  return <b>{count}</b>;"], [8, " ", "}"]] },
] as const satisfies ReadonlyArray<{ code: readonly Code[] } & Record<string, unknown>>;

const PANELS = [
  { id: "review", name: "Review", icon: <DiffSquareIcon size={14} /> },
  { id: "browser", name: "Browser", icon: <GlobeIcon size={14} /> },
  { id: "compare", name: "Compare", icon: <CompareIcon size={14} /> },
] as const;

function Candidates({ state }: { state: CompareState }) {
  const kept = state.choice === "kept";
  return <div className="cs-cards">{CANDIDATES.map((item) => {
    const done = state.finished >= item.order;
    const won = kept && item.keep;
    const [time, files, added, removed] = done ? [item.time, item.files, item.added, item.removed] : READINGS[item.id][state.tick]!;
    return <div key={item.id} className="cs-card" data-kept={won || undefined} data-quiet={(kept && !item.keep) || undefined}>
      <div className="cs-head"><AgentGlyph id={item.id} name="" size={17} /><span><b>{item.name}</b><small>Default model</small></span>
        <span className="cs-badge" data-kept={won || undefined}><Swap show={won ? 2 : done ? 1 : 0} items={[<><i className="cs-live" />Working · {time}</>, `Done · ${item.time}`, <><CheckIcon size={12} />Kept</>]} /></span></div>
      <div className="cs-facts">
        <span>Changes</span><span>{files ? <>{files} {files === 1 ? "file" : "files"} <Lines added={added} removed={removed} /></> : <span className="sc-faint">No changes</span>}</span>
        <span>Checks</span><Swap show={done ? 1 : 0} items={[<span key="wait" className="sc-faint">Not run</span>, <span key="done" className="sc-add">Passed</span>]} />
        <span>Usage</span><Swap show={done ? 1 : 0} items={[<span key="wait" className="sc-faint">Not reported</span>, item.tokens]} />
      </div>
      <div className="cs-reply"><Swap show={done ? 1 : 0} items={[<span key="wait" className="sc-faint">Waiting for a reply…</span>, item.reply]} /></div>
      <div className="cs-actions" data-on={done || undefined}><span><DiffIcon size={13} />View diff</span>
        <span className="sc-button sc-button-main" data-target={item.keep ? "keep" : undefined} data-gone={won || undefined} data-dim={(kept || (state.choice === "applying" && item.keep)) || undefined}><GitMergeIcon size={13} /><Swap show={item.keep && state.choice !== "open" ? 1 : 0} items={["Keep this one", "Applying…"]} /></span></div>
    </div>;
  })}</div>;
}

function SameFile() {
  return <div className="cs-same">
    <div className="cs-file"><span>File</span><div className="sc-select"><code>src/cart/CartBadge.tsx · changed by 2</code><ChevronDownIcon size={13} /></div></div>
    <div className="cs-cards">{CANDIDATES.map(({ id, name, code }) => <div key={id}>
      <div className="cs-who"><AgentGlyph id={id} name="" size={14} />{name}</div>
      <div className="sc-diff"><div className="sc-diff-head"><span><span className="sc-faint">src/cart/</span>CartBadge.tsx</span></div>
        <div className="sc-diff-body">{code.map(([number, sign, text]) => <CodeLine key={`${number}${sign}`} number={number} sign={sign}>{text}</CodeLine>)}</div></div>
    </div>)}</div>
  </div>;
}

function draw(state: CompareState, layout: Layout) {
  const compact = layout === "compact";
  const kept = state.choice === "kept";
  const working = 2 - state.finished;
  const menu = <Menu className="cs-menu" on={state.picking} chosen={state.panel} items={PANELS} />;
  return <div className="sc sc-window compare-scene" data-layout={layout}>
    {compact ? null : <div className="sc-main">
      <Titlebar project="storefront"><Swap show={state.sent ? 1 : 0} items={["New conversation", "Cart count"]} /></Titlebar>
      <div className="sc-column">
        <div className="sc-thread">
          <div className="sc-prompt" data-on={state.sent || undefined}>{PROMPT}</div>
          <Reveal open={state.sent && working > 0}><LiveLine text={STEPS[state.tick]!} time={READINGS.claude[state.tick]![0]} /></Reveal>
          <Reveal open={!working}><div className="sc-worked">Worked for 3m · 7 steps<ChevronRightIcon size={13} /></div><div className="sc-reply">{REPLY}</div></Reveal>
        </div>
        <Composer draft={state.sent ? "" : PROMPT} placeholder={working ? "What should change now?" : "What’s next?"} working={state.sent && working > 0} branch="cart-count"
          agent={<Swap show={state.sent ? 1 : 0} items={[<span key="two" className="sw-agent"><AgentGlyph id="claude" name="" size={14} /><AgentGlyph id="codex" name="" size={14} />2 agents</span>, <span key="one" className="sw-agent"><AgentGlyph id="claude" name="" size={14} />Claude Code</span>]} />} />
      </div>
    </div>}
    <div className="sc-side-panel">
      <div className="sc-pane" data-on={state.panel === "browser" || undefined}><Browser address="/cart"><CartPage counted={kept} /></Browser></div>
      <div className="sc-pane" data-on={state.panel === "compare" || undefined}>
        <div className="sc-panel-head" data-target="switcher"><CompareIcon size={15} />Compare<ChevronDownIcon size={13} /><XIcon size={15} /></div>{menu}
        <div className="cs-body">
          <div className="cs-prompt">{PROMPT}</div>
          <div className="cs-meta"><Swap show={kept ? 2 : working ? 0 : 1} items={[`2 agents · ${working || 1} working`, "2 agents", <>2 agents · <CheckIcon size={13} /> Kept Claude Code</>]} />
            <span className="cs-modes"><span data-target="candidates" data-on={state.by === "candidates" || undefined}>Candidates</span><span data-target="file" data-on={state.by === "file" || undefined}>Same file</span></span></div>
          <Reveal open={kept}><div className="cs-after"><span>The other candidate is still in the sidebar with its worktree.</span><span className="sc-chip"><ArchiveIcon size={13} />Set aside the others…</span></div></Reveal>
          <div className="cs-views"><div className="sc-pane" data-on={state.by === "candidates" || undefined}><Candidates state={state} /></div><div className="sc-pane" data-on={state.by === "file" || undefined}><SameFile /></div></div>
        </div>
      </div>
    </div>
  </div>;
}

const load = () => import("./scripts").then((module) => module.compare);

export function CompareScene() {
  return <Stage name="comparing two agents" width={1152} height={548} compactHeight={626} initial={initial} poster={poster} ending={ending} load={load}
    label="A bookshop’s cart holds three copies of a book, and its badge says 1. Claude Code and Codex are both asked to fix it. The Compare panel shows how each changed the same file: Claude Code corrected one line, and Codex moved the count into a new store. Claude Code’s change is kept, and the badge in the browser says 3.">{draw}</Stage>;
}
