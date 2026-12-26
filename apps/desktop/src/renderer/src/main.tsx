import React from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { ViewErrorBoundary } from "./features/shell/ErrorBoundary";
import { applyStoredTheme } from "./lib/appearance";
import { createDemoBridge } from "./features/landing/demoBridge";
import { createRemoteBridge, PairingUnreachableError, readShareToken, resolveRemoteToken, retryPairing } from "./lib/remote-bridge";
import { WebRoot } from "./features/landing/WebRoot";
import { HostedApp, HostedInFrame } from "./features/hosted/HostedApp";
import { isHostedPage, isPublicSite, takeHostedLink } from "./features/hosted/hosted-link";
import { PolicyPage, policyForPath } from "./features/landing/PolicyPage";
import "@xterm/xterm/css/xterm.css";
import "./styles.css";

/*
 * The web app at cpcl.dev/app. Its link leaves the address before anything
 * else happens. It is the only page of the website that reads one: the home
 * page, the policies and the sample workspace never do.
 */
const hosted = !window.capsule && isHostedPage();
const hostedLink = hosted ? takeHostedLink() : undefined;

/*
 * Before anything renders. The stylesheet is dark by default, so a light Mac
 * painted a dark window and swapped to light once settings came back over
 * IPC — the "pop" on every start.
 *
 * The public pages are dark only, and so is the isolated sample workspace
 * they embed. The web app follows the reader until a computer says otherwise.
 */
applyStoredTheme(window.capsule || hosted ? undefined : "dark");
// Windows uses a native caption above the renderer, not inset traffic lights,
// and a paired browser has no window controls at all.
document.documentElement.dataset.platform = !/Electron/u.test(navigator.userAgent) ? "browser" : /Windows/u.test(navigator.userAgent) ? "windows" : "other";

const root = document.getElementById("root");
if (!root) throw new Error("Missing #root");

window.addEventListener("error", (event) => {
  console.error("Renderer error", event.error ?? event.message);
});
window.addEventListener("unhandledrejection", (event) => {
  console.error("Renderer rejection", event.reason);
});

/*
 * On the web URL there is no preload bridge. Rather than showing an error or a
 * brochure, install a read-only demo bridge and render the real application
 * over it, with the landing card on top.
 */
/*
 * Four ways in. The desktop window has a preload bridge; a browser on the
 * computer's own page gets one over a socket once paired; so does the web app,
 * after the person presses Connect; the public web URL gets the read-only
 * demo. The app itself cannot tell the difference.
 */
const isDesktop = Boolean(window.capsule);
if (isDesktop) document.title = "Capsule";
let pairingError: string | undefined;
let unspentPairing: string | undefined;
const ownPage = !isDesktop && !hosted && !isPublicSite();
const shareToken = ownPage ? readShareToken(window.location.hash) : undefined;
const remoteToken = !ownPage || shareToken ? undefined : await resolveRemoteToken().catch((error: unknown) => {
  if (error instanceof PairingUnreachableError) unspentPairing = error.token;
  pairingError = error instanceof Error ? error.message : String(error);
  return undefined;
});
const isShowcase = !isDesktop && !hosted && !remoteToken && !shareToken && new URLSearchParams(window.location.search).get("showcase") === "1";
// The website is dark, like the app it shows: its ground, overscroll and first paint included.
if (!isDesktop && !hosted && !remoteToken && !shareToken && !isShowcase && !pairingError) applyStoredTheme("dark");
if (!isDesktop && !hosted) {
  window.capsule = shareToken ? createRemoteBridge(shareToken, { share: true })
    : remoteToken ? createRemoteBridge(remoteToken) : createDemoBridge();
}
// A paired browser is the app, so it takes the host's theme and backdrop rather than the website's locked dark.
if (remoteToken) applyStoredTheme();

/*
 * The public pages are reachable by their own URL — /privacy, /security,
 * /terms — because a policy nobody can link to is not published. They render
 * before the app does: they need no bridge, no data and no demo.
 */
const policy = isDesktop ? undefined : policyForPath(window.location.pathname);

createRoot(root).render(
  <React.StrictMode>
    {hosted && window.top !== window.self ? <HostedInFrame />
      : hosted ? <HostedApp link={hostedLink?.link} unreadable={hostedLink?.found && !hostedLink.link}
        workspace={<ViewErrorBoundary label="Workspace"><App /></ViewErrorBoundary>} />
      : policy ? <PolicyPage slug={policy.slug} />
      : pairingError ? <main className="workspace-startup"><section className="workspace-startup-card">
        <h1>Could not pair this browser</h1><p role="alert">{pairingError}</p>
        <p className="muted">Your workspace is still on the host computer. No settings were changed.</p>
        {unspentPairing ? <button className="chip" type="button" onClick={() => { if (unspentPairing) retryPairing(unspentPairing); }}>Try again</button> : null}
      </section></main>
      : isShowcase ? <div className="showcase-preview" inert><App /></div>
        : isDesktop || remoteToken || shareToken ? <ViewErrorBoundary label="Workspace"><App /></ViewErrorBoundary> : <WebRoot />}
  </React.StrictMode>,
);

/*
 * The main process keeps the window hidden until the app says it is ready,
 * which App does once the first load has landed. On the web there is no
 * window to reveal.
 */
if (!isDesktop) {
  // Nothing to signal: the browser is already showing the page.
}
