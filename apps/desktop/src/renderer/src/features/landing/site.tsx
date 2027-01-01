/*
 * The website as documents: every page's words, and what its head says about
 * it. `scripts/build-site.mjs` runs this and writes the files.
 */
import type { ReactNode } from "react";
import { renderToStaticMarkup, renderToString } from "react-dom/server";
import { GuidePage, GuidesPage, type Guide } from "./GuidePage";
import { LandingPage } from "./LandingPage";
import { PolicyPage } from "./PolicyPage";
import { PublicPage } from "./PublicPage";
import { POLICY_PAGES } from "./policies.generated";
import { SiteShell } from "./SiteShell";
import { FEED, HOME, PUBLIC_PAGES, RELEASES, SITE, THEME_KEY } from "./site-content";
import { pageFacts, sharePicture, type PageFacts } from "./site-facts";
import { textPath } from "./site-text";
import { UsePage, USES } from "./UsePage";
export { SITE } from "./site-content";
export { textFiles } from "./site-text";

/** Applied before the first paint, so a reader who chose the other theme never sees a flash of this one. */
export const THEME_SCRIPT = `try{const t=localStorage.getItem(${JSON.stringify(THEME_KEY)});if(t)document.documentElement.dataset.theme=t}catch{}`;

/** Google Tag Manager and the proof to Search Console that the site is ours. On the home page alone: the web app is on this address too. */
const GOOGLE = { verification: "d_5scgc6LSGkGz9i-qnYQyubsAP-XV0jfX-MH16IiG4", tags: "https://www.googletagmanager.com/gtm.js?id=GTM-T6F3NL7K" };
export const GOOGLE_SCRIPT = "window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}gtag('js',new Date());";

const POLICY_DESCRIPTIONS: Record<string, string> = {
  privacy: "What Capsule stores on your computer, what it sends and when, what an agent’s provider gets, and what the optional usage reports contain.",
  security: "How to report a vulnerability in Capsule in private, which versions get fixes, what the app protects and what it does not.",
  terms: "Capsule is free under the MIT license and is not a service. What you are responsible for, other people’s software, warranty and liability.",
};

export interface Page extends PageFacts {
  body: ReactNode;
  /** Its heading in the list for models. */ group: string;
  /** Its words, where they were written as Markdown. Otherwise they are read from `body`. */ markdown?: string;
  unlisted?: boolean;
}

/** `policies` holds the Markdown of each policy by its page's name. */
export function sitePages(guides: Guide[], policies: Record<string, string>): Page[] {
  const documentation = { name: "Documentation", path: "/docs" };
  return [
    { path: "/", name: "Capsule", kind: "WebPage", group: "Capsule", title: HOME.search, description: HOME.description, body: <LandingPage />, changed: RELEASES[0]!.date },
    ...PUBLIC_PAGES.map((page): Page => ({ path: `/${page.slug}`, name: page.title, kind: page.slug === "faq" ? "FAQPage" : "WebPage", group: "Capsule", title: page.search, description: page.description, body: <PublicPage slug={page.slug} />, changed: page.slug === "updates" ? RELEASES[0]!.date : undefined })),
    ...USES.map((use): Page => ({ path: `/use/${use.slug}`, name: use.title, kind: "Article", group: "What people use it for", title: `${use.search} · Capsule`, description: use.description, body: <UsePage use={use} />, share: use.slug })),
    { ...documentation, kind: "CollectionPage", group: "Capsule", title: "Documentation · Capsule", description: "Install Capsule, connect your coding agents, and make and review your first change. Guides and reference for every feature.", body: <GuidesPage guides={guides} />, share: "docs" },
    ...guides.map((guide, index): Page => ({ path: guide.href, name: guide.title, kind: "TechArticle", group: guide.group, title: `${guide.result.title} · Capsule`, description: guide.result.description, share: "docs", under: documentation, body: <GuidePage guides={guides} index={index} />, markdown: guide.markdown })),
    ...POLICY_PAGES.map((page): Page => ({ path: `/${page.slug}`, name: page.title, kind: "WebPage", group: "Optional", title: `${page.title} · Capsule`, description: POLICY_DESCRIPTIONS[page.slug]!, body: <PolicyPage page={page} />, markdown: policies[page.slug] })),
    { path: "/404", name: "Page not found", kind: "WebPage", group: "", title: "Page not found · Capsule", description: "", unlisted: true, body: <SiteShell current=""><header className="site-page-heading"><h1>Page not found</h1><p>It may have moved. Try the <a href="/docs">documentation</a> or the <a href="/">home page</a>.</p></header></SiteShell> },
  ];
}

/** One whole document. `files` are the built stylesheet and script, and `policy` its content policy. */
export function renderPage(page: Page, files: { css: string; js: string }, policy: string): string {
  const address = SITE + page.path;
  const head = renderToStaticMarkup(<>
    <meta charSet="utf-8" />
    <meta httpEquiv="Content-Security-Policy" content={policy} />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    {page.path === "/" ? <>
      <meta name="google-site-verification" content={GOOGLE.verification} />
      <script async src={GOOGLE.tags} />
      <script dangerouslySetInnerHTML={{ __html: GOOGLE_SCRIPT }} />
    </> : null}
    <title>{page.title}</title>
    {page.unlisted ? <meta name="robots" content="noindex" /> : <>
      <meta name="description" content={page.description} />
      <link rel="canonical" href={address} />
      <link rel="alternate" type="text/markdown" href={textPath(page.path)} />
      {page.path === "/" || page.path === "/updates" ? <link rel="alternate" type="application/rss+xml" title="Capsule changelog" href={FEED} /> : null}
      <meta property="og:type" content={page.kind.endsWith("Article") ? "article" : "website"} /><meta property="og:site_name" content="Capsule" />
      <meta property="og:title" content={page.title} /><meta property="og:description" content={page.description} /><meta property="og:url" content={address} />
      <meta property="og:image" content={sharePicture(page.share)} /><meta property="og:image:width" content="1200" /><meta property="og:image:height" content="630" />
      <meta property="og:image:alt" content={page.share ? page.title : "Claude Code and Codex working together in a Capsule channel"} />
      <meta name="twitter:card" content="summary_large_image" />
    </>}
    <meta name="theme-color" media="(prefers-color-scheme: light)" content="#fbfaf8" />
    <meta name="theme-color" media="(prefers-color-scheme: dark)" content="#0d0d0c" />
    <link rel="icon" href="/favicon.png" /><link rel="apple-touch-icon" href="/icon.png" />
    <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
    <link rel="stylesheet" href={files.css} />
    <script type="module" src={files.js} />
    {page.unlisted ? null : <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: pageFacts(page).replaceAll("<", "\\u003c") }} />}
  </>);
  return `<!doctype html>\n<html lang="en"><head>${head}</head><body>${renderToString(page.body)}</body></html>\n`;
}
