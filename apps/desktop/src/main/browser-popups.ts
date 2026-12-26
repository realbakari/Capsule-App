import type { BrowserWindow, HandlerDetails, WebContents, WindowOpenHandlerResponse } from "electron";
import { readNavigableUrl } from "./browser-tools";

/** The part of a page that opens windows; a test needs no more of it. */
export type PopupOpener = Pick<WebContents, "setWindowOpenHandler" | "getURL" | "on" | "once">;

/**
 * Windows a page in the built-in browser may open.
 *
 * A page that asks for a window of its own, as "Sign in with" buttons do, gets
 * one: the sign-in ends by handing its result to the page that opened it, and
 * a tab has no way back to that page. Any other new-tab link opens as a tab.
 *
 * The window is as confined as the page: same sandbox, same storage, web
 * addresses only. It has no address bar, so its title names the site. One at a
 * time, and it cannot open more.
 */
export function browserPopups(opener: PopupOpener, options: {
  openTab(url: string, background: boolean): void;
  opened?(window: BrowserWindow): void;
}): void {
  let popup: BrowserWindow | undefined;
  let openedFrom: string | undefined;
  opener.setWindowOpenHandler((details: HandlerDetails): WindowOpenHandlerResponse => {
    // Never forward page-supplied custom schemes to an external application.
    const target = readNavigableUrl(details.url);
    // Sign-in libraries often open an empty window first and point it at the provider next.
    const blank = details.url === "about:blank" || details.url === "";
    if (details.disposition === "new-window" && (blank || isWebAddress(details.url)) && !popup) {
      return {
        action: "allow",
        overrideBrowserWindowOptions: {
          minWidth: 320, minHeight: 320, autoHideMenuBar: true, fullscreenable: false, title: siteTitle(blank ? opener.getURL() : details.url),
          webPreferences: { nodeIntegration: false, nodeIntegrationInSubFrames: false, nodeIntegrationInWorker: false,
            contextIsolation: true, sandbox: true, webSecurity: true, allowRunningInsecureContent: false, webviewTag: false, safeDialogs: true },
        },
      };
    }
    if (target.url) options.openTab(target.url, details.disposition === "background-tab");
    return { action: "deny" };
  });
  opener.on("did-create-window", (window) => {
    popup = window;
    openedFrom = siteOf(opener.getURL());
    const contents = window.webContents;
    contents.setWindowOpenHandler(() => ({ action: "deny" }));
    // The page can keep writing to a window it opened empty, so that one carries the page's own name.
    const address = (from: WebContents) => isWebAddress(from.getURL()) ? from.getURL() : opener.getURL();
    const guard = (event: { preventDefault(): void }, url: string) => { if (!isWebAddress(url)) event.preventDefault(); };
    contents.on("will-navigate", guard);
    contents.on("will-redirect", guard);
    window.on("page-title-updated", (event, title) => {
      event.preventDefault();
      window.setTitle(siteTitle(address(contents), title));
    });
    contents.on("did-navigate", () => window.setTitle(siteTitle(address(contents))));
    window.once("closed", () => { if (popup === window) popup = undefined; });
    options.opened?.(window);
  });
  // A sign-in means nothing without the page waiting for it. The panel's tabs share one page, so
  // choosing or closing a tab takes that page to another site rather than ending it.
  const close = () => { if (popup && !popup.isDestroyed()) popup.destroy(); };
  opener.on("did-navigate", (_event, url) => { if (popup && siteOf(url) !== openedFrom) close(); });
  opener.once("destroyed", close);
}

/** Sign-in addresses run long, so only the scheme is judged here. */
export function isWebAddress(url: string): boolean {
  try { return ["http:", "https:"].includes(new URL(url).protocol); } catch { return false; }
}

function siteOf(url: string): string | undefined {
  try { return new URL(url).origin; } catch { return undefined; }
}

/** The site first, always from the address: a page can call itself anything. */
export function siteTitle(url: string, title?: string): string {
  let host = "";
  try { host = new URL(url).host; } catch { /* Not an address yet. */ }
  const name = title?.trim();
  if (!host) return "New window";
  return name && name !== host && name !== url ? `${host}: ${name}` : host;
}
