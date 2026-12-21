import { AgentGlyph } from "../shell/AgentGlyph";
import { useState } from "react";
import { FeatureGrid, FeatureTour } from "./FeatureTour";
import { Arrow, SiteShell } from "./SiteShell";
import { AGENTS, guidePath, GUIDES, MAC_DOWNLOAD, PUBLIC_PAGES, RELEASE, RELEASE_DATE, RELEASE_URL, REPO, type PublicPageSlug } from "./site-content";

const QUESTIONS = [
  { group: "Getting started", question: "What do I need to get started?", answer: "Start with a project folder and an account for your coding agent. During setup, Capsule can install supported agents and guide you through sign-in.", file: "providers.md" },
  { group: "Getting started", question: "Do I need a Gateway?", answer: "No. Capsule runs local agents directly by default. A Gateway can connect remote agents and messaging channels.", file: "providers.md" },
  { group: "Getting started", question: "Does Capsule include model access?", answer: "No. Your agent account determines which models you can use and what you pay.", file: "providers.md" },
  { group: "Your work", question: "Where does Capsule store my work?", answer: "Capsule stores conversations, runs, and settings on your computer. Checkpoints stay in your Git repository. Your agent may send prompts, code, and command output to its provider.", href: "/privacy" },
  { group: "Your work", question: "Does Capsule verify every change?", answer: "No. Check the diff and the test results. A completed task can still have failing tests.", file: "verification.md" },
  { group: "Your work", question: "Can I undo what an agent did?", answer: "Yes, in a Git project. Preview an earlier checkpoint, then restore the files, the conversation, or both. Keep a separate backup of your project.", file: "checkpoints.md" },
  { group: "Other devices", question: "Can I use Capsule from a browser or phone?", answer: "Yes. Pair a browser with the computer running Capsule. It starts in read-only mode, and you can grant permission to reply. Your agents keep running on the computer.", file: "reading-from-another-device.md" },
  { group: "Other devices", question: "Does Capsule run on Windows?", answer: "An unsigned preview is available for Windows 10 and 11 on x64. Agent support varies. Check the installation notes before you start.", file: "windows.md" },
  { group: "Other devices", question: "Can a shared channel use my local agent?", answer: "Yes. Connect the channel through a relay, choose a local agent for it, and keep Capsule running on your computer.", file: "channels.md" },
] as const;

function Chevron() {
  return <svg className="site-chevron" width="12" height="12" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>;
}

function SiteQuestions({ compact = false }: { compact?: boolean }) {
  const groups = compact ? ["Getting started"] : ["Getting started", "Your work", "Other devices"];
  return <div className="site-faq-groups">{groups.map((group) => <section key={group}>{!compact && <h2>{group}</h2>}<div className="site-question-list">{QUESTIONS.filter((item) => item.group === group).map((item) => <details key={item.question}><summary className="site-summary"><span>{item.question}</span><Chevron /></summary><div className="site-answer"><p>{item.answer}</p><a className="site-text-link" href={"file" in item ? guidePath(item.file) : item.href}>Read more<Arrow /></a></div></details>)}</div></section>)}</div>;
}

const CATEGORIES = ["All guides", "Getting started", "Workflow", "Connections"] as const;

function Resources() {
  const [category, setCategory] = useState<(typeof CATEGORIES)[number]>("All guides");
  const [query, setQuery] = useState("");
  const visible = GUIDES.filter((guide) => (category === "All guides" || guide.category === category) && `${guide.title} ${guide.description}`.toLowerCase().includes(query.trim().toLowerCase()));
  return <>
    <div className="site-resource-controls">
      <div className="site-filter-group" role="group" aria-label="Guide categories">{CATEGORIES.map((name) => <button type="button" key={name} aria-pressed={category === name} onClick={() => setCategory(name)}>{name}</button>)}</div>
      <label className="site-search"><span className="sr-only">Search guides</span><input type="search" placeholder="Search guides" value={query} onChange={(event) => setQuery(event.target.value)} /></label>
    </div>
    <p className="site-fine site-result-count" role="status">{visible.length} {visible.length === 1 ? "guide" : "guides"}</p>
    <div className="site-resource-grid">{visible.map((guide) => <a className="site-resource-card" href={guidePath(guide.file)} key={guide.file}><span className="site-eyebrow">{guide.category}</span><h2>{guide.title}<Arrow /></h2><p>{guide.description}</p></a>)}</div>
    {!visible.length && <div className="site-empty"><h2>No matching guides</h2><p>Try a different search or clear the filters.</p><button type="button" className="site-btn site-btn-secondary" onClick={() => { setQuery(""); setCategory("All guides"); }}>Show all guides</button></div>}
    <div className="site-callout"><div><h2>Can’t find it?</h2><p>Search the full documentation for commands, settings, and troubleshooting.</p></div><a className="site-btn site-btn-secondary" href="/docs">Open docs</a></div>
  </>;
}

