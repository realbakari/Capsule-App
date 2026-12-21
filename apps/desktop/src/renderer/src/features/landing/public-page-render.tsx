import { GuidePage } from "./GuidePage";
import { renderToString } from "react-dom/server";
import { PublicPage } from "./PublicPage";
import { PolicyPage } from "./PolicyPage";
import { PUBLIC_PAGES } from "./site-content";
export { SITE } from "./site-content";
import { POLICY_PAGES } from "./policies.generated";

export function renderPublicPages(guides: Parameters<typeof GuidePage>[0]["guides"] = []) {
  return [
    ...guides.map((guide, index) => ({ slug: guide.href.slice(1), title: guide.title, description: guide.description, html: renderToString(<GuidePage guides={guides} index={index} />) })),
    ...PUBLIC_PAGES.map((page) => ({ ...page, html: renderToString(<PublicPage slug={page.slug} />) })),
    ...POLICY_PAGES.map((page) => ({ slug: page.slug, title: page.title, description: `${page.title} for Capsule, a desktop workspace for coding agents.`, html: renderToString(<PolicyPage slug={page.slug} />) })),
  ];
}
