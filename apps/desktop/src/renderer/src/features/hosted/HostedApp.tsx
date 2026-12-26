import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { applyStoredTheme } from "../../lib/appearance";
import { createRemoteBridge, exchangePairing, PairingRefusedError, PairingUnreachableError } from "../../lib/remote-bridge";
import {
  forgetHostedSession, HOSTED_PROTOCOL, networkDenied, onThisComputer, ownPage, reachable, readHostedSession, readPastedLink, refusesThisComputer, saveHostedSession,
  type HostedLink, type HostedSession,
} from "./hosted-link";
import "./hosted.css";

/*
 * https://www.cpcl.dev/app. The site serves this page; everything after that
 * is between the browser and the person's own computer. A link names a
 * computer, so the page shows which one and waits for Connect.
 */

const GUIDE = "/docs/reading-from-another-device";
/** A browser may stop to ask about local network access, and the person has to read it. */
const PAIR_MS = 60_000;

type Phase =
  | { at: "start"; problem?: string }
  | { at: "review"; link: HostedLink }
  | { at: "connecting"; origin: string; link?: HostedLink }
  | { at: "open" }
  /** `link` is there while it has not been used. */
  | { at: "failed"; why: "unreachable" | "denied" | "expired" | "revoked" | "protocol" | "unfinished"; origin: string; link?: HostedLink; version?: string };

/** Inside another site's page, that site could place its own words around Connect. The host's headers refuse a frame too. */
export function HostedInFrame() {
  return (
    <main className="hosted-page">
      <section className="hosted-card" aria-labelledby="hosted-title">
        <Title>Open the web app on its own</Title>
        <p>Another page is showing this one inside it. To keep your computer safe, the web app connects only from its own tab.</p>
        <div className="hosted-actions"><a className="hosted-button primary" href="/app" target="_blank" rel="noopener noreferrer">Open the web app</a></div>
      </section>
    </main>
  );
}

export interface HostedAppProps {
  /** The link that was in the address, already taken out of it. */
  link?: HostedLink;
  /** The address held something meant as a link that could not be read. */
  unreadable?: boolean;
  /** The workspace, mounted once the computer has answered. */
  workspace: ReactNode;
}

