import { useLayoutEffect, useRef, useState } from "react";
import { CheckIcon, ColumnsIcon, DiffIcon, GitBranchIcon, LaptopIcon, SmartphoneIcon } from "../shell/icons";
import { BoardSample } from "./BoardSample";
import { HeroStill } from "./Illustrations";
import { Arrow } from "./SiteShell";
import { RATE_LIMIT_DIFF } from "./checkout-sample";

/*
 * The real renderer on sample data. It is laid out at a desktop width and
 * scaled down to the column, so a narrower window shows the same composition
 * smaller rather than the app's own cramped breakpoint.
 */
const SHOWCASE_WIDTH = 1180;
const SHOWCASE_HEIGHT = 720;

function Showcase() {
  const frame = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(SHOWCASE_WIDTH);
  const [loaded, setLoaded] = useState(false);
  useLayoutEffect(() => {
    const element = frame.current;
    if (!element) return;
    const measure = () => setWidth(element.clientWidth || SHOWCASE_WIDTH);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const scale = Math.min(1, width / SHOWCASE_WIDTH);
  return <div className="site-showcase" ref={frame} style={{ height: Math.round(SHOWCASE_HEIGHT * scale) }} data-loaded={loaded ? "" : undefined}>
    {!loaded && <HeroStill />}
    <iframe
      className="site-preview" src="/?showcase=1" title="Capsule sample workspace" tabIndex={-1}
      sandbox="allow-scripts allow-same-origin" onLoad={() => setLoaded(true)}
      style={{ width: Math.max(SHOWCASE_WIDTH, width), height: SHOWCASE_HEIGHT, transform: scale < 1 ? `scale(${scale})` : undefined }}
    />
  </div>;
}

const views = [
  { name: "Desktop", icon: LaptopIcon, guide: "organizing-conversations", caption: "Your project, conversation, and test results in one place." },
  { name: "Board", icon: ColumnsIcon, guide: "board", caption: "Plan and track related tasks across agents." },
  { name: "iOS", icon: SmartphoneIcon, guide: "mobile-app", caption: "Interactive preview of the iOS app, currently in development." },
  { name: "Review", icon: DiffIcon, guide: "review", caption: "Review the changes behind the checkout fix, file by file." },
] as const;

export function WorkspaceTour({ wide }: { wide: boolean }) {
  const [selected, setSelected] = useState(0);
  const view = views[selected]!;
  const tabs = useRef<Array<HTMLButtonElement | null>>([]);
  function select(index: number) {
    setSelected(index);
    tabs.current[index]?.focus({ preventScroll: true });
  }
  return <section className="site-shot" aria-label="Capsule sample workspace">
    <div className="workspace-toolbar">
      <div role="tablist" aria-label="Sample workspace">
        {views.map(({ name, icon: Icon }, i) =>
          <button key={name} ref={node => { tabs.current[i] = node; }} role="tab" type="button"
            id={"workspace-" + name} aria-selected={i === selected} tabIndex={i === selected ? 0 : -1}
            aria-controls="workspace-panel" onClick={() => select(i)} onKeyDown={event => {
              const next = { ArrowRight: (i + 1) % views.length, ArrowLeft: (i + views.length - 1) % views.length,
                Home: 0, End: views.length - 1 }[event.key];
              if (next !== undefined) { event.preventDefault(); select(next); }
            }}><Icon size={16} />{name}</button>)}
      </div>
      <a className="site-text-link" href={"/docs/" + view.guide}>Guide<Arrow /></a>
    </div>
    <div id="workspace-panel" role="tabpanel" aria-labelledby={"workspace-" + view.name} tabIndex={0}>
      <div hidden={selected !== 0}>{wide ? <Showcase /> : <HeroStill />}</div>
      {view.name === "Board" && <BoardSample />}
      {view.name === "iOS" && <PhoneSample review={() => {
        const review = views.findIndex(item => item.name === "Review");
        select(review);
        tabs.current[review]?.scrollIntoView({ block: "start" });
      }} />}
      {view.name === "Review" && <ReviewSample />}
    </div>
    <div className="site-caption"><span>{view.caption}</span><span>Sample project</span></div>
  </section>;
}

function PhoneSample({ review }: { review: () => void }) {
  const [choice, setChoice] = useState<"pending" | "allowed" | "denied">("pending");
  return <div className="phone-sample">
    <div className="phone-intro">
      <SmartphoneIcon size={26} />
      <h2>Review requests on the go.</h2>
      <p>Approve a test run from your iPhone while your agent works on your computer.</p>
      <a className="site-text-link" href="/docs/mobile-app">How pairing works<Arrow /></a>
    </div>
    <div className="phone-shell">
      <div className="phone-title">Add rate limiting to checkout<small>ledger-api</small></div>
      <p className="phone-request">Limit checkout to 10 requests per account each minute.</p>
      <p className="phone-reply">The limit is in place. Can I run the tests?</p>
      <div className="phone-prompt" aria-live="polite">
        <code>pnpm test</code>
        {choice === "pending" ? <div className="phone-actions">
          <button type="button" className="site-btn site-btn-secondary" onClick={() => setChoice("denied")}>Deny</button>
          <button type="button" className="site-btn site-btn-primary" onClick={() => setChoice("allowed")}>Allow once</button>
        </div> : <>
          <p>{choice === "allowed" ? "148 tests passed. Three files changed." : "Request denied. The tests didn’t run."}</p>
          <div className="phone-actions">
            <button type="button" className="site-btn site-btn-secondary" onClick={() => setChoice("pending")}>Reset</button>
            {choice === "allowed" && <button type="button" className="site-btn site-btn-primary" onClick={review}>View diff</button>}
          </div>
        </>}
      </div>
    </div>
  </div>;
}

// The sample is a fixed unified diff. Show the route change first.
const patches = RATE_LIMIT_DIFF.trimEnd().split(/^diff --git /m).slice(1).map(chunk => {
  const [header, , , , ...lines] = chunk.split("\n").filter(line => !line.startsWith("new file mode"));
  return { path: header!.split(" b/")[1]!, lines };
});

function ReviewSample() {
  const [file, setFile] = useState(1);
  const patch = patches[file]!;
  return <div className="review-sample">
    <div className="review-branch"><GitBranchIcon size={16} />checkout-rate-limit <span>{patches.length} files</span></div>
    <div className="review-split">
      <div role="group" aria-label="Changed files">
        {patches.map(({ path }, i) => <button type="button" key={path} aria-pressed={file === i} onClick={() => setFile(i)}>
          <CheckIcon size={15} />{path.split("/").pop()}
        </button>)}
      </div>
      <div className="review-patch" key={patch.path}>
        <strong>{patch.path}</strong>
        <pre tabIndex={0} aria-label={"Patch for " + patch.path}>{patch.lines.map((line, i) =>
          <span key={i} className={line.startsWith("+") ? "art-add-line" : line.startsWith("-") ? "art-del-line" : undefined}>{line + "\n"}</span>)}</pre>
      </div>
    </div>
  </div>;
}
