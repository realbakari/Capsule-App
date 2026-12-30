import { Arrow, SiteShell } from "./SiteShell";

export interface Guide {
  href: string;
  group: string;
  title: string;
  description: string;
  html: string;
  sections: Array<{ id: string; heading: string }>;
}

/** The guides by group, in reading order. */
function grouped(guides: Guide[]) {
  return [...new Set(guides.map((guide) => guide.group))].map((group) => ({ group, items: guides.filter((guide) => guide.group === group) }));
}

function Menu({ guides, current }: { guides: Guide[]; current?: string }) {
  const navigation = <>
    <a href="/docs" aria-current={current ? undefined : "page"}>Overview</a>
    {grouped(guides).map(({ group, items }) => <div key={group}><h2>{group}</h2>
      {items.map(({ href, title }) => <a key={href} href={href} aria-current={href === current ? "page" : undefined}>{title}</a>)}</div>)}
  </>;
  return <aside className="guide-menu">
    <button className="guide-search" type="button" hidden>
      <svg viewBox="0 0 20 20" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true"><circle cx="8" cy="8" r="6" /><path d="m13 13 5 5" /></svg>
      Search docs <kbd>⌘ K</kbd>
    </button>
    <details className="guide-mobile"><summary className="site-summary">Browse guides</summary><nav aria-label="All guides">{navigation}</nav></details>
    <nav className="guide-tree" aria-label="All guides">{navigation}</nav>
  </aside>;
}

const Search = () => <dialog className="guide-dialog" aria-label="Search documentation">
  <header>
    <input type="search" placeholder="Search documentation" aria-label="Search documentation" />
    <button type="button">Close</button>
  </header>
  <div role="status" />
  <nav aria-label="Search results" />
</dialog>;

const START = [
  { slug: "quickstart", title: "Make your first change", text: "Install Capsule, connect an agent, send a small task and commit the result." },
  { slug: "providers", title: "Set up your agents", text: "Install and sign in to Claude Code, Codex and the others, or use an API key." },
  { slug: "review", title: "Review what an agent did", text: "Read the diff, leave notes on lines, keep or reject each change, and commit." },
  { slug: "best-of-n", title: "Compare agents on one task", text: "Send the same prompt to several agents and keep the result you prefer." },
];

/** The first page of the documentation: where to start, then everything there is. */
export function GuidesPage({ guides }: { guides: Guide[] }) {
  return <SiteShell current="/docs">
    <div className="guide-layout guide-layout-wide">
      <Menu guides={guides} />
      <article className="guide">
        <h1>Capsule documentation</h1>
        <p className="guide-lead">Capsule runs the coding agents you already use, in one app on your own computer. You give each task its own conversation, watch the work, and review every change before you commit it.</p>
        <ul className="guide-start">{START.map(({ slug, title, text }) => <li key={slug}><a href={`/docs/${slug}`}><strong>{title}<Arrow /></strong><span>{text}</span></a></li>)}</ul>
        {grouped(guides).map(({ group, items }) => <section key={group} className="guide-group"><h2>{group}</h2>
          <ul>{items.map(({ href, title, description }) => <li key={href}><a href={href}>{title}</a><span>{description}</span></li>)}</ul></section>)}
      </article>
    </div>
    <Search />
  </SiteShell>;
}

/** Static HTML. Search and copy are added by `guide-client.ts`. */
export function GuidePage({ guides, index }: { guides: Guide[]; index: number }) {
  const page = guides[index]!;
  const previous = guides[index - 1];
  const next = guides[index + 1];
  return <SiteShell current="/docs">
    <div className="guide-layout">
      <Menu guides={guides} current={page.href} />
      <article className="guide">
        <header><span>{page.group}</span><button type="button" className="guide-copy" hidden>Copy page</button></header>
        <h1>{page.title}</h1>
        <div className="guide-prose" dangerouslySetInnerHTML={{ __html: page.html }} />
        <nav aria-label="Adjacent guides" className="guide-adjacent">
          {previous && <a href={previous.href}><span>Previous</span>{previous.title}</a>}
          {next && <a className="guide-next" href={next.href}><span>Next</span>{next.title}</a>}
        </nav>
      </article>
      {page.sections.length > 1 && <nav className="guide-toc" aria-label="On this page">
        <h2>On this page</h2>
        {page.sections.map((section) => <a href={"#" + section.id} key={section.id}>{section.heading}</a>)}
      </nav>}
    </div>
    <Search />
  </SiteShell>;
}