function About() {
  return <div className="site-prose">
    <p className="site-prose-lead">A week after a code change, you can still see what you asked for, how the agent solved it, and which tests passed.</p>
    <p>Each task has its own thread, with the conversation, code changes, and test results together. Reopen it to pick up where you left off.</p>
    <h2>How Capsule works</h2>
    <h3>Keep your existing tools</h3>
    <p>Connect the agents you already use with their own accounts and models. Each project opens directly from a folder on your computer.</p>
    <h3>Work in your own repository</h3>
    <p>Capsule uses ordinary Git branches and worktrees. You can open the same code in your editor, run your own tests, and keep working outside Capsule.</p>
    <h3>Go back to an earlier decision</h3>
    <p>In a Git project, Capsule saves a checkpoint after each turn. Compare the code with an earlier version before you decide what to restore.</p>
    <h3>Open source</h3>
    <p>Capsule is available under the MIT license. Explore the <a href={REPO}>source code, issues, and releases</a>.</p>
  </div>;
}

function Updates() {
  return <div className="site-changelog">
    <article className="site-release">
      <aside><span className="site-release-version">{RELEASE}</span><time dateTime={RELEASE_DATE}>November 17, 2026</time></aside>
      <div>
        <h2>Menu bar shortcuts, Git tools, and a skills library</h2>
        <ul>
          <li>Jump straight to a request from the menu bar or reopen a recent conversation.</li>
          <li>Comment on a line, commit changes, sync your branch, and open a pull request from Review.</li>
          <li>Browse installed skills and attach one to a message.</li>
          <li>Open Review from the branch name in the composer. Plan and permission controls appear when you change their defaults.</li>
          <li>Customize launch settings for each agent and check for updates in one place.</li>
          <li>Continue a thread even if its original agent session has expired. Capsule starts a fresh session automatically.</li>
          <li>Notifications wait while the app window is hidden.</li>
        </ul>
        <p className="site-fine">Your projects, conversations, and settings carry over when you update. The macOS app is signed and notarized. The Windows preview is unsigned.</p>
        <div className="site-release-links"><a className="site-text-link" href={RELEASE_URL}>Full release notes and checksums<Arrow external /></a><a className="site-text-link" href="/docs/updating">Updating Capsule<Arrow /></a></div>
      </div>
    </article>
    <p className="site-fine site-changelog-more">Check for updates in Settings → About. <a href={`${REPO}/releases`}>Earlier releases</a> · <a href={`${REPO}/releases.atom`}>Subscribe to updates</a></p>
  </div>;
}

function Roadmap() {
  const rows = [
    { status: "Available", title: "Capsule for macOS", text: "Run agents on Apple Silicon, test your app locally, and review changes before you commit.", href: "/features", label: "Features" },
    { status: "Preview", title: "Capsule for Windows", text: "Try Capsule on Windows 10 or 11 with an x64 processor. The preview is unsigned and agent support varies.", href: "/docs/windows", label: "Preview notes" },
    { status: "In development", title: "iPhone and iPad", text: "Follow a conversation and approve requests from a paired device while your agents work on your computer.", href: "/docs/mobile-app", label: "How pairing works" },
    { status: "Ongoing", title: "Agent coverage", text: "Check which agents support model selection, permissions, and other controls in your setup.", href: "/docs/compatibility", label: "Compatibility" },
  ];
  return <div className="site-roadmap">
    <ol>{rows.map((row) => <li key={row.title}><span className={`site-status site-status-${row.status.toLowerCase().replace(/\s+/g, "-")}`}>{row.status}</span><div><h2>{row.title}</h2><p>{row.text}</p><a className="site-text-link" href={row.href}>{row.label}<Arrow external={row.href.startsWith("http")} /></a></div></li>)}</ol>
    <div className="site-callout"><div><h2>Something missing?</h2><p>Tell us what you’d like to build with Capsule.</p></div><a className="site-btn site-btn-secondary" href={`${REPO}/issues/new/choose`}>Open an issue</a></div>
  </div>;
}

