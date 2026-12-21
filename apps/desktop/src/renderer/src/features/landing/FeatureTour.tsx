import { useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Arrow } from "./SiteShell";
import { ApprovalArt, CompareArt, ReviewArt, ThreadsArt, ToolsArt } from "./Illustrations";
import { guidePath } from "./site-content";

const STOPS: Array<{ name: string; title: string; description: string; file: string; link: string; art: ReactNode }> = [
  { name: "Threads", title: "Keep projects moving in parallel.", description: "Give each task its own conversation and branch. A hotfix can land while your next feature is still in progress.", file: "organizing-conversations.md", link: "Organizing threads", art: <ThreadsArt /> },
  { name: "Review", title: "Review changes in context.", description: "See the code alongside the request that prompted it. Keep individual edits or restore an earlier version.", file: "review.md", link: "Reviewing changes", art: <ReviewArt /> },
  { name: "Approvals", title: "Stay in control of what runs.", description: "See the exact command and working folder before granting permission. A one-time approval applies only to that request.", file: "providers.md", link: "Approvals and permissions", art: <ApprovalArt /> },
  { name: "Tools", title: "Test as you build.", description: "Run the app beside your conversation. Send a terminal error straight to your agent and preview the fix in the browser.", file: "projects-and-previews.md", link: "Projects and previews", art: <ToolsArt /> },
  { name: "Compare", title: "Find the best approach.", description: "Give up to four agents the same task. Compare their code and see how long each took before choosing a solution.", file: "best-of-n.md", link: "Comparing agents", art: <CompareArt /> },
];

export function FeatureTour({ showIntroduction = true }: { showIntroduction?: boolean }) {
  const [selected, setSelected] = useState(0);
  const tabs = useRef<Array<HTMLButtonElement | null>>([]);
  const pill = useRef<HTMLSpanElement>(null);
  const id = useId();
  const stop = STOPS[selected]!;
  function select(index: number, focus = false) {
    setSelected(index);
    if (focus) tabs.current[index]?.focus();
  }
  /* The highlight slides from the old tab to the new one; it is measured, not guessed. */
  useLayoutEffect(() => {
    const place = () => {
      const tab = tabs.current[selected];
      const indicator = pill.current;
      if (!tab || !indicator) return;
      indicator.style.width = `${tab.offsetWidth}px`;
      indicator.style.transform = `translateX(${tab.offsetLeft}px)`;
      // Placed without motion the first time; it slides only between tabs.
      if (indicator.dataset.ready === undefined) requestAnimationFrame(() => { indicator.dataset.ready = ""; });
    };
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [selected]);
  return <section className="site-section site-tour" aria-labelledby={`${id}-title`}>
    {showIntroduction ? <div className="site-section-head"><p className="site-eyebrow">In the app</p><h2 id={`${id}-title`}>What Capsule does</h2></div> : <h2 id={`${id}-title`} className="sr-only">What Capsule does</h2>}
    <div className="site-tour-tabs" role="tablist" aria-label="Capsule features">
      <span className="site-tour-pill" ref={pill} aria-hidden="true" />
      {STOPS.map((item, index) => <button type="button" role="tab" key={item.name} id={`${id}-tab-${index}`} aria-controls={`${id}-panel`} aria-selected={selected === index} tabIndex={selected === index ? 0 : -1} ref={(element) => { tabs.current[index] = element; }} onClick={() => select(index)} onKeyDown={(event) => {
        const next = event.key === "ArrowRight" ? (index + 1) % STOPS.length : event.key === "ArrowLeft" ? (index + STOPS.length - 1) % STOPS.length : event.key === "Home" ? 0 : event.key === "End" ? STOPS.length - 1 : undefined;
        if (next !== undefined) { event.preventDefault(); select(next, true); }
      }}>{item.name}</button>)}
    </div>
    <div className="site-tour-panel" id={`${id}-panel`} role="tabpanel" aria-labelledby={`${id}-tab-${selected}`} tabIndex={0}>
      <div className="site-tour-copy" key={`copy-${selected}`}><h3>{stop.title}</h3><p>{stop.description}</p><a className="site-text-link" href={guidePath(stop.file)}>{stop.link}<Arrow /></a></div>
      <div className="site-tour-art" key={`art-${selected}`}>{stop.art}</div>
    </div>
  </section>;
}

const FEATURES = [
  { title: "Skills", text: "Bring your team’s instructions into a conversation with a reusable skill.", file: "skills.md" },
  { title: "iPhone and iPad", text: "Follow runs and approve requests from a paired device. In development.", file: "mobile-app.md" },
  { title: "Simulator", text: "Run your iOS app in Simulator alongside the conversation on your Mac.", file: "simulator.md" },
  { title: "Settings files", text: "Share project settings through Git and keep personal preferences on your own machine.", file: "settings-files.md" },
  { title: "Commands and hooks", text: "Reuse commands across agents and trigger scripts as you work.", file: "commands.md" },
  { title: "Automations", text: "Schedule recurring tasks and get each result in a new thread.", file: "automations.md" },
  { title: "Board", text: "Track work across projects and see which tasks need your attention.", file: "board.md" },
  { title: "Other devices", text: "Follow a run in another browser. You decide whether that device can reply.", file: "reading-from-another-device.md" },
  { title: "Export", text: "Turn a conversation into Markdown for a pull request, issue, or team handoff.", file: "exporting-conversations.md" },
] as const;

export function FeatureGrid() {
  return <section className="site-section" aria-labelledby="site-features-title">
    <div className="site-section-head"><h2 id="site-features-title">Customize how you work</h2></div>
    <div className="site-feature-grid">{FEATURES.map((feature) => <a key={feature.title} href={guidePath(feature.file)} className="site-feature-card"><h3>{feature.title}<Arrow /></h3><p>{feature.text}</p></a>)}</div>
  </section>;
}
