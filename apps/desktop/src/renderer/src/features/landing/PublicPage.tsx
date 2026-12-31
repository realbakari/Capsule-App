import { Questions } from "./Questions";
import { Scenes } from "./SceneSections";
import { Arrow, SiteShell } from "./SiteShell";
import { guidePath, MAC_DOWNLOAD, PUBLIC_PAGES, RELEASE, RELEASE_DATE, RELEASE_URL, REPO, type PublicPageSlug } from "./site-content";

function Updates() {
  return <div className="site-changelog">
    <article className="site-release">
      <aside><span className="site-release-version">{RELEASE}</span><time dateTime={RELEASE_DATE}>December 31, 2026</time></aside>
      <div>
        <h2>Agents that check each other</h2>
        <ul>
          <li>Pick an agent to read every turn that changes files. What it finds goes back to be fixed.</li>
          <li>28 built-in skills cover design, planning, testing, security, releases and more, for any agent.</li>
          <li>Sign in to a tool server once in Settings, and every agent Capsule starts on this computer can use it.</li>
          <li>A command that deletes files says how many, and how many are not committed.</li>
          <li>Pull requests that wait for your review come first, and Quick Look opens files Capsule cannot show.</li>
          <li>Restarting for the next update takes one click, and the log says in plain words what happened.</li>
          <li>A repository’s own Claude Code settings that can run commands now wait until you trust the project. An older Claude Code may need an update first.</li>
          <li>New in 0.25: start a task from any Mac app, and work with several agents in one channel.</li>
          <li>New in 0.24: compact a long conversation before you carry on, and find a file by its name and line.</li>
          <li>New in 0.23: switch agents in the same conversation, between turns.</li>
          <li>New in 0.22: the agent’s plan in the conversation, agents that ask less, clearer Details and Review, and PDFs, sound and video in the panel.</li>
          <li>Updating from 0.21.0 or older changes the way your workspace is stored. Older versions cannot open it afterwards.</li>
        </ul>
        <p className="site-fine">Your projects, conversations, and settings carry over when you update. The macOS app is signed and notarized. The Windows preview is unsigned.</p>
        <div className="site-release-links"><a className="site-text-link" href={RELEASE_URL}>Full release notes and checksums<Arrow external /></a><a className="site-text-link" href="/docs/updating">Updating Capsule<Arrow /></a></div>
      </div>
    </article>
    <p className="site-fine site-changelog-more">Check for updates in Settings → About. <a href={`${REPO}/releases`}>Earlier releases</a> · <a href={`${REPO}/releases.atom`}>Subscribe to updates</a></p>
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
  { title: "Terminal, browser and files", text: "Run your project, open it in a browser panel and edit its files beside the conversation.", file: "run-and-preview.md" },
  { title: "Checkpoints", text: "Restore your files, the conversation or both to an earlier turn.", file: "checkpoints.md" },
  { title: "Automations", text: "Send a prompt or a command on a schedule. Each run starts a new conversation.", file: "automations.md" },
  { title: "Skills", text: "Attach written instructions to a message so the agent follows them.", file: "skills.md" },
  { title: "Commands and hooks", text: "Save prompts as commands, and run scripts when something happens in a conversation.", file: "commands.md" },
  { title: "Channels", text: "Work with several agents in one place, across projects, for as long as you need.", file: "channels.md" },
  { title: "Simulator", text: "Run your iOS app in Simulator beside the conversation. Needs a Mac with Xcode.", file: "simulator.md" },
  { title: "Paired browsers", text: "Follow a conversation from another browser. It is read-only until you allow replies.", file: "reading-from-another-device.md" },
  { title: "Settings files", text: "Keep project settings in Git and your own on your computer.", file: "settings-files.md" },
] as const;

function Features() {
  return <>
    <Scenes ids={["switch", "compare", "team", "review", "board", "phone"]} detailed />
    <section className="site-section" aria-labelledby="features-more">
      <div className="site-section-head"><h2 id="features-more">Also in Capsule</h2></div>
      <ul className="site-more">{MORE.map((item) => <li key={item.file}><a href={guidePath(item.file)}><strong>{item.title}<Arrow /></strong><span>{item.text}</span></a></li>)}</ul>
    </section>
  </>;
}

const CONTENT: Record<PublicPageSlug, () => React.JSX.Element> = { features: Features, updates: Updates, faq: () => <Questions />, support: Support };

export function PublicPage({ slug }: { slug: PublicPageSlug }) {
  const page = PUBLIC_PAGES.find((item) => item.slug === slug)!;
  const Content = CONTENT[slug];
  return <SiteShell current={`/${slug}`}>
    <header className="site-page-heading"><h1>{page.title}</h1><p>{page.description}</p></header>
    <div className="site-page-content"><Content /></div>
    {slug === "features" || slug === "updates" ? <section className="site-closing" aria-labelledby="closing-title"><h2 id="closing-title">Start with the agent you already have</h2><p>Free for macOS on Apple Silicon, with a Windows preview.</p><div className="site-cta"><a className="site-btn site-btn-primary" href={MAC_DOWNLOAD}>Download for macOS</a><a className="site-btn site-btn-secondary" href="/#download">Other platforms</a></div></section> : null}
  </SiteShell>;
}
