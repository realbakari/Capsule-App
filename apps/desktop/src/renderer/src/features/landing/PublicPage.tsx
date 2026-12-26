import { AgentGlyph } from "../shell/AgentGlyph";
import { SceneSections } from "./SceneSections";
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

function SiteQuestions() {
  const groups = ["Getting started", "Your work", "Other devices"];
  return <div className="site-faq-groups">{groups.map((group) => <section key={group}><h2>{group}</h2><div className="site-question-list">{QUESTIONS.filter((item) => item.group === group).map((item) => <details key={item.question}><summary className="site-summary"><span>{item.question}</span><Chevron /></summary><div className="site-answer"><p>{item.answer}</p><a className="site-text-link" href={"file" in item ? guidePath(item.file) : item.href}>Read more<Arrow /></a></div></details>)}</div></section>)}</div>;
}

const CATEGORIES = ["Getting started", "Workflow", "Connections"] as const;

function Resources() {
  return <>
    <div className="site-guides">{CATEGORIES.map((category) => <section key={category} aria-labelledby={`guides-${category.toLowerCase().replace(/ /gu, "-")}`}>
      <h2 id={`guides-${category.toLowerCase().replace(/ /gu, "-")}`}>{category}</h2>
      <ul>{GUIDES.filter((guide) => guide.category === category).map((guide) => <li key={guide.file}><a href={guidePath(guide.file)}><strong>{guide.title}<Arrow /></strong><span>{guide.description}</span></a></li>)}</ul>
    </section>)}</div>
    <p className="site-guides-more">Commands, settings and troubleshooting are in the <a href="/docs">full documentation</a>.</p>
  </>;
}

function About() {
  return <div className="site-prose">
    <p className="site-prose-lead">Capsule keeps what you asked for, what the agent did and what changed in one place, so you can still follow a change weeks later.</p>
    <h2>Your agents and accounts</h2>
    <p>Capsule runs coding agents installed on your computer and signed in to your own accounts. It does not sell model access.</p>
    <h2>Your repository</h2>
    <p>Work happens in ordinary folders, branches and worktrees. You can open the same code in your editor and keep working outside Capsule.</p>
    <h2>Your history</h2>
    <p>In a Git project, Capsule saves a checkpoint after each turn. You can compare your files with an earlier turn and restore them.</p>
    <h2>Open source</h2>
    <p>Capsule is free under the MIT license. The <a href={REPO}>source code, issues and releases</a> are public.</p>
  </div>;
}

function Updates() {
  return <div className="site-changelog">
    <article className="site-release">
      <aside><span className="site-release-version">{RELEASE}</span><time dateTime={RELEASE_DATE}>December 26, 2026</time></aside>
      <div>
        <h2>The terminal starts with the agent you chose</h2>
        <ul>
          <li>The <code>capsule</code> command starts new conversations with your project’s default agent, and names the one it uses if that agent is not ready.</li>
          <li><code>/model</code> says when there are no models because an agent is not signed in.</li>
          <li>New in 0.20.1: the terminal view uses your whole window and follows its size.</li>
          <li>Open a recent conversation from the first page.</li>
          <li>See the agent’s tasks and changed files beside the conversation in a wide window.</li>
          <li>Requests that a Codex subagent makes as a turn starts are shown, not refused.</li>
          <li>New in 0.20: Capsule in your terminal and browser, checks after each turn, and faster search.</li>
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
    { status: "Available", title: "Capsule for macOS", text: "Runs on Apple Silicon. Signed and notarized.", href: "/features", label: "Features" },
    { status: "Preview", title: "Capsule for Windows", text: "Runs on Windows 10 and 11, x64. The preview is unsigned, and agent support varies.", href: "/docs/windows", label: "Preview notes" },
    { status: "In development", title: "iPhone and iPad", text: "Follow conversations and answer requests from a paired device. Agents keep running on your computer.", href: "/docs/mobile-app", label: "How pairing works" },
    { status: "Ongoing", title: "Agent support", text: "Which agents support model choice, permissions and other controls.", href: "/docs/compatibility", label: "Compatibility" },
  ];
  return <div className="site-roadmap">
    <ol>{rows.map((row) => <li key={row.title}><span className={`site-status site-status-${row.status.toLowerCase().replace(/\s+/g, "-")}`}>{row.status}</span><div><h2>{row.title}</h2><p>{row.text}</p><a className="site-text-link" href={row.href}>{row.label}<Arrow external={row.href.startsWith("http")} /></a></div></li>)}</ol>
    <div className="site-callout"><div><h2>Something missing?</h2><p>Tell us what you need.</p></div><a className="site-btn site-btn-secondary" href={`${REPO}/issues/new/choose`}>Open an issue</a></div>
  </div>;
}

