import { ChevronDownIcon, ChevronRightIcon, CloudUploadIcon, DiffIcon, DiffSquareIcon, GitMergeIcon, GitPullRequestIcon, SearchIcon, TerminalIcon, XIcon } from "../../shell/icons";
import { Reveal, Swap } from "../stage/Reveal";
import { Stage } from "../stage/Stage";
import type { Layout } from "../stage/layout";
import { Approval, CodeLine, Composer, Lines, LiveLine, Sidebar, Step, Titlebar } from "./parts";

export interface HeroState {
  draft: string;
  sent: boolean;
  /** Finished steps, listed above the live line. */
  steps: number;
  live: string;
  time: string;
  ask: "none" | "waiting" | "approving" | "answered";
  /** The turn is over: its steps fold under one row, and the reply follows. */
  settled: boolean;
  files: boolean;
  review: boolean;
  message: string;
  push: "ready" | "working" | "done";
  /** The pull request that ends it. */
  request: "none" | "writing" | "opening" | "open";
  /** How many of the agents in the sidebar have finished their own work. */
  others: number;
}

export const REQUEST = "Limit checkout to 10 requests a minute per account.";
export const MESSAGE = "Limit checkout requests per account";
export const STEPS = [
  "Find where checkout requests come in",
  "Limit each account to 10 requests a minute",
  "Test the limit and the Retry-After header",
  "Start the test database",
  "Run the checkout tests",
] as const;

const initial: HeroState = { draft: "", sent: false, steps: 0, live: "", time: "", ask: "none", settled: false, files: false, review: false, message: "", push: "ready", request: "none", others: 0 };
const poster: HeroState = { draft: "", sent: true, steps: STEPS.length, live: "", time: "", ask: "answered", settled: true, files: true, review: true, message: MESSAGE, push: "done", request: "open", others: 2 };

const ICONS = [<SearchIcon key="0" size={14} />, <DiffIcon key="1" size={14} />, <DiffIcon key="2" size={14} />, <TerminalIcon key="3" size={14} />, <TerminalIcon key="4" size={14} />];
const LINES: Array<[number, number] | undefined> = [undefined, [25, 1], [16, 0], undefined, undefined];

const FILES = [
  { mark: "+", dir: "src/middleware/", name: "rateLimit.ts", lines: [20, 0] },
  { mark: "M", dir: "src/routes/", name: "checkout.ts", lines: [5, 1] },
  { mark: "+", dir: "test/", name: "rateLimit.test.ts", lines: [16, 0] },
] as const;

