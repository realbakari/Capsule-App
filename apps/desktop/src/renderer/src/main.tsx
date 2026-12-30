import React from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { ViewErrorBoundary } from "./features/shell/ErrorBoundary";
import { applyStoredTheme } from "./lib/appearance";
import { ignoreHeldKeys } from "./lib/held-keys";
import { createRemoteBridge, PairingUnreachableError, readShareToken, resolveRemoteToken, retryPairing } from "./lib/remote-bridge";
import { HostedApp, HostedInFrame } from "./features/hosted/HostedApp";
import { isHostedPage, isPublicSite, takeHostedLink } from "./features/hosted/hosted-link";
import "@xterm/xterm/css/xterm.css";
import "./styles.css";

/*
 * The web app at cpcl.dev/app. Its link leaves the address before anything
 * else happens. It is the only page of the website this program runs on; the
 * others are built apart from it.
 */
const hosted = !window.capsule && isHostedPage();
const hostedLink = hosted ? takeHostedLink() : undefined;

/*
 * Before anything renders. The stylesheet is dark by default, so a light Mac
 * painted a dark window and swapped to light once settings came back over
 * IPC — the "pop" on every start.
 */
applyStoredTheme();
// Windows uses a native caption above the renderer, not inset traffic lights,
// and a paired browser has no window controls at all.
document.documentElement.dataset.platform = !/Electron/u.test(navigator.userAgent) ? "browser" : /Windows/u.test(navigator.userAgent) ? "windows" : "other";

const root = document.getElementById("root");
if (!root) throw new Error("Missing #root");

/* Ahead of every listener the app adds, so none of them sees a repeat meant for something already gone. */
ignoreHeldKeys(window);

window.addEventListener("error", (event) => {
  console.error("Renderer error", event.error ?? event.message);
});
window.addEventListener("unhandledrejection", (event) => {
  console.error("Renderer rejection", event.reason);
});

/*
 * Three ways in. The desktop window has a preload bridge; a browser on the
 * computer's own page gets one over a socket once paired; so does the web app,
 * after the person presses Connect. The app itself cannot tell the difference.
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
if (shareToken) window.capsule = createRemoteBridge(shareToken, { share: true });
else if (remoteToken) window.capsule = createRemoteBridge(remoteToken);

createRoot(root).render(
  <React.StrictMode>
    {hosted && window.top !== window.self ? <HostedInFrame />
      : hosted ? <HostedApp link={hostedLink?.link} unreadable={hostedLink?.found && !hostedLink.link}
        workspace={<ViewErrorBoundary label="Workspace"><App /></ViewErrorBoundary>} />
      : pairingError ? <main className="workspace-startup"><section className="workspace-startup-card">
        <h1>Could not pair this browser</h1><p role="alert">{pairingError}</p>
        <p className="muted">Your workspace is still on the host computer. No settings were changed.</p>
        {unspentPairing ? <button className="chip" type="button" onClick={() => { if (unspentPairing) retryPairing(unspentPairing); }}>Try again</button> : null}
      </section></main>
      : window.capsule ? <ViewErrorBoundary label="Workspace"><App /></ViewErrorBoundary>
      : <main className="workspace-startup"><section className="workspace-startup-card">
        <i className="empty-thread-mark" /><h1>Pair this browser</h1>
        <p>On the computer running Capsule, open <b>Settings → Devices &amp; access</b>, create a link and open it here.</p>
      </section></main>}
  </React.StrictMode>,
);
