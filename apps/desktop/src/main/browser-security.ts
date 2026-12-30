import type { Session, WebContents } from "electron";
import { observeRequests } from "./browser-diagnostics";

const configured = new WeakSet<Session>();

/**
 * What a page in the panel may do, as in any browser: put text on the clipboard
 * from its own Copy button, and fill the panel. Nothing here reads or listens.
 */
const VISIBLE_PAGE = new Set(["clipboard-sanitized-write", "fullscreen"]);

/** A refused permission in words, for the ones a person would notice are missing. */
const ASKED_FOR: Record<string, string> = {
  "clipboard-read": "read the clipboard", geolocation: "know your location", notifications: "send notifications", "display-capture": "record the screen",
};

function askedFor(permission: string, details: unknown): string | undefined {
  if (permission !== "media") return ASKED_FOR[permission];
  const types = (details as { mediaTypes?: string[] }).mediaTypes ?? [];
  return types.includes("video") ? types.includes("audio") ? "use the camera and microphone" : "use the camera" : "use the microphone";
}

export interface VisibleBrowser {
  /** A download was refused; `name` is the file. */
  download(guest: WebContents, name: string): void;
  /** A permission was refused; `wanted` finishes "This page asked to …". */
  permission(guest: WebContents, wanted: string): void;
}

/** Preview pages cannot silently request device access or write downloads. A page nobody is looking at is given nothing. */
export function secureBrowserSession(session: Session, visible?: VisibleBrowser): void {
  if (configured.has(session)) return;
  configured.add(session);
  observeRequests(session);
  session.setPermissionRequestHandler((guest, permission, callback, details) => {
    const allowed = Boolean(visible) && VISIBLE_PAGE.has(permission);
    callback(allowed);
    const wanted = allowed ? undefined : askedFor(permission, details);
    if (wanted) visible?.permission(guest, wanted);
  });
  session.setPermissionCheckHandler((_guest, permission) => Boolean(visible) && VISIBLE_PAGE.has(permission));
  session.on("will-download", (event, item, guest) => {
    event.preventDefault();
    visible?.download(guest, item.getFilename().slice(0, 120));
  });
}
