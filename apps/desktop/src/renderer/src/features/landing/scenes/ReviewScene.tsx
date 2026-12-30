import { ChevronDownIcon, ChevronRightIcon, DiffSquareIcon, PlusIcon, XIcon } from "../../shell/icons";
import { Reveal } from "../stage/Reveal";
import { Stage } from "../stage/Stage";
import type { Layout } from "../stage/layout";
import { CodeLine, Composer, Lines, LiveLine, Titlebar, type Code } from "./parts";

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

export const NOTE = "Yen has no cents, so ¥1,200 would show as ¥12.";
export const BLOCK = `Review comments:\n- src/lib/price.ts:4 — ${NOTE}`;

const initial: ReviewState = { over: false, note: "none", text: "", draft: "", asked: false, working: false, fixed: false, pane: "review" };
const poster: ReviewState = { ...initial, note: "sent", text: NOTE, asked: true, fixed: true };

const PRICE_BEFORE: readonly Code[] = [[1, "-", "export function price(cents) {"], [2, "-", "  return `$${(cents / 100).toFixed(2)}`;"], [3, " ", "}"]];
const TEST_BEFORE: readonly Code[] = [[8, "-", '  expect(price(1999)).toBe("$19.99");'], [9, " ", "});"]];

const code = (lines: readonly Code[]) => lines.map(([number, sign, text]) => <CodeLine key={number} number={number} sign={sign}>{text}</CodeLine>);

function draw(state: ReviewState, layout: Layout) {
  const compact = layout === "compact";
  // One column on a phone, where what was there before comes first.
  const before = (lines: readonly Code[]) => <div>{code(compact ? lines.filter(([, sign]) => sign === "-") : lines)}</div>;
  const added = state.fixed ? 1 : 0;
  return <div className="sc sc-window review-scene" data-layout={layout} data-pane={state.pane}>
    <div className="sc-main">
      <Titlebar project="storefront" compact={compact}>Prices in any currency</Titlebar>
      <div className="sc-column">
        <div className="sc-thread">
          <div className="sc-prompt" data-on="">Show prices in the shopper’s currency.</div>
          <div className="sc-worked">Worked for 4m · 8 steps<ChevronRightIcon size={13} /></div>
          <div className="sc-reply">Prices now follow the shopper’s currency. Dollars and euros are tested.</div>
          <Reveal open={state.asked}><div className="sc-prompt rs-ask" data-on="">{BLOCK}</div></Reveal>
          <Reveal open={state.working}><LiveLine text="Leave yen and won undivided" time="6s" /></Reveal>
          <Reveal open={state.fixed}><div className="sc-reply">Right. Yen and won are no longer divided by 100, and ¥1,200 has a test of its own.</div></Reveal>
        </div>
        <Composer draft={state.draft} placeholder={state.working ? "What should change now?" : "What’s next?"} working={state.working} branch={compact ? undefined : "any-currency"} />
      </div>
    </div>
    <div className="sc-side-panel">
      <div className="sc-panel-head"><DiffSquareIcon size={15} />Review<ChevronDownIcon size={13} />{compact ? null : <code>any-currency</code>}<XIcon size={15} /></div>
      <div className="sc-review-body">
        <div className="sc-diff">
          <div className="sc-diff-head"><span><span className="sc-faint">src/lib/</span>price.ts</span><Lines added={5 + 2 * added} removed={2} /></div>
          <div className="sc-diff-body rs-split">
            {before(PRICE_BEFORE)}
            <div>
              {code([[1, "+", "export function price(amount, code) {"], [2, "+", '  const money = new Intl.NumberFormat("en",'], [3, "+", '    { style: "currency", currency: code });']])}
              <div className="rs-line" data-target="line" data-over={state.over || undefined} data-fixed={state.fixed || undefined}>
                <span className="rs-plus" data-target="plus"><PlusIcon size={12} /></span>
                <div className="rs-versions">
                  <div data-on={state.fixed ? undefined : ""}><CodeLine number={4} sign="+">{"  return money.format(amount / 100);"}</CodeLine></div>
                  <div data-on={state.fixed ? "" : undefined}><CodeLine number={4} sign="+">{"  return money.format(amount / unit(code));"}</CodeLine></div>
                </div>
              </div>
              <Reveal open={state.note === "writing" || state.note === "saved"}><div className="rs-note">
                <div className="rs-field" data-saved={state.note === "saved" || undefined}>{state.text || <span className="sc-faint">Leave a note for the agent</span>}{state.note === "writing" ? <i className="sc-caret" /> : null}</div>
                <Reveal open={state.note === "writing"}><div className="rs-buttons"><span className="sc-button">Cancel</span><span className="sc-button sc-button-main" data-target="add">Add note</span></div></Reveal>
              </div></Reveal>
              {code([[5, " ", "}"]])}
              <Reveal open={state.fixed}><div className="rs-new">{code([[6, "+", "const unit = (code) =>"], [7, "+", "  /JPY|KRW/.test(code) ? 1 : 100;"]])}</div></Reveal>
            </div>
          </div>
        </div>
        <div className="sc-diff">
          <div className="sc-diff-head"><span><span className="sc-faint">test/</span>price.test.ts</span><Lines added={2 + added} removed={1} /></div>
          <div className="sc-diff-body rs-split">
            {before(TEST_BEFORE)}
            <div>
              {code([[8, "+", '  expect(price(1999, "USD")).toBe("$19.99");'], [9, "+", '  expect(price(1999, "EUR")).toBe("€19.99");']])}
              <Reveal open={state.fixed}><div className="rs-new">{code([[10, "+", '  expect(price(1200, "JPY")).toBe("¥1,200");']])}</div></Reveal>
              {code([[10 + added, " ", "});"]])}
            </div>
          </div>
        </div>
        {[["src/pages/", "Product.tsx", 3, 3], ["src/cart/", "CartTotal.tsx", 2, 2], ["src/emails/", "Receipt.tsx", 1, 1]].map(([dir, name, more, less]) => <div key={name} className="sc-diff">
          <div className="sc-diff-head"><ChevronRightIcon size={12} /><span><span className="sc-faint">{dir}</span>{name}</span><Lines added={Number(more)} removed={Number(less)} /></div>
        </div>)}
      </div>
      <Reveal open={state.note === "saved"} className="rs-tray"><div><span>1 note</span><span className="sc-button">Discard</span><span className="sc-button sc-button-main" data-target="attach">Add to message</span></div></Reveal>
    </div>
  </div>;
}

const load = () => import("./scripts").then((module) => module.review);

export function ReviewScene() {
  return <Stage name="a note on a line" width={1152} height={572} compactHeight={520} initial={initial} poster={poster} load={load}
    label="Review beside a conversation, with the old code on the left and the new on the right. An agent divides every price by 100. A note on that line says yen has no cents, so ¥1,200 would show as ¥12. The note is sent, the agent corrects the line, and a test for ¥1,200 appears in the file below.">{draw}</Stage>;
}
