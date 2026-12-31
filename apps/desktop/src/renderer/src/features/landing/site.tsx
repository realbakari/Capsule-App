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
import { HOME, MAC_DOWNLOAD, PUBLIC_PAGES, QUESTIONS, RELEASE, RELEASES, REPO, SITE, THEME_KEY } from "./site-content";
import { UsePage, USES } from "./UsePage";
export { SITE } from "./site-content";

/** Applied before the first paint, so a reader who chose the other theme never sees a flash of this one. */
export const THEME_SCRIPT = `try{const t=localStorage.getItem(${JSON.stringify(THEME_KEY)});if(t)document.documentElement.dataset.theme=t}catch{}`;

/** Google Tag Manager and the proof to Search Console that the site is ours. On the home page alone: the web app is on this address too. */
const GOOGLE = { verification: "d_5scgc6LSGkGz9i-qnYQyubsAP-XV0jfX-MH16IiG4", tags: "https://www.googletagmanager.com/gtm.js?id=GTM-T6F3NL7K" };
export const GOOGLE_SCRIPT = "window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}gtag('js',new Date());";

interface Page { path: string; title: string; description: string; body: ReactNode; /** What search engines read about it, beyond the words. */ facts?: object; unlisted?: boolean;
  /** The picture a shared link shows, in the site's `share` folder. */ share?: string;
  /** The day it last changed. Left out where the build cannot know: a wrong date makes a crawler ignore them all. */ changed?: string }

const organization = { "@type": "Organization", name: "Capsule", url: SITE, logo: `${SITE}/icon.png`, sameAs: [REPO] };
const picture = (share: string) => `${SITE}/share/${share}.png`;
const homeFacts = { "@graph": [
  { "@type": "WebSite", name: "Capsule", url: SITE },
  { "@type": "SoftwareApplication", name: "Capsule", description: HOME.description, url: SITE, image: picture("home"), screenshot: `${SITE}/pictures/review-light.webp`, applicationCategory: "DeveloperApplication",
    operatingSystem: "macOS, Windows", softwareVersion: RELEASE, downloadUrl: MAC_DOWNLOAD, license: "https://opensource.org/license/mit", offers: { "@type": "Offer", price: "0", priceCurrency: "USD" }, publisher: organization },
] };
const questionFacts = { "@type": "FAQPage", mainEntity: QUESTIONS.flatMap(({ items }) => items).map(({ question, answer }) => ({ "@type": "Question", name: question, acceptedAnswer: { "@type": "Answer", text: answer } })) };
const article = (type: string, path: string, headline: string, description: string, share: string) => ({ "@type": type, headline, description, url: SITE + path, image: picture(share), inLanguage: "en", author: organization, publisher: organization });
const trail = (guide: Guide) => ({ "@type": "BreadcrumbList", itemListElement: [{ name: "Documentation", item: `${SITE}/docs` }, { name: guide.title, item: SITE + guide.href }].map((item, index) => ({ "@type": "ListItem", position: index + 1, ...item })) });

export function sitePages(guides: Guide[]): Page[] {
  return [
    { path: "/", title: HOME.search, description: HOME.description, body: <LandingPage />, facts: homeFacts, changed: RELEASES[0]!.date },
    ...PUBLIC_PAGES.map((page) => ({ path: `/${page.slug}`, title: page.search, description: page.description, body: <PublicPage slug={page.slug} />, facts: page.slug === "faq" ? questionFacts : undefined, changed: page.slug === "updates" ? RELEASES[0]!.date : undefined })),
    ...USES.map((use) => ({ path: `/use/${use.slug}`, title: `${use.search} · Capsule`, description: use.description, body: <UsePage use={use} />, share: use.slug, facts: article("Article", `/use/${use.slug}`, use.title, use.description, use.slug) })),
    { path: "/docs", title: "Documentation · Capsule", description: "Install Capsule, connect your coding agents, and make and review your first change. Guides and reference for every feature.", body: <GuidesPage guides={guides} />, share: "docs" },
    ...guides.map((guide, index) => ({ path: guide.href, title: `${guide.result.title} · Capsule`, description: guide.result.description, share: "docs", body: <GuidePage guides={guides} index={index} />, facts: { "@graph": [article("TechArticle", guide.href, guide.result.title, guide.result.description, "docs"), trail(guide)] } })),
    ...POLICY_PAGES.map((page) => ({ path: `/${page.slug}`, title: `${page.title} · Capsule`, description: `${page.title} for Capsule, a desktop app for coding agents.`, body: <PolicyPage page={page} /> })),
    { path: "/404", title: "Page not found · Capsule", description: "", unlisted: true, body: <SiteShell current=""><header className="site-page-heading"><h1>Page not found</h1><p>It may have moved. Try the <a href="/docs">documentation</a> or the <a href="/">home page</a>.</p></header></SiteShell> },
  ];
}

/** One whole document. `files` are the built stylesheet and script, and `policy` its content policy. */
export function renderPage(page: Page, files: { css: string; js: string }, policy: string): string {
  const address = SITE + (page.path === "/" ? "/" : page.path);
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
      <meta property="og:type" content="website" /><meta property="og:site_name" content="Capsule" />
      <meta property="og:title" content={page.title} /><meta property="og:description" content={page.description} /><meta property="og:url" content={address} />
      <meta property="og:image" content={picture(page.share ?? "home")} /><meta property="og:image:width" content="1200" /><meta property="og:image:height" content="630" />
      <meta property="og:image:alt" content={page.share ? page.title : "Capsule reviewing a change that a coding agent made"} />
      <meta name="twitter:card" content="summary_large_image" />
    </>}
    <meta name="theme-color" media="(prefers-color-scheme: light)" content="#fbfaf8" />
    <meta name="theme-color" media="(prefers-color-scheme: dark)" content="#0d0d0c" />
    <link rel="icon" href="/favicon.png" />
    <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
    <link rel="stylesheet" href={files.css} />
    <script type="module" src={files.js} />
    {page.facts ? <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify({ "@context": "https://schema.org", ...page.facts }).replaceAll("<", "\\u003c") }} /> : null}
  </>);
  return `<!doctype html>\n<html lang="en"><head>${head}</head><body>${renderToString(page.body)}</body></html>\n`;
}
