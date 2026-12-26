import { useEffect, useState } from "react";
import type { UpdateCheck } from "@capsule/shared";
import { formatUserError } from "../../lib/errors";
import { updateActionLabel } from "../../lib/updates";

export function useAppClosing(startupError?: string): boolean {
  const [closing, setClosing] = useState(false);
  useEffect(() => {
    const dispose = window.capsule.on("state", (payload) => {
      if ((payload as { command?: string } | undefined)?.command === "app-shutting-down") setClosing(true);
    });
    return () => { dispose(); };
  }, []);
  // A renderer loading just as Quit begins may miss the event but receive the
  // rejection from its first workspace read. Neither case is retryable.
  return closing || (startupError !== undefined && formatUserError(startupError) === "Capsule is shutting down.");
}

/** Opens the workspace again on this computer before it is read again. */
export async function reopenWorkspace(): Promise<void> {
  // A failure comes back from the read that follows, with the same words.
  if (window.capsule.remoteMode === "desktop") await window.capsule.retryStartup?.().catch(() => undefined);
}

/** A newer version may be what opens this workspace, so it is offered here too. Nothing is running that a restart could interrupt. */
function StartupUpdate() {
  const [status, setStatus] = useState<UpdateCheck>();
  const [failure, setFailure] = useState<string>();
  const [working, setWorking] = useState(false);
  useEffect(() => {
    const read = () => { void window.capsule.updateStatus().then((next) => setStatus(next as UpdateCheck), () => undefined); };
    const dispose = window.capsule.on("state", (payload) => {
      if ((payload as { command?: string } | undefined)?.command === "update-status") read();
    });
    read();
    return () => { dispose(); };
  }, []);
  if (!status || status.development) return null;
  async function run() {
    setWorking(true); setFailure(undefined);
    try {
      if (status?.state === "ready-to-install") await window.capsule.installUpdate();
      else if (status?.state === "update-available" && status.canInstall) await window.capsule.downloadUpdate();
      else await window.capsule.checkForUpdates();
      setStatus(await window.capsule.updateStatus() as UpdateCheck);
    } catch (caught) { setFailure(formatUserError(caught)); }
    finally { setWorking(false); }
  }
  const busy = working || ["checking", "downloading", "installing"].includes(status.state);
  const note = failure ?? status.detail ?? (status.state === "up-to-date" ? "This is the newest version of Capsule." : undefined);
  return <>
    <button className="chip" type="button" disabled={busy} onClick={() => void run()}>{updateActionLabel(status)}</button>
    {note ? <p className="muted workspace-startup-note" role="status">{note}</p> : null}
  </>;
}

function CopyDetails({ error }: { error: string }) {
  const [result, setResult] = useState<string>();
  async function copy() {
    const details = await window.capsule.getDiagnostics().catch(() => undefined);
    try {
      await navigator.clipboard.writeText(JSON.stringify({ error, ...details }, null, 2));
      setResult("Copied");
    } catch { setResult("Could not copy"); }
  }
  return <button className="chip" type="button" onClick={() => void copy()}><span role="status">{result ?? "Copy details"}</span></button>;
}

export function StartupScreen({ error: given, closing, retry }: { error?: string; closing: boolean; retry: () => void | Promise<void> }) {
  const [retrying, setRetrying] = useState(false);
  const error = retrying ? undefined : given;
  const desktop = window.capsule.remoteMode === "desktop";
  async function again() {
    setRetrying(true);
    try { await retry(); } finally { setRetrying(false); }
  }
  return <main className="workspace-startup">
    <section className="workspace-startup-card" aria-labelledby="workspace-startup-title">
      <span className="empty-thread-mark" aria-hidden />
      <h1 id="workspace-startup-title">{closing ? "Closing Capsule…" : error ? "Could not open your workspace" : "Opening your workspace…"}</h1>
      {closing ? <p role="status">Stopping owned agents and closing your workspace. Saved projects and conversations will be available when you reopen Capsule.</p>
        : error ? <>
          <p role="alert">{error}</p>
          <p className="muted">Your saved projects and conversations have not been reset.</p>
          <div className="workspace-startup-actions">
            <button className="chip" type="button" onClick={() => void again()}>Retry</button>
            {desktop ? <button className="chip" type="button" onClick={() => { void window.capsule.revealDatabase?.().catch(() => undefined); }}>Show file</button> : null}
            {desktop ? <CopyDetails error={error} /> : null}
            {desktop ? <StartupUpdate /> : null}
          </div>
        </> : <p role="status">Loading saved projects and conversations.</p>}
    </section>
  </main>;
}
