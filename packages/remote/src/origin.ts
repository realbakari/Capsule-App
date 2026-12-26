import { HOSTED_APP_ORIGIN, isWebsiteHost } from "@capsule/shared";

/** A reverse proxy may terminate TLS, but only an explicit origin is trusted. */
export function publicOrigin(value?: string): string | undefined {
  if (!value) return undefined;
  const url = new URL(value);
  if (url.protocol !== "https:" || url.username || url.password || url.pathname !== "/" || url.search || url.hash) {
    throw new Error("The remote public URL must be an HTTPS origin without a path or credentials.");
  }
  // The website’s pages would then pass for this computer’s own, whatever the setting says.
  if (isWebsiteHost(url.hostname)) throw new Error("The remote public URL must be this computer’s own address, not cpcl.dev.");
  return url.origin;
}

export function loopback(address?: string): boolean {
  return address === "127.0.0.1" || address === "::1" || address === "::ffff:127.0.0.1";
}

export function trustedOrigin(origin: string | undefined, local: string, external?: string): boolean {
  // Native clients have no Origin. Browser clients must match exactly.
  return !origin || origin === local || origin === external;
}

export function secureControl(origin: string | undefined, local: string, external: string | undefined, address?: string): boolean {
  // Remote control crosses plaintext only inside the host, behind its TLS proxy.
  return loopback(address) && (origin === external && external !== undefined || origin === local);
}

/** Whether a request comes from the web app at cpcl.dev: exactly that origin, with no variant of it. */
export function hostedOrigin(origin: string | undefined): boolean {
  return origin === HOSTED_APP_ORIGIN;
}

/**
 * Control from the web app: the request must have been sent to loopback or to
 * the HTTPS address, and reach this listener from this computer. An address on
 * the network is plain HTTP, which anyone there can read.
 */
export function hostedControl(host: string | undefined, external: string | undefined, address?: string): boolean {
  if (!loopback(address) || !host) return false;
  return /^127\.0\.0\.1:\d+$/u.test(host) || external !== undefined && host === new URL(external).host;
}
