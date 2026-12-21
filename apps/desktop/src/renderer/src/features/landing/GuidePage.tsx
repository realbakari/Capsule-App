import { SiteShell } from "./SiteShell";

interface Guide {
  href: string;
  group: string;
  title: string;
  description: string;
  html: string;
  sections: Array<{id: string; heading: string}>;
}

/** Static HTML. Search and copy are enhanced separately without loading the app. */
export function GuidePage({ guides, index }: {guides: Guide[]; index: number}) {
  const page = guides[index]!;
  const previous = guides[index - 1];
  const next = guides[index + 1];
  const navigation = guides.map((guide, i) => <div key={guide.href}>
    {guide.group !== guides[i - 1]?.group && <h2>{guide.group}</h2>}
    <a href={guide.href} aria-current={i === index ? "page" : undefined}>{guide.title}</a>
  </div>);
  return <SiteShell current="/docs">
    <div className="guide-layout">
      <aside className="guide-menu">
        <button className="guide-search" type="button" hidden>
          <svg viewBox="0 0 20 20" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true"><circle cx="8" cy="8" r="6"/><path d="m13 13 5 5"/></svg>
          Search docs <kbd>⌘ K</kbd>
        </button>
        <details className="guide-mobile"><summary className="site-summary">Browse guides</summary><nav aria-label="All guides">{navigation}</nav></details>
        <nav className="guide-tree" aria-label="All guides">{navigation}</nav>
      </aside>
      <article className="guide">
        <header><span>{page.group}</span><button type="button" className="guide-copy" hidden>Copy page</button></header>
        <h1>{page.title}</h1>
        <div className="guide-prose" dangerouslySetInnerHTML={{__html:page.html}} />
        <nav aria-label="Adjacent guides" className="guide-adjacent">
          {previous && <a href={previous.href}><span>← Previous</span>{previous.title}</a>}
          {next && <a className="guide-next" href={next.href}><span>Next →</span>{next.title}</a>}
        </nav>
      </article>
      {page.sections.length > 0 && <nav className="guide-toc" aria-label="On this page">
        <h2>On this page</h2>
        {page.sections.map(section => <a href={"#" + section.id} key={section.id}>{section.heading}</a>)}
      </nav>}
    </div>
    <dialog className="guide-dialog" aria-label="Search documentation">
      <header>
        <input type="search" placeholder="Search documentation" aria-label="Search documentation" />
        <button type="button">Close</button>
      </header>
      <div role="status" />
      <nav aria-label="Search results" />
    </dialog>
  </SiteShell>;
}