function Support() {
  const routes = [
    { href: "/docs", title: "Read the guides", text: "Setup and troubleshooting." },
    { href: `${REPO}/issues/new/choose`, title: "Report a bug", text: "Tell us the steps that cause the problem." },
    { href: `${REPO}/issues`, title: "Search existing issues", text: "Check for a fix, or add details to a report." },
    { href: "/security", title: "Report a vulnerability", text: "Report it in private, not in a public issue." },
  ];
  return <>
    <div className="site-support-grid">{routes.map((route) => <a key={route.title} href={route.href}><h2>{route.title}<Arrow external={route.href.startsWith("http")} /></h2><p>{route.text}</p></a>)}</div>
    <section className="site-prose site-checklist" aria-labelledby="report-title">
      <h2 id="report-title">What to include in a bug report</h2>
      <ol><li>Your Capsule version and operating system.</li><li>The agent, and whether the thread runs directly or through a Gateway.</li><li>The steps that reproduce the problem.</li><li>What you expected, and what happened instead.</li></ol>
      <p>Issues are public. Remove secrets, pairing links, personal paths and private code from screenshots and logs before you post them.</p>
      <a className="site-text-link" href="/docs/diagnostics">Collecting diagnostics safely<Arrow /></a>
    </section>
  </>;
}

const MORE = [
  { title: "Terminal, browser and files", text: "Run your project, open it in a browser panel and edit its files beside the conversation.", file: "projects-and-previews.md" },
  { title: "Checkpoints", text: "Restore your files, the conversation or both to an earlier turn.", file: "checkpoints.md" },
  { title: "Automations", text: "Send a prompt or a command on a schedule. Each run starts a new conversation.", file: "automations.md" },
  { title: "Skills", text: "Attach written instructions to a message so the agent follows them.", file: "skills.md" },
  { title: "Commands and hooks", text: "Save prompts as commands, and run scripts when something happens in a conversation.", file: "commands.md" },
  { title: "Shared channels", text: "Talk with people and agents on a relay your team hosts.", file: "channels.md" },
  { title: "Simulator", text: "Run your iOS app in Simulator beside the conversation. Needs a Mac with Xcode.", file: "simulator.md" },
  { title: "Paired browsers", text: "Follow a conversation from another browser. It is read-only until you allow replies.", file: "reading-from-another-device.md" },
  { title: "Settings files", text: "Keep project settings in Git and your own on your computer.", file: "settings-files.md" },
] as const;

function Features() {
  return <>
    <SceneSections detailed />
    <section className="site-section" aria-labelledby="features-more">
      <div className="site-section-head"><h2 id="features-more">Also in Capsule</h2></div>
      <ul className="site-more">{MORE.map((item) => <li key={item.file}><a href={guidePath(item.file)}><strong>{item.title}<Arrow /></strong><span>{item.text}</span></a></li>)}</ul>
    </section>
    <section className="site-section" aria-labelledby="features-agents-title">
      <div className="site-section-head"><h2 id="features-agents-title">Supported agents</h2></div>
      <ul className="site-agent-list">{AGENTS.map(({ id, name }) => <li key={id}><AgentGlyph id={id} name={name} size={20} />{name}</li>)}</ul>
    </section>
  </>;
}

export function PublicPage({ slug }: { slug: PublicPageSlug }) {
  const page = PUBLIC_PAGES.find((item) => item.slug === slug)!;
  const content = slug === "features" ? <Features /> : slug === "about" ? <About /> : slug === "updates" ? <Updates /> : slug === "roadmap" ? <Roadmap /> : slug === "resources" ? <Resources /> : slug === "faq" ? <SiteQuestions /> : <Support />;
  return <SiteShell current={`/${slug}`}>
    <header className="site-page-heading"><h1>{page.title}</h1><p>{page.description}</p></header>
    <div className={`site-page-content site-page-${slug}`}>{content}</div>
    {slug === "features" || slug === "updates" ? <section className="site-closing" aria-labelledby="closing-title"><h2 id="closing-title">Download Capsule {RELEASE}</h2><p>Free for macOS on Apple Silicon, with a Windows preview.</p><div className="site-cta"><a className="site-btn site-btn-primary" href={MAC_DOWNLOAD}>Download for macOS</a><a className="site-btn site-btn-secondary" href="/#download">Other platforms</a></div></section> : null}
  </SiteShell>;
}