function Review({ state }: { state: HeroState }) {
  return <div className="sc-review" data-on={state.review || undefined}>
    <div className="sc-panel-head"><DiffSquareIcon size={15} />Review<ChevronDownIcon size={13} /><code>checkout-rate-limit</code><span className="sc-warn sc-fades" data-on={state.push === "done" ? undefined : ""}>3 changed</span><XIcon size={15} /></div>
    <div className="sc-review-body">
      <div className="sc-select">Branch changes<ChevronDownIcon size={13} /></div>
      <div className="sc-review-sum">3 files <Lines added={41} removed={1} /></div>
      {FILES.map((file, index) => <div key={file.name} className="sc-diff">
        <div className="sc-diff-head"><ChevronRightIcon size={12} style={index === 1 ? { rotate: "90deg" } : undefined} /><span><span className="sc-faint">{file.dir}</span>{file.name}</span><Lines added={file.lines[0]} removed={file.lines[1]} /></div>
        {index === 1 ? <div className="sc-diff-body">
          <CodeLine number={6}>export const checkout = Router();</CodeLine>
          <CodeLine number={7} sign="+">{"const perAccount = rateLimit({"}</CodeLine>
          <CodeLine number={8} sign="+">{"  limit: 10, windowMs: 60_000,"}</CodeLine>
          <CodeLine number={9} sign="+">{"});"}</CodeLine>
          <CodeLine number={10}>{" "}</CodeLine>
          <CodeLine number={11}>{'checkout.post("/checkout", requireAccount,'}</CodeLine>
          <CodeLine number={8} sign="-">{"  createPayment);"}</CodeLine>
          <CodeLine number={12} sign="+">{"  perAccount, createPayment);"}</CodeLine>
        </div> : null}
      </div>)}
    </div>
    <div className="sc-review-foot">
      <Reveal open={state.push !== "done"}>
        <div className="sc-commit">
          <div className="sc-field" data-target="message">{state.message || <span className="sc-faint">Commit message</span>}{state.push === "ready" && state.message && state.message !== MESSAGE ? <i className="sc-caret" /> : null}</div>
          <div className="sc-commit-button" data-dim={state.message !== MESSAGE || state.push !== "ready" || undefined}>Commit all 3</div>
        </div>
      </Reveal>
      <div className="sc-chips">
        <span className="sc-chip" data-target="push" data-off={state.push === "done" || undefined}><CloudUploadIcon size={13} /><Swap show={{ ready: 0, working: 1, done: 2 }[state.push]} items={["Commit and push", "Committing and pushing…", "Push"]} /></span>
        <span className="sc-chip" data-target="request"><Swap show={state.request === "open" ? 1 : 0} items={[<><GitPullRequestIcon size={13} />Pull request</>, <><GitMergeIcon size={13} />Merge #214</>]} /></span>
      </div>
    </div>
  </div>;
}

function draw(state: HeroState, layout: Layout) {
  const compact = layout === "compact";
  const running = state.sent && !state.settled;
  const when = !running ? "now" : state.ask === "waiting" ? <span className="sc-warn">Approval</span> : <span className="sc-working">Working</span>;
  return <div className="sc sc-window hero-scene" data-layout={layout} data-review={state.review || undefined}>
    {compact ? null : <Sidebar joined={state.sent} others={state.others} row={{ project: "ledger-api", title: "Checkout rate limit", agent: "claude", when }} />}
    <div className="sc-main">
      <Titlebar project="ledger-api" compact={compact}><Swap show={state.sent ? 1 : 0} items={["New conversation", "Checkout rate limit"]} /></Titlebar>
      <div className="sc-column">
        <div className="sc-start" data-on={state.sent ? undefined : ""}><i className="empty-thread-mark" /><div>What needs doing in <u>ledger-api</u>?</div></div>
        <div className="sc-thread">
          <div className="sc-prompt" data-on={state.sent || undefined}>{REQUEST}</div>
          <Reveal open={state.settled}><div className="sc-worked">Worked for 2m · 5 steps<ChevronRightIcon size={13} /></div></Reveal>
          {STEPS.map((step, index) => <Reveal key={step} open={state.steps > index && !state.settled}><Step icon={ICONS[index]} added={LINES[index]?.[0]} removed={LINES[index]?.[1]}>{step}</Step></Reveal>)}
          <Reveal open={state.ask === "waiting" || state.ask === "approving"}><Approval command="docker compose up -d postgres" project="ledger-api" agent="Claude Code" reason="The checkout tests need the test database." pressed={state.ask === "approving"} /></Reveal>
          <Reveal open={Boolean(state.live) && running}><LiveLine text={state.live} time={state.time} /></Reveal>
          <Reveal open={state.settled}>
            <div className="sc-reply">Each account can now check out 10 times a minute. The next request gets a <code>429</code> with a <code>Retry-After</code> header. The checkout tests pass.</div>
          </Reveal>
          <Reveal open={state.files}>
            <div className="sc-files">
              <div className="sc-files-head">3 files changed<Lines added={41} removed={1} /><span className="sc-files-tools"><span>Diff</span><span>Restore turn</span></span></div>
              {FILES.map((file) => <div key={file.name} className="sc-file"><b data-new={file.mark === "+" || undefined}>{file.mark}</b><span><span className="sc-faint">{file.dir}</span>{file.name}</span><Lines added={file.lines[0]} removed={file.lines[1]} /></div>)}
            </div>
          </Reveal>
        </div>
        <Composer draft={state.draft} placeholder={running ? "What should change now?" : state.sent ? "What’s next?" : "Describe the work, in a line or a page"} caret={!state.sent} working={running}
          branch="checkout-rate-limit" changed={state.steps > 2 && state.push !== "done" ? 3 : 0} />
      </div>
    </div>
    <Review state={state} />
    <div className="sc-dialog" data-on={state.request === "writing" || state.request === "opening" || undefined}><div>
      <b>New pull request</b>
      <p>checkout-rate-limit into main, 1 commit</p>
      <small>Title</small><div className="sc-field">{MESSAGE}</div>
      <small>Description</small><div className="sc-field sc-field-long">Each account can check out 10 times a minute. After that it gets a 429 with a Retry-After header.</div>
      <div className="rs-buttons"><span className="sc-button">Cancel</span><span className="sc-button sc-button-main" data-target="open"><Swap show={state.request === "opening" ? 1 : 0} items={["Open pull request", "Opening…"]} /></span></div>
    </div></div>
  </div>;
}

const load = () => import("./scripts").then((module) => module.hero);

export function HeroScene() {
  return <Stage name="a request, start to commit" width={1152} height={612} compactHeight={600} initial={initial} poster={poster} load={load}
    label="Capsule’s window, with Codex and Antigravity CLI at work on other tasks in the sidebar. A request to limit checkout to 10 requests a minute is sent to Claude Code. It lists each step as it works, asks before it starts a database, and runs the tests. Its three changed files are then committed and pushed from Review, and a pull request is opened.">{draw}</Stage>;
}
