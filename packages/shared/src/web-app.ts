/*
 * The web app at cpcl.dev: a page that talks straight to the Capsule on
 * someone's own computer. The site serves the page and is never in the path.
 */

/** The one origin that page is served from. cpcl.dev redirects here, and previews have other names. */
export const HOSTED_APP_ORIGIN = "https://www.cpcl.dev";
export const HOSTED_APP_URL = `${HOSTED_APP_ORIGIN}/app`;

/** The relay Capsule offers, for a phone on another network. It passes sealed bytes on and can read none of them. */
export const RELAY_URL = "https://relay.cpcl.dev";

/** The website's own names. None of them is somebody's computer. */
export function isWebsiteHost(hostname: string): boolean {
  return hostname === "cpcl.dev" || hostname.endsWith(".cpcl.dev");
}

/**
 * The HTTPS address a proxy on this computer answers at, as an origin, or
 * nothing when it is anything else: another scheme, a path, a sign-in, or the
 * website itself, whose pages would then pass for this computer's own.
 */
export function httpsAddress(value: unknown): string | undefined {
  if (typeof value !== "string" || value.length > 300) return undefined;
  let url: URL;
  try { url = new URL(value.trim()); } catch { return undefined; }
  if (url.protocol !== "https:" || url.username || url.password || url.pathname !== "/" || url.search || url.hash) return undefined;
  return isWebsiteHost(url.hostname) ? undefined : url.origin;
}
