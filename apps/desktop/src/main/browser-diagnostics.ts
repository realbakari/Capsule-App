import type { Session, WebContents } from "electron";

interface PageDiagnostic { kind: "console" | "load" | "request" | "crash"; detail: string; at: string }
const entries = new WeakMap<WebContents, PageDiagnostic[]>();
const loadFailures = new WeakMap<WebContents, string>();
const LIMIT = 80;
const LEVELS = ["debug", "info", "warning", "error"];

/** On-demand page diagnostics, never persisted and never a full network/body log. */
export function observeBrowser(contents: WebContents): void {
  if (entries.has(contents)) return;
  const ring: PageDiagnostic[] = [];
  entries.set(contents, ring);
  const append = (kind: PageDiagnostic["kind"], detail: string) => note(contents, kind, detail);
  contents.on("console-message", (_event, level, message, line, source) => {
    append("console", `${LEVELS[level] ?? level}: ${message.slice(0, 1200)}${source ? ` (${withoutQuery(source)}:${line})` : ""}`);
  });
  contents.on("did-fail-load", (_event, code, description, _url, isMainFrame) => {
    if (code !== -3) append("load", `${isMainFrame ? "Page" : "Subframe"} load failed (${code}): ${description}`);
    if (isMainFrame && code !== -3) loadFailures.set(contents, description);
  });
  contents.on("render-process-gone", (_event, details) => append("crash", `Page process ended: ${details.reason}`));
  contents.on("did-start-navigation", (_event, _url, inPlace, isMainFrame) => {
    if (isMainFrame && !inPlace) { ring.length = 0; loadFailures.delete(contents); }
  });
}

/** The requests of a session's pages that failed: which, and how. Never what was sent or came back. */
export function observeRequests(session: Session): void {
  session.webRequest.onCompleted(({ webContents, method, url, statusCode }) => {
    if (webContents && statusCode >= 400) note(webContents, "request", `${method} ${withoutQuery(url)} answered ${statusCode}`);
  });
  session.webRequest.onErrorOccurred(({ webContents, method, url, error }) => {
    if (webContents && !/ERR_(ABORTED|BLOCKED_BY_CLIENT)/.test(error)) note(webContents, "request", `${method} ${withoutQuery(url)} failed: ${error}`);
  });
}

function note(contents: WebContents, kind: PageDiagnostic["kind"], detail: string): void {
  const ring = entries.get(contents);
  if (!ring) return;
  ring.push({ kind, detail: detail.slice(0, 1500), at: new Date().toISOString() });
  if (ring.length > LIMIT) ring.shift();
}

/** An address without what follows a question mark, where tokens travel. */
const withoutQuery = (url: string) => url.split(/[?#]/u)[0]!.slice(0, 300);

export function browserLoadFailure(contents: WebContents): string | undefined {
  return loadFailures.get(contents);
}

export function browserDiagnostics(contents: WebContents): PageDiagnostic[] {
  return (entries.get(contents) ?? []).map((entry) => ({ ...entry }));
}
