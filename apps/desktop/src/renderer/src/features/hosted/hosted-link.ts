import { isWebsiteHost } from "@capsule/shared";

/*
 * What the web app is told by a pairing link, and where it keeps the answer.
 * Nothing here makes a request.
 */

/** The protocol revision this page speaks. The computer names its own when a session opens. */
export const HOSTED_PROTOCOL = 3;

/** The name the paired page already uses, so its Disconnect button ends a hosted session too. */
const SESSION_KEY = "capsule.remote.token";

/** A one-time token, and the computer it was made on. */
export interface HostedLink { token: string; origin: string }
/** A session, tied to the one address it may be sent to. */
export interface HostedSession { token: string; origin: string }

/** Whether this document is the built /app page. Only that page is marked; a computer serves its own at the same paths. */
export function isHostedPage(page: Pick<Document, "querySelector"> = document, pathname = window.location.pathname): boolean {
  return /^\/app\/?$/u.test(pathname) && page.querySelector('meta[name="capsule-page"][content="hosted"]') !== null;
}

/** The website and its previews: pages that show the product and never a paired workspace. */
export function isPublicSite(hostname = window.location.hostname): boolean {
  return isWebsiteHost(hostname) || hostname.endsWith(".vercel.app");
}

/** A computer's address as an origin, or nothing. */
function computerOrigin(value: string | null): string | undefined {
  if (!value || value.length > 300) return undefined;
  let url: URL;
  try { url = new URL(value); } catch { return undefined; }
  if (url.protocol !== "https:" && url.protocol !== "http:" || url.username || url.password || url.pathname !== "/" || url.search || url.hash) return undefined;
  return isWebsiteHost(url.hostname) ? undefined : url.origin;
}

const TOKEN = /^[\w-]{8,200}$/u;

/** The link in `#pair=<token>&host=<origin>`. */
export function readHostedFragment(hash: string): HostedLink | undefined {
  const fields = new URLSearchParams(hash.replace(/^#/u, ""));
  const token = fields.get("pair") ?? "";
  const origin = computerOrigin(fields.get("host"));
  return TOKEN.test(token) && origin ? { token, origin } : undefined;
}

/** A pasted link: the one for this page, or the computer's own, which names the computer by its address. */
export function readPastedLink(text: string): HostedLink | { problem: string } {
  const value = text.trim();
  if (value.startsWith("capsule://")) return { problem: "That is a code for the mobile app. On your computer, choose Create link instead." };
  let url: URL;
  try { url = new URL(value); } catch { return { problem: "That is not a pairing link. Copy the whole link from Capsule on your computer." }; }
  if (url.hash.startsWith("#share=")) return { problem: "That link shares one conversation. Open it in the address bar instead." };
  const link = readHostedFragment(url.hash);
  if (link) return link;
  const own = readHostedFragment(`${url.hash}&host=${encodeURIComponent(url.origin)}`);
  return own ?? { problem: "That is not a pairing link. Copy the whole link from Capsule on your computer." };
}

/**
 * Takes the link out of the address, and out of this history entry, before
 * anything else runs. `found` tells a broken link from no link.
 */
export function takeHostedLink(): { link?: HostedLink; found: boolean } {
  const { hash, pathname } = window.location;
  if (!hash) return { found: false };
  history.replaceState(null, "", pathname);
  const link = readHostedFragment(hash);
  return { ...(link ? { link } : {}), found: /[#&]pair=/u.test(hash) };
}

function isLoopback(origin: string): boolean {
  return ["127.0.0.1", "localhost"].includes(new URL(origin).hostname);
}

/** Whether a browser lets an https page connect there: anything over TLS, or this same computer. */
export function reachable(origin: string): boolean {
  return origin.startsWith("https:") || isLoopback(origin);
}

/** On the same computer, or somewhere else. The likely reasons for silence differ. */
export function onThisComputer(origin: string): boolean {
  return origin.startsWith("http:") && isLoopback(origin);
}

/**
 * Safari, and every browser on an iPhone or iPad, refuses http://127.0.0.1 from
 * a secure page and gives no reason. Knowing it first saves a failed attempt.
 */
export function refusesThisComputer(origin: string, userAgent = navigator.userAgent): boolean {
  return onThisComputer(origin) && /AppleWebKit\//u.test(userAgent) && !/Chrome\//u.test(userAgent);
}

/** Whether the person, or a policy, told this browser not to let the page reach their network. A browser without that setting says no. */
export async function networkDenied(origin: string): Promise<boolean> {
  const names = [onThisComputer(origin) ? "loopback-network" : "local-network", "local-network-access"];
  const states = await Promise.all(names.map(async (name) => {
    try { return (await navigator.permissions.query({ name: name as PermissionName })).state; } catch { return undefined; }
  }));
  return states.includes("denied");
}

/** The computer's own page, with the link when it has not been used. */
export function ownPage(origin: string, token?: string): string {
  return `${origin}/${token ? `#pair=${token}` : ""}`;
}

export function readHostedSession(): HostedSession | undefined {
  try {
    const saved: unknown = JSON.parse(sessionStorage.getItem(SESSION_KEY) ?? "null");
    if (!saved || typeof saved !== "object") return undefined;
    const { token, origin } = saved as Record<string, unknown>;
    const address = typeof origin === "string" ? computerOrigin(origin) : undefined;
    return typeof token === "string" && token && address && reachable(address) ? { token, origin: address } : undefined;
  } catch { return undefined; }
}

export function saveHostedSession(session: HostedSession): void {
  try { sessionStorage.setItem(SESSION_KEY, JSON.stringify(session)); } catch { /* The connection still works until the tab reloads. */ }
}

export function forgetHostedSession(): void {
  try { sessionStorage.removeItem(SESSION_KEY); } catch { /* No storage, nothing kept. */ }
}