export function HostedApp({ link: given, unreadable, workspace }: HostedAppProps) {
  const [saved] = useState(() => given || unreadable ? undefined : readHostedSession());
  const [phase, setPhase] = useState<Phase>(() => given ? { at: "review", link: given }
    : saved ? { at: "connecting", origin: saved.origin }
      : { at: "start", ...(unreadable ? { problem: "That link is not complete. Copy it again from Capsule on your computer." } : {}) });
  const attempt = useRef<AbortController | undefined>(undefined);

  const attach = useCallback((session: HostedSession, controller: AbortController) => {
    const bridge = createRemoteBridge(session.token, { origin: session.origin, protocol: HOSTED_PROTOCOL, signal: controller.signal });
    let opened = false;
    bridge.on("connection", (event) => {
      if (controller.signal.aborted) return;
      if ((event as { state?: string }).state === "connected") {
        if (opened) return;
        opened = true;
        window.capsule = bridge;
        applyStoredTheme();
        document.title = "Capsule";
        setPhase({ at: "open" });
        return;
      }
      // Between connections the workspace says so itself and stays. Only an ending, or never having opened, leaves it.
      if (opened && !bridge.remoteEnding) return;
      const why = bridge.remoteEnding ?? "unreachable";
      const version = bridge.remoteVersion;
      controller.abort();
      if (why === "revoked") forgetHostedSession();
      const failed = (reason: typeof why | "denied") => setPhase({ at: "failed", why: reason, origin: session.origin, ...(version ? { version } : {}) });
      if (why !== "unreachable") return failed(why);
      void networkDenied(session.origin).then((denied) => { if (attempt.current === controller) failed(denied ? "denied" : why); });
    });
  }, []);

  const begin = useCallback((origin: string, link?: HostedLink): AbortController => {
    attempt.current?.abort();
    const controller = attempt.current = new AbortController();
    setPhase({ at: "connecting", origin, ...(link ? { link } : {}) });
    return controller;
  }, []);

  const resume = useCallback((session: HostedSession) => { attach(session, begin(session.origin)); }, [attach, begin]);

  const connect = useCallback(async (link: HostedLink) => {
    const controller = begin(link.origin, link);
    try {
      const token = await exchangePairing(link.token, { origin: link.origin, timeoutMs: PAIR_MS, signal: controller.signal });
      if (controller.signal.aborted) return;
      const session = { token, origin: link.origin };
      saveHostedSession(session);
      attach(session, controller);
    } catch (error) {
      if (controller.signal.aborted) return;
      if (error instanceof PairingUnreachableError) {
        const denied = await networkDenied(link.origin);
        if (!controller.signal.aborted) setPhase({ at: "failed", why: denied ? "denied" : "unreachable", origin: link.origin, link });
      } else setPhase({ at: "failed", why: error instanceof PairingRefusedError ? "expired" : "unfinished", origin: link.origin });
    }
  }, [attach, begin]);

  useEffect(() => {
    if (saved) resume(saved);
    return () => attempt.current?.abort();
  }, [saved, resume]);

  // A link opened in this same tab changes only the fragment. Starting the page again takes it out at once.
  useEffect(() => {
    const opened = () => { if (/[#&]pair=/u.test(window.location.hash)) window.location.reload(); };
    window.addEventListener("hashchange", opened);
    return () => window.removeEventListener("hashchange", opened);
  }, []);

  const startOver = () => { attempt.current?.abort(); attempt.current = undefined; forgetHostedSession(); setPhase({ at: "start" }); };

  if (phase.at === "open") return <>{workspace}</>;
  return (
    <main className="hosted-page">
      <a className="hosted-home" href="/"><span className="hosted-mark" aria-hidden />Capsule</a>
      <section className="hosted-card" aria-labelledby="hosted-title">
        {phase.at === "start" ? <Start problem={phase.problem} review={(link) => setPhase({ at: "review", link })} />
          : phase.at === "review" ? <Review link={phase.link} connect={() => void connect(phase.link)} startOver={startOver} />
            : phase.at === "connecting" ? <>
              <Title>Connecting…</Title>
              <Address origin={phase.origin} />
              <p role="status">Waiting for that computer. If your browser asks whether cpcl.dev may reach devices on your network, allow it.</p>
              <div className="hosted-actions"><button className="hosted-button" type="button" onClick={startOver}>Cancel</button></div>
            </>
              : <Failed phase={phase} startOver={startOver} again={() => {
                const session = readHostedSession();
                if (phase.link) void connect(phase.link);
                else if (session) resume(session);
                else startOver();
              }} />}
      </section>
    </main>
  );
}

/** Each step is a new page to a reader, so its heading takes focus. The first one is left alone. */
let titled = false;
function Title({ children }: { children: ReactNode }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { if (titled) heading.current?.focus(); titled = true; }, []);
  return <h1 id="hosted-title" ref={heading} tabIndex={-1}>{children}</h1>;
}

function Address({ origin }: { origin: string }) {
  return <p className="hosted-address"><span>Computer</span><code>{origin}</code></p>;
}

function Start({ problem: given, review }: { problem?: string; review: (link: HostedLink) => void }) {
  const [text, setText] = useState("");
  const [problem, setProblem] = useState(given);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const link = readPastedLink(text);
    if ("problem" in link) setProblem(link.problem);
    else review(link);
  };
  return <>
    <Title>Connect your computer</Title>
    <p>Work with the Capsule on your own computer from this browser. cpcl.dev serves this page. Your conversations and files go straight between the browser and your computer.</p>
    <form className="hosted-form" onSubmit={submit}>
      <label htmlFor="hosted-link">Pairing link</label>
      <input id="hosted-link" type="text" inputMode="url" autoComplete="off" autoCapitalize="none" spellCheck={false} value={text}
        aria-invalid={problem ? true : undefined} aria-describedby={problem ? "hosted-problem" : undefined}
        onChange={(event) => { setText(event.target.value); setProblem(undefined); }} />
      {problem ? <p className="hosted-problem" id="hosted-problem" role="alert">{problem}</p> : null}
      <button className="hosted-button primary" type="submit" disabled={!text.trim()}>Continue</button>
    </form>
    <h2>Get a link</h2>
    <ol>
      <li>In Capsule on your computer, open <b>Settings → Devices &amp; access</b> and set <b>Who can reach it</b> to <b>This computer</b>.</li>
      <li>Turn on <b>Allow the web app at cpcl.dev</b>. To connect from another device, also set an <b>HTTPS address</b>.</li>
      <li>Choose <b>Create link</b>, then open the web app link or paste it here. It works once, for five minutes.</li>
    </ol>
    <p><a href={GUIDE}>Read the setup guide</a></p>
  </>;
}

function Review({ link, connect, startOver }: { link: HostedLink; connect: () => void; startOver: () => void }) {
  if (!reachable(link.origin)) {
    return <>
      <Title>This page cannot reach that address</Title>
      <Address origin={link.origin} />
      <p>Browsers do not let a secure page connect to a plain HTTP address on a network. That computer serves the same app itself, and your link works there.</p>
      <div className="hosted-actions">
        <a className="hosted-button primary" href={ownPage(link.origin, link.token)} rel="noreferrer">Open that computer’s page</a>
        <button className="hosted-button" type="button" onClick={startOver}>Use another link</button>
      </div>
      <p className="hosted-note">That connection is not encrypted. Use it only on a network you trust.</p>
    </>;
  }
  if (refusesThisComputer(link.origin)) {
    return <>
      <Title>Open Capsule’s own page instead</Title>
      <Address origin={link.origin} />
      <p>This browser does not let a secure page connect to that address. On the computer itself, Capsule’s own page is the same app, and your link works there.</p>
      <p>From another device, set an <b>HTTPS address</b> in Capsule on the computer and create a new link.</p>
      <div className="hosted-actions">
        <a className="hosted-button primary" href={ownPage(link.origin, link.token)} rel="noreferrer">Open that computer’s page</a>
        <button className="hosted-button" type="button" onClick={connect}>Try anyway</button>
        <button className="hosted-button" type="button" onClick={startOver}>Use another link</button>
      </div>
    </>;
  }
  return <>
    <Title>Connect to this computer?</Title>
    <Address origin={link.origin} />
    <p>{onThisComputer(link.origin) ? "This is the computer you are using now. " : ""}Connect only if you made this link yourself. Nothing has been sent yet.</p>
    <div className="hosted-actions">
      <button className="hosted-button primary" type="button" onClick={connect}>Connect</button>
      <button className="hosted-button" type="button" onClick={startOver}>Use another link</button>
    </div>
  </>;
}

const FAILED: Record<Extract<Phase, { at: "failed" }>["why"], string> = {
  unreachable: "Could not reach that computer",
  denied: "Your browser blocked the connection",
  expired: "This link has expired",
  revoked: "This browser is no longer paired",
  protocol: "This page does not match that Capsule",
  unfinished: "That computer did not finish pairing",
};

function Failed({ phase, again, startOver }: { phase: Extract<Phase, { at: "failed" }>; again: () => void; startOver: () => void }) {
  const { why, origin, link, version } = phase;
  const local = onThisComputer(origin);
  const retry = why === "unreachable" || why === "denied" || why === "protocol";
  return <>
    <Title>{FAILED[why]}</Title>
    <Address origin={origin} />
    {why === "unreachable" ? <>
      <p role="alert">Nothing answered at that address. The usual reasons:</p>
      <ul>
        <li>The computer is asleep, or Capsule is not running.</li>
        {local ? <li>You are on another device. This address works only on the computer itself, so set an HTTPS address in its Settings.</li>
          : <li>This device is not on the network or private tunnel that leads to it.</li>}
        <li>Your browser was not allowed to reach your network. Check the permissions for this site.</li>
        {local ? <li>Your browser blocks this kind of address from a secure page. Try another browser, or that computer’s own page.</li> : null}
        <li><b>Allow the web app at cpcl.dev</b> is off in Settings on that computer.</li>
      </ul>
    </> : <p role="alert">{why === "denied" ? "cpcl.dev is not allowed to reach your network, so nothing was sent. Open the site’s settings beside the address, allow access to the local network, then try again."
      : why === "expired" ? "A pairing link works once, for five minutes. Create another on your computer and open it here."
      : why === "revoked" ? "The pairing ran out after twelve hours, was revoked, or the web app was turned off on that computer. Create a new link to connect again."
        : why === "unfinished" ? "It answered, but not with a session. Create another link on your computer."
          : `That computer runs ${version ? `Capsule ${version}` : "another version of Capsule"}, which this page does not understand. Update Capsule there, or use the computer’s own page, which always matches it. That page needs a new pairing link.`}</p>}
    <div className="hosted-actions">
      {retry ? <button className="hosted-button primary" type="button" onClick={again}>Try again</button> : null}
      {why === "protocol" || retry && link ? <a className="hosted-button" href={ownPage(origin, link?.token)} rel="noreferrer">Open that computer’s page</a> : null}
      <button className={`hosted-button${retry ? "" : " primary"}`} type="button" onClick={startOver}>Use another link</button>
    </div>
    <p className="hosted-note"><a href={GUIDE}>Read the setup guide</a></p>
  </>;
}
