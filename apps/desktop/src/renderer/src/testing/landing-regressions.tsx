import { createRoot } from "react-dom/client";
import { WebRoot } from "../features/landing/WebRoot";
import { PolicyPage } from "../features/landing/PolicyPage";
import { PublicPage } from "../features/landing/PublicPage";
import { GUIDES, PUBLIC_PAGES } from "../features/landing/site-content";

function assert(value: unknown, message: string): asserts value { if (!value) throw new Error(message); }
async function settle() { await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))); }

/** What reaches past the page's own width, so a failure names it. */
function tooWide(page: HTMLElement): string {
  const edge = page.clientWidth;
  const past = Array.from(page.querySelectorAll<HTMLElement>("*")).filter((element) => element.getBoundingClientRect().right > edge + 0.5);
  return `${page.scrollWidth} in ${edge}, window ${innerWidth}: ${past.slice(0, 5).map((element) => `${element.tagName}.${element.getAttribute("class") ?? ""}`).join(", ") || "nothing measured"}`;
}

export async function runLandingRegressions() {
  const host = document.getElementById("root");
  const styles = document.querySelector<HTMLStyleElement>("#composer-test-styles");
  assert(host && styles, "Landing test host missing");
  const previousMedia = styles.media;
  // Another suite may have left the host at a fixed width. The site fills the window.
  const previousStyle = host.style.cssText;
  const clipboard = Object.getOwnPropertyDescriptor(navigator, "clipboard");
  const root = createRoot(host);
  let copied = "";
  try {
    styles.media = "all";
    host.style.cssText = "";
    root.render(<WebRoot />); await settle();
    const page = host.querySelector<HTMLElement>(".site");
    assert(page, "Public landing page did not render");
    assert(Math.abs(page.offsetWidth - innerWidth) <= 1, `Landing page is ${page.offsetWidth} wide in a window of ${innerWidth}`);
    assert(page.scrollWidth <= page.clientWidth, `Landing page overflows horizontally (${tooWide(page)})`);
    assert(page.scrollHeight > page.clientHeight, "Landing page cannot scroll");
    // Every scene draws one design, the one made for this viewport, and fits its column.
    const scenes = Array.from(page.querySelectorAll<HTMLElement>("[data-scene]"));
    assert(scenes.length === 5, `Expected five scenes, found ${scenes.length}`);
    for (const scene of scenes) {
      const views = Array.from(scene.querySelectorAll<HTMLElement>(".stage-view"));
      const fit = views[0]?.querySelector<HTMLElement>(".stage-fit")?.getBoundingClientRect();
      const drawn = views[0]?.querySelector<HTMLElement>(".stage-canvas")?.getBoundingClientRect();
      assert(views.length === 1 && views[0]!.dataset.layout === (innerWidth >= 720 ? "wide" : "compact"), `${scene.dataset.scene} does not match the viewport`);
      assert(fit && drawn && fit.width > 0 && Math.abs(fit.width - drawn.width) < 1 && Math.abs(fit.height - drawn.height) < 1, `${scene.dataset.scene} does not fill its column`);
    }
    for (const link of Array.from(page.querySelectorAll<HTMLAnchorElement>('a[href^="#"]'))) {
      assert(page.querySelector(link.hash), `Missing section target ${link.hash}`);
    }
    assert(page.querySelector('.site-hero a[href="/docs"]'), "Quickstart missing");
    assert(page.querySelector('footer a[href="/faq"]'), "Setup answers unreachable");
    const source = page.querySelector<HTMLDetailsElement>(".site-source");
    assert(source, "Source installation missing");
    source.querySelector("summary")?.click(); await settle();
    const copy = source.querySelector<HTMLButtonElement>("button");
    assert(copy, "Source copy action missing");
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async (value: string) => { copied = value; } } });
    copy.click(); await settle();
    assert(copied === source.querySelector("code")?.textContent && source.textContent?.includes("Command copied."), "Copy did not use the displayed command");
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async () => { throw new Error("denied"); } } });
    copy.click(); await settle();
    assert(source.textContent?.includes("Select and copy"), "Clipboard failure has no recovery");
    // Site disclosures carry a class, so the app's own chevron rule for bare summaries stays off them.
    for (const element of Array.from(page.querySelectorAll("summary"))) {
      assert(!element.matches(":not([class]):not([aria-label])"), "A site disclosure picked up the app's summary chevron");
    }
    // Scenes are single labelled images; nothing inside them is focusable or read out, and each can be paused.
    for (const scene of scenes) {
      const picture = scene.querySelector('[role="img"]');
      assert(picture && picture.getAttribute("aria-label"), "Scene without a label");
      assert(!picture.querySelector("a, button, input, textarea, [tabindex], h1, h2, h3"), "Focusable control or heading inside a scene");
      assert(picture.querySelector(".stage-canvas")?.hasAttribute("inert"), "Scene content can take focus");
      assert(scene.querySelector("button.stage-control"), "Scene without a control");
    }
    for (const route of PUBLIC_PAGES) {
      root.render(<PublicPage slug={route.slug} />); await settle();
      const publicPage = host.querySelector<HTMLElement>(".site");
      assert(publicPage && publicPage.scrollWidth <= publicPage.clientWidth, `${route.slug} overflows`);
      assert(host.querySelector("main h1")?.textContent === route.title, `Wrong page at ${route.slug}`);
      assert(host.querySelectorAll("main h1").length === 1, `${route.slug} has competing page headings`);
    }
    root.render(<PublicPage slug="faq" />); await settle();
    const question = host.querySelector<HTMLDetailsElement>(".site-question-list details");
    const summary = question?.querySelector("summary");
    assert(question && summary, "Setup answer missing");
    assert(!question.open, "Setup details should begin collapsed");
    summary.click(); await settle();
    assert(question.open && question.textContent?.includes("project folder"), "Setup answer does not expand");
    summary.click(); await settle();
    assert(!question.open, "Setup answer cannot be closed");
    root.render(<PublicPage slug="features" />); await settle();
    assert(host.querySelectorAll("[data-scene]").length === 4 && !host.querySelector('[role="tab"]'), "Features page does not show its scenes");
    root.render(<PublicPage slug="resources" />); await settle();
    const guides = Array.from(host.querySelectorAll<HTMLAnchorElement>(".site-guides a"));
    assert(new Set(guides.map((link) => link.pathname)).size === GUIDES.length, "A guide is missing from the guides page");
    assert(host.querySelectorAll(".site-guides section").length === new Set(GUIDES.map((guide) => guide.category)).size, "A guide category has no group");
    for (const slug of ["privacy", "security", "terms"]) {
      root.render(<PolicyPage slug={slug} />); await settle();
      const policy = host.querySelector<HTMLElement>(".site");
      const body = policy?.querySelector(".policy-body");
      assert(policy && body, `Missing ${slug} page`);
      assert(body.querySelectorAll("h1").length === 1, `${slug} page is missing its main heading`);
      assert(policy.scrollWidth <= policy.clientWidth, `${slug} page overflows`);
      assert(getComputedStyle(body).color === "rgb(164, 164, 156)", "Policy text left the site palette (--site-text-2)");
    }
  } finally {
    root.unmount(); styles.media = previousMedia; host.style.cssText = previousStyle;
    if (clipboard) Object.defineProperty(navigator, "clipboard", clipboard);
    else Reflect.deleteProperty(navigator, "clipboard");
  }
  return `Landing regressions passed (${innerWidth}px)`;
}
