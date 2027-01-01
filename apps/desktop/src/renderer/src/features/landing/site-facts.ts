/*
 * What a page tells search engines beyond its words (schema.org). Every page
 * carries one graph: who publishes, the website, the page and its place in it.
 * The nodes name each other by `@id`, so a page needs no second copy of any.
 */
import { AGENTS, HOME, MAC_DOWNLOAD, QUESTIONS, RELEASE, RELEASES, releaseUrl, REPO, SITE, WINDOWS_DOWNLOAD } from "./site-content";

export type PageKind = "WebPage" | "CollectionPage" | "FAQPage" | "Article" | "TechArticle";
export interface PageFacts {
  path: string; name: string; title: string; description: string; kind: PageKind; share?: string; changed?: string;
  /** The page above it, when that is not the home page. */ under?: { name: string; path: string };
}

export const sharePicture = (share = "home") => `${SITE}/share/${share}.png`;
const ref = (id: string) => ({ "@id": `${SITE}/#${id}` });

const organization = { "@type": "Organization", ...ref("organization"), name: "Capsule", url: SITE, logo: { "@type": "ImageObject", url: `${SITE}/icon.png` }, sameAs: [REPO] };
const website = { "@type": "WebSite", ...ref("website"), name: "Capsule", url: `${SITE}/`, description: HOME.description, inLanguage: "en", publisher: ref("organization") };
const app = {
  "@type": "SoftwareApplication", ...ref("app"), name: "Capsule", description: HOME.description, url: `${SITE}/`, image: sharePicture(), screenshot: `${SITE}/pictures/review-light.webp`,
  applicationCategory: "DeveloperApplication", operatingSystem: "macOS, Windows 10, Windows 11", softwareRequirements: "A Mac with Apple Silicon, or Windows on x64 (preview)",
  softwareVersion: RELEASE, dateModified: RELEASES[0]!.date, releaseNotes: releaseUrl(RELEASE), downloadUrl: [MAC_DOWNLOAD, WINDOWS_DOWNLOAD], installUrl: `${SITE}/#download`,
  softwareHelp: { "@type": "CreativeWork", url: `${SITE}/docs` }, sameAs: [REPO], license: "https://opensource.org/license/mit", isAccessibleForFree: true,
  offers: { "@type": "Offer", price: "0", priceCurrency: "USD" }, publisher: ref("organization"),
  featureList: [
    `Runs ${AGENTS.map(({ name }) => name).join(", ")}`,
    "Channels where up to eight agents hand each other work and ask you to decide",
    "Switch agents between two turns of a conversation",
    "Compare up to four agents on the same prompt, each in its own Git worktree",
    "Review each change, and have a second agent check it",
    "Checkpoints that put back the files, the conversation or both",
  ],
};
const questions = { mainEntity: QUESTIONS.flatMap(({ items }) => items).map(({ question, answer }) => ({ "@type": "Question", name: question, acceptedAnswer: { "@type": "Answer", text: answer } })) };

export function pageFacts(page: PageFacts): string {
  const url = SITE + page.path;
  const home = page.path === "/";
  const trail = [{ name: "Capsule", path: "/" }, ...(page.under ? [page.under] : []), page];
  const node = {
    "@type": page.kind, "@id": `${url}#page`, url, name: page.title, description: page.description, inLanguage: "en", image: sharePicture(page.share), isPartOf: ref("website"), publisher: ref("organization"),
    ...(page.changed ? { dateModified: page.changed } : {}),
    ...(page.kind.endsWith("Article") ? { headline: page.name, author: ref("organization"), mainEntityOfPage: url } : {}),
    ...(page.kind === "FAQPage" ? questions : {}),
    ...(home ? { mainEntity: ref("app") } : { breadcrumb: { "@id": `${url}#trail` } }),
  };
  const crumbs = { "@type": "BreadcrumbList", "@id": `${url}#trail`, itemListElement: trail.map(({ name, path }, index) => ({ "@type": "ListItem", position: index + 1, name, item: SITE + path })) };
  return JSON.stringify({ "@context": "https://schema.org", "@graph": [organization, website, node, home ? app : crumbs] });
}
