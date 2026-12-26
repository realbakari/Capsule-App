import { EventEmitter } from "node:events";
import type { BrowserWindow, HandlerDetails, WindowOpenHandlerResponse } from "electron";
import { expect, it, vi } from "vitest";
import { browserPopups, siteTitle, type PopupOpener } from "./browser-popups";

class Page extends EventEmitter {
  handler!: (details: HandlerDetails) => WindowOpenHandlerResponse;
  constructor(public url = "https://app.example.com/login") { super(); }
  getURL = () => this.url;
  setWindowOpenHandler = (handler: (details: HandlerDetails) => WindowOpenHandlerResponse) => { this.handler = handler; };
  open = (url: string, disposition: HandlerDetails["disposition"]) => this.handler({ url, disposition } as HandlerDetails);
}
class Popup extends EventEmitter {
  title = "";
  webContents = new Page("https://id.example.org/authorize");
  setTitle = (title: string) => { this.title = title; };
  isDestroyed = () => false;
  destroy = vi.fn();
}

function setup() {
  const page = new Page();
  const tabs: unknown[] = [];
  const opened: BrowserWindow[] = [];
  browserPopups(page as unknown as PopupOpener, { openTab: (url, background) => tabs.push([url, background]), opened: (window) => opened.push(window) });
  return { page, tabs, opened };
}

it("gives a sign-in a confined window of its own, and any other new-tab link a tab", () => {
  const { page, tabs } = setup();
  const answer = page.open("https://id.example.org/authorize", "new-window");
  expect(answer).toMatchObject({ action: "allow", overrideBrowserWindowOptions: { title: "id.example.org",
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, webSecurity: true, webviewTag: false } } });
  expect(page.open("https://docs.example.com/", "foreground-tab")).toEqual({ action: "deny" });
  expect(page.open("https://docs.example.com/b", "background-tab")).toEqual({ action: "deny" });
  expect(tabs).toEqual([["https://docs.example.com/", false], ["https://docs.example.com/b", true]]);
});

it("takes the empty window sign-in libraries open first, and long addresses, but no other scheme", () => {
  const { page, tabs } = setup();
  expect(page.open("about:blank", "new-window").action).toBe("allow");
  expect(page.open(`https://id.example.org/?request=${"a".repeat(4000)}`, "new-window").action).toBe("allow");
  for (const url of ["file:///etc/passwd", "javascript:alert(1)", "mailto:a@example.com", "data:text/html,hi", "not an address"]) {
    expect(page.open(url, "new-window"), url).toEqual({ action: "deny" });
  }
  expect(tabs).toEqual([]);
});

it("keeps the window to the web, to one at a time, and closes it with its page", () => {
  const { page, tabs, opened } = setup();
  const popup = new Popup();
  page.emit("did-create-window", popup);
  expect(opened).toHaveLength(1);
  // It cannot open more, nor can the page while it is open.
  expect(popup.webContents.open("https://more.example.org/", "new-window")).toEqual({ action: "deny" });
  expect(page.open("https://second.example.org/", "new-window")).toEqual({ action: "deny" });
  expect(tabs).toEqual([["https://second.example.org/", false]]);
  const leaving = { preventDefault: vi.fn() };
  popup.webContents.emit("will-navigate", leaving, "https://id.example.org/next");
  expect(leaving.preventDefault).not.toHaveBeenCalled();
  popup.webContents.emit("will-redirect", leaving, "app-scheme://take-over");
  expect(leaving.preventDefault).toHaveBeenCalledOnce();
  // The page moving within its own site still waits; another site, as another tab, does not.
  page.emit("did-navigate", {}, "https://app.example.com/login?step=2");
  expect(popup.destroy).not.toHaveBeenCalled();
  page.emit("did-navigate", {}, "https://docs.example.com/");
  expect(popup.destroy).toHaveBeenCalledOnce();
  page.emit("destroyed");
  expect(popup.destroy).toHaveBeenCalledTimes(2);
  popup.emit("closed");
  expect(page.open("https://id.example.org/authorize", "new-window").action).toBe("allow");
});

it("names the site in the title whatever the page calls itself", () => {
  const { page } = setup();
  const popup = new Popup();
  page.emit("did-create-window", popup);
  const event = { preventDefault: vi.fn() };
  popup.emit("page-title-updated", event, "Your bank");
  expect(event.preventDefault).toHaveBeenCalledOnce();
  expect(popup.title).toBe("id.example.org: Your bank");
  // An empty window the page writes into answers for that page.
  popup.webContents.url = "about:blank";
  popup.emit("page-title-updated", event, "Your bank");
  expect(popup.title).toBe("app.example.com: Your bank");
  expect(siteTitle("https://a.example.com/", "https://a.example.com/")).toBe("a.example.com");
});
