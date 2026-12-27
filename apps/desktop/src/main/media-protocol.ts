import { randomUUID } from "node:crypto";
import { protocol, session, type Session, type WebContents } from "electron";
import { serveMediaFile } from "@capsule/filesystem";
import { MEDIA_PARTITION, MEDIA_SCHEME, mediaMimeFromFilename } from "@capsule/shared";

/** For registerSchemesAsPrivileged. Streaming is what lets a player seek. */
export const mediaScheme: Electron.CustomScheme = { scheme: MEDIA_SCHEME, privileges: { standard: true, secure: true, stream: true, supportFetchAPI: true } };

interface Shown { root: string; relative: string }

/** More than anyone has open at once. The oldest address stops working first. */
const KEPT = 200;

/**
 * Addresses for the project files the window may show itself. Each is a random
 * name for one file, handed out when the file is opened, so a page cannot ask
 * for a path.
 */
export class MediaFiles {
  private readonly shown = new Map<string, Shown>();

  addressFor(root: string, relative: string): string {
    if (!mediaMimeFromFilename(relative)) throw new Error("This kind of file can’t be shown here.");
    const token = [...this.shown].find(([, file]) => file.root === root && file.relative === relative)?.[0] ?? randomUUID();
    this.shown.delete(token);
    this.shown.set(token, { root, relative });
    if (this.shown.size > KEPT) this.shown.delete(this.shown.keys().next().value!);
    return `${MEDIA_SCHEME}://file/${token}/${encodeURIComponent(relative.split(/[\\/]/).pop()!)}`;
  }

  async respond(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const file = url.host === "file" ? this.shown.get(url.pathname.split("/")[1] ?? "") : undefined;
    try { return file ? await serveMediaFile(file.root, file.relative, request) : new Response(null, { status: 404 }); }
    catch { return new Response(null, { status: 404 }); }
  }

  serve(): void {
    const respond = (request: Request) => this.respond(request);
    protocol.handle(MEDIA_SCHEME, respond);
    session.fromPartition(MEDIA_PARTITION).protocol.handle(MEDIA_SCHEME, respond);
  }
}

export const isMediaAddress = (url: string): boolean => url.startsWith(`${MEDIA_SCHEME}://file/`);

export const isMediaSession = (candidate: Session): boolean => candidate === session.fromPartition(MEDIA_PARTITION);

/** The PDF view is a page of its own that goes nowhere: a link in it opens in the browser, and it is granted nothing. */
export function confineMediaView(contents: WebContents, openLink: (url: string) => void): void {
  contents.session.setPermissionRequestHandler((_guest, _permission, allow) => allow(false));
  contents.session.setPermissionCheckHandler(() => false);
  contents.on("will-navigate", (event, url) => { event.preventDefault(); openLink(url); });
  contents.on("will-redirect", (event) => event.preventDefault());
  contents.setWindowOpenHandler(({ url }) => { openLink(url); return { action: "deny" }; });
}
