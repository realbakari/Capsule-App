import { POLICY_PAGES } from "./policies.generated";
import { SiteShell } from "./SiteShell";

/*
 * A policy page: privacy, security or terms.
 *
 * The words come from the Markdown at the repository root, converted at build
 * time, so the page and the file someone reads in the source cannot disagree.
 * The HTML is ours, generated from our own files by our own converter, which
 * escapes everything it does not recognise.
 */

export function PolicyPage({ page }: { page: (typeof POLICY_PAGES)[number] }) {
  // The file's headings start one level down, as they sit under the page's own.
  const html = page.html.replace(/^<h2>.*?<\/h2>/, "").replace(/<(\/?)h([3-6])>/g, (_, close: string, level: string) => `<${close}h${Number(level) - 1}>`);
  return (
    <SiteShell current={`/${page.slug}`}><div className="policy-page">
      <nav className="policy-nav" aria-label="Policies">
        {POLICY_PAGES.map((item) => <a key={item.slug} href={`/${item.slug}`} aria-current={item === page ? "page" : undefined}>{item.title}</a>)}
      </nav>
      <h1>{page.title}</h1>
      <article className="guide-prose" dangerouslySetInnerHTML={{ __html: html }} />
    </div></SiteShell>
  );
}
