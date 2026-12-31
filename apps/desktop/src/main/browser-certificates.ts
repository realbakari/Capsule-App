import type { Certificate, WebContents } from "electron";

/** Only this computer: anywhere else, a certificate nobody vouches for can mean someone is in between. */
function onThisComputer(host: string): boolean {
  return host === "localhost" || host.endsWith(".localhost") || host === "[::1]" || /^127(?:\.\d{1,3}){3}$/.test(host);
}

/** An address this computer answers itself. */
export function isLocalAddress(address: string): boolean {
  try { return onThisComputer(new URL(address).hostname); } catch { return false; }
}

/** What a dev server's own certificate is refused for. A revoked or malformed one stays refused. */
const MAY_OPEN = /ERR_CERT_(?:AUTHORITY_INVALID|COMMON_NAME_INVALID|DATE_INVALID)$/;

/** The site a certificate speaks for. A page's `wss` connection is the same one as its `https`. */
function siteOf(address: string): { origin: string; host: string } | undefined {
  try {
    const url = new URL(address);
    return url.protocol === "https:" || url.protocol === "wss:" ? { origin: url.host, host: url.hostname } : undefined;
  } catch { return undefined; }
}

/**
 * Certificates a person chose to open anyway in the built-in browser: one site
 * on this computer with one exact certificate, until Capsule quits. A page or
 * an agent cannot choose it.
 */
export class BrowserCertificates {
  private readonly allowed = new Map<string, string>();
  private readonly refused = new WeakMap<WebContents, { origin: string; fingerprint: string }>();

  watch(contents: WebContents): void {
    contents.on("certificate-error", (event, url, error, certificate: Certificate, callback, isMainFrame) => {
      const site = siteOf(url);
      if (site && this.allowed.get(site.origin) === certificate.fingerprint) {
        event.preventDefault();
        callback(true);
        return;
      }
      if (!isMainFrame) return;
      if (site && onThisComputer(site.host) && MAY_OPEN.test(error)) this.refused.set(contents, { origin: site.origin, fingerprint: certificate.fingerprint });
      else this.refused.delete(contents);
    });
    contents.on("did-navigate", () => this.refused.delete(contents));
  }

  /** Opens the page that was just refused, if it is still the one asked about. */
  allow(contents: WebContents, address: string): void {
    const waiting = this.refused.get(contents);
    if (!waiting || siteOf(address)?.origin !== waiting.origin) throw new Error("That page is no longer waiting. Reload it and try again.");
    this.refused.delete(contents);
    this.allowed.set(waiting.origin, waiting.fingerprint);
  }

  clear(): void { this.allowed.clear(); }
}
