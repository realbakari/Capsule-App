/*
 * What every page of the site does beyond being read. The pages work without
 * it, so each control it runs stays hidden until it is here.
 */
import { THEME_KEY } from "./site-content";

const root = document.documentElement;

const themeButton = document.querySelector<HTMLButtonElement>(".site-theme")!;
themeButton.hidden = false;
themeButton.onclick = () => {
  const system = matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  const next = (root.dataset.theme ?? system) === "dark" ? "light" : "dark";
  const apply = () => {
    // Back at the system's own side, the page follows the system again.
    if (next === system) delete root.dataset.theme; else root.dataset.theme = next;
  };
  try {
    if (next === system) localStorage.removeItem(THEME_KEY); else localStorage.setItem(THEME_KEY, next);
  } catch { /* The choice lasts for this page. */ }
  if (document.startViewTransition && !matchMedia("(prefers-reduced-motion: reduce)").matches) document.startViewTransition(apply);
  else apply();
};

const menu = document.querySelector<HTMLDetailsElement>(".site-mobile-nav")!;
document.addEventListener("click", (event) => { if (!menu.contains(event.target as Node)) menu.open = false; });
document.addEventListener("keydown", (event) => {
  if (event.key !== "Escape" || !menu.open) return;
  menu.open = false;
  menu.querySelector("summary")!.focus();
});

const download = document.querySelector<HTMLAnchorElement>("[data-windows]");
if (download && /Windows/u.test(navigator.userAgent)) {
  download.href = download.dataset.windows!;
  download.querySelector("span")!.textContent = "Download for Windows";
}

/*
 * A name for each system, since Google Analytics shows an event's details only
 * after someone sets them up there. Only the home page has `gtag` (site.tsx).
 */
const { gtag } = window as { gtag?: (command: "event", name: string) => void };
if (gtag) document.querySelectorAll<HTMLAnchorElement>('a[href*="/releases/download/"]').forEach((link) => {
  link.addEventListener("click", () => gtag("event", link.href.endsWith(".exe") ? "download_windows" : "download_mac"));
});

const copy = document.querySelector<HTMLButtonElement>(".site-copy");
if (copy) {
  const swap = copy.querySelector<HTMLElement>(".site-icon-swap")!;
  const status = document.querySelector(".site-source [role=status]")!;
  copy.hidden = false;
  copy.onclick = async () => {
    try {
      await navigator.clipboard.writeText(document.querySelector(".site-clone code")!.textContent!);
      swap.dataset.state = "done";
      status.textContent = "Command copied.";
    } catch {
      delete swap.dataset.state;
      status.textContent = "Couldn’t reach the clipboard. Select and copy the command above.";
    }
  };
}

if (document.querySelector("[data-island]")) void import("./scenes/scenes-client");
if (document.querySelector(".guide-dialog")) void import("./guide-client");