function Pricing() {
  return <>
    <div className="site-cost-grid">
      <section>
        <p className="site-eyebrow">Capsule</p>
        <h2>Free</h2>
        <p>Every feature is included. You can start without a Capsule account.</p>
        <a className="site-btn site-btn-primary" href={MAC_DOWNLOAD}>Download for macOS</a>
        <ul><li>Unlimited local projects</li><li>All supported agents</li><li>Open source under the MIT license</li></ul>
        <a className="site-text-link" href={`${REPO}/blob/main/LICENSE`}>Read the license<Arrow external /></a>
      </section>
      <section>
        <p className="site-eyebrow">Your agent</p>
        <h2>Your existing plan</h2>
        <p>Sign in to your coding agent with the account you already use.</p>
        <a className="site-btn site-btn-secondary" href="/docs/providers">Check agent requirements</a>
        <ul><li>Models included in your plan</li><li>Subscription or API billing</li><li>Usage limits set by your provider</li></ul>
        <a className="site-text-link" href="/docs/compatibility">Compare agent support<Arrow /></a>
      </section>
    </div>
    <section className="site-page-faq" aria-labelledby="pricing-questions"><h2 id="pricing-questions">Before you download</h2><SiteQuestions compact /></section>
  </>;
}

function Support() {
  const routes = [
    { href: "/docs", label: "Docs", title: "Read the guides", text: "Find setup instructions and troubleshooting steps." },
    { href: `${REPO}/issues/new/choose`, label: "Bug", title: "Report a bug", text: "Share the steps to reproduce a problem." },
    { href: `${REPO}/issues`, label: "Known issues", title: "Search existing issues", text: "See if there’s a fix or add details to an existing report." },
    { href: "/security", label: "Security", title: "Report a vulnerability", text: "Use the private reporting process to protect affected users." },
  ];
  return <>
    <div className="site-support-grid">{routes.map((route) => <a key={route.title} href={route.href}><span className="site-eyebrow">{route.label}</span><h2>{route.title}<Arrow external={route.href.startsWith("http")} /></h2><p>{route.text}</p></a>)}</div>
    <section className="site-prose site-checklist" aria-labelledby="report-title">
      <h2 id="report-title">What to include in a bug report</h2>
      <ol><li>Your Capsule version and operating system.</li><li>The agent, and whether the thread runs directly or through a Gateway.</li><li>The steps that reproduce the problem.</li><li>What you expected, and what happened instead.</li></ol>
      <p>Issues are public. Remove secrets, pairing links, personal paths and private code from screenshots and logs before you post them.</p>
      <a className="site-text-link" href="/docs/diagnostics">Collecting diagnostics safely<Arrow /></a>
    </section>
  </>;
}

function Features() {
  return <>
    <FeatureTour showIntroduction={false} />
    <section className="site-agents site-agents-page" aria-labelledby="features-agents-title">
      <h2 id="features-agents-title">Supported coding agents</h2>
      <ul>{AGENTS.map(({ id, name }) => <li key={id}><AgentGlyph id={id} name={name} size={20} />{name}</li>)}<li className="site-agents-more">and other ACP agents</li></ul>
    </section>
    <FeatureGrid />
  </>;
}

export function PublicPage({ slug }: { slug: PublicPageSlug }) {
  const page = PUBLIC_PAGES.find((item) => item.slug === slug)!;
  const content = slug === "features" ? <Features /> : slug === "about" ? <About /> : slug === "updates" ? <Updates /> : slug === "roadmap" ? <Roadmap /> : slug === "pricing" ? <Pricing /> : slug === "resources" ? <Resources /> : slug === "faq" ? <SiteQuestions /> : <Support />;
  return <SiteShell current={`/${slug}`}>
    <header className="site-page-heading"><h1>{page.title}</h1><p>{page.description}</p></header>
    <div className={`site-page-content site-page-${slug}`}>{content}</div>
    {slug !== "pricing" && <section className="site-closing" aria-labelledby="closing-title"><h2 id="closing-title">Download Capsule {RELEASE}</h2><p>Free for macOS on Apple Silicon, with a Windows preview.</p><div className="site-cta"><a className="site-btn site-btn-primary" href={MAC_DOWNLOAD}>Download for macOS</a><a className="site-btn site-btn-secondary" href="/#download">Other platforms</a></div></section>}
  </SiteShell>;
}
