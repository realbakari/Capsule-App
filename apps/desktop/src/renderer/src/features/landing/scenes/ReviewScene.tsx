import { ChevronDownIcon, DiffSquareIcon, PlusIcon, XIcon } from "../../shell/icons";
import { Reveal } from "../stage/Reveal";
import { Stage } from "../stage/Stage";
import type { Layout } from "../stage/layout";
import { CodeLine, Composer, Lines, LiveLine, Titlebar } from "./parts";

export interface ReviewState {
  /** The pointer is on the line, which offers a note. */
  over: boolean;
  note: "none" | "writing" | "saved" | "sent";
  text: string;
  draft: string;
  asked: boolean;
  working: boolean;
  fixed: boolean;
  /** The phone design shows one pane at a time. */
  pane: "review" | "thread";
}

export const NOTE = "Say how many seconds are left, not a fixed 60.";
export const BLOCK = `Review comments:\n- src/middleware/rateLimit.ts:14 — ${NOTE}`;

const initial: ReviewState = { over: false, note: "none", text: "", draft: "", asked: false, working: false, fixed: false, pane: "review" };
const poster: ReviewState = { over: false, note: "sent", text: NOTE, draft: "", asked: true, working: false, fixed: true, pane: "review" };

function draw(state: ReviewState, layout: Layout) {
  const compact = layout === "compact";
  return <div className="sc sc-window review-scene" data-layout={layout} data-pane={state.pane}>
    <div className="sc-main rs-thread">
      <Titlebar project="ledger-api" compact>Checkout rate limit</Titlebar>
      <div className="rs-log">
        <div className="sc-reply">Requests over the limit now get a <code>429</code> with a <code>Retry-After</code> header.</div>
        <Reveal open={state.asked}><div className="rs-ask">{BLOCK}</div></Reveal>
        <Reveal open={state.working}><LiveLine text="Work out the seconds left" time="6s" /></Reveal>
        <Reveal open={state.fixed}><div className="sc-reply"><code>Retry-After</code> now gives the seconds until the limit resets.</div></Reveal>
      </div>
      <Composer draft={state.draft} placeholder={state.working ? "What should change now?" : "What’s next?"} working={state.working} />
    </div>
    <div className="rs-review">
      <div className="sc-panel-head"><DiffSquareIcon size={15} />Review<ChevronDownIcon size={13} />{compact ? null : <code>checkout-rate-limit</code>}<XIcon size={15} /></div>
      <div className="sc-review-body">
        <div className="sc-diff">
          <div className="sc-diff-head"><span><span className="sc-faint">src/middleware/</span>rateLimit.ts</span><Lines added={20} removed={0} /></div>
          <div className="sc-diff-body">
            <CodeLine number={11} sign="+">{"const window = windows.get(id);"}</CodeLine>
            <CodeLine number={12} sign="+">{"if (window.count >= limit) {"}</CodeLine>
            <CodeLine number={13} sign="+">{"  const left = window.resetAt - now;"}</CodeLine>
            <div className="rs-line" data-target="line" data-over={state.over || undefined} data-fixed={state.fixed || undefined}>
              <span className="rs-plus" data-target="plus"><PlusIcon size={12} /></span>
              <div className="rs-versions">
                <div data-on={state.fixed ? undefined : ""}><CodeLine number={14} sign="+">{'  res.set("Retry-After", "60");'}</CodeLine></div>
                <div data-on={state.fixed ? "" : undefined}><CodeLine number={14} sign="+">{'  res.set("Retry-After", seconds(left));'}</CodeLine></div>
              </div>
            </div>
            <Reveal open={state.note === "writing" || state.note === "saved"}><div className="rs-note">
              <div className="rs-field" data-saved={state.note === "saved" || undefined}>{state.text || <span className="sc-faint">Leave a note for the agent</span>}{state.note === "writing" ? <i className="sc-caret" /> : null}</div>
              <Reveal open={state.note === "writing"}><div className="rs-buttons"><span className="sc-button">Cancel</span><span className="sc-button sc-button-main" data-target="add">Add note</span></div></Reveal>
            </div></Reveal>
            <CodeLine number={15} sign="+">{"  return res.status(429).end();"}</CodeLine>
            <CodeLine number={16} sign="+">{"}"}</CodeLine>
            <CodeLine number={17} sign="+">{"window.count += 1;"}</CodeLine>
            <CodeLine number={18} sign="+">{"return next();"}</CodeLine>
            <CodeLine number={19} sign="+">{"};"}</CodeLine>
          </div>
        </div>
        <div className="sc-diff">
          <div className="sc-diff-head"><span><span className="sc-faint">src/routes/</span>checkout.ts</span><Lines added={5} removed={1} /></div>
          <div className="sc-diff-body">
            <CodeLine number={6}>{"export const checkout = Router();"}</CodeLine>
            <CodeLine number={7} sign="+">{"const perAccount = rateLimit({"}</CodeLine>
            <CodeLine number={8} sign="+">{"  limit: 10, windowMs: 60_000,"}</CodeLine>
            <CodeLine number={9} sign="+">{"});"}</CodeLine>
            <CodeLine number={10}>{""}</CodeLine>
            <CodeLine number={11}>{'checkout.post("/checkout", requireAccount,'}</CodeLine>
          </div>
        </div>
      </div>
      <Reveal open={state.note === "saved"} className="rs-tray"><div><span>1 note</span><span className="sc-button">Discard</span><span className="sc-button sc-button-main" data-target="attach">Add to message</span></div></Reveal>
    </div>
  </div>;
}

const load = () => import("./scripts").then((module) => module.review);

export function ReviewScene() {
  return <Stage name="a note on a line" width={820} height={420} compactHeight={480} initial={initial} poster={poster} load={load}
    label="Review beside a conversation. A note on line 14 asks for the seconds left instead of a fixed 60. The note is added to the message and sent, and the agent changes that line.">{draw}</Stage>;
}
