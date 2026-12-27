import { useCallback, useEffect, useState } from "react";
import { CLEAR_OUTPUT_AFTER_DAYS, localTimings, type DiagnosticsSnapshot, type StorageUse } from "@capsule/shared";
import { formatUserError } from "../../lib/errors";
import { formatBytes } from "../../lib/process-metrics";
import { useWorkspace } from "../../lib/workspace";
import { copyText } from "../share/copy-text";
import { SettingRow } from "./controls";

/*
 * What someone needs when something breaks: which build this is, whether the
 * optional Gateway is reachable, and Capsule's own recent log, in a form that
 * pastes into a bug report.
 */
export function Troubleshooting() {
  const { api } = useWorkspace();
  const [snapshot, setSnapshot] = useState<DiagnosticsSnapshot>();
  const [error, setError] = useState<string>();
  const [copied, setCopied] = useState(false);

  const read = useCallback(async () => {
    setError(undefined);
    try {
      const next = await api.getDiagnostics();
      setSnapshot(next);
      return next;
    } catch (caught) {
      setError(`Could not read diagnostics: ${formatUserError(caught)}`);
      return undefined;
    }
  }, [api]);
  useEffect(() => { void read(); }, [read]);

  async function copy() {
    setCopied(false);
    const next = await read();
    if (!next) return;
    try {
      await copyText(JSON.stringify({ ...next, rendererPerformance: localTimings.snapshot() }, null, 2));
      setCopied(true);
    } catch {
      setError("Could not copy to the clipboard. Open Recent log below and copy it by hand.");
    }
  }

  const versions = snapshot && [`Capsule ${snapshot.capsuleVersion}`, snapshot.electronVersion && `Electron ${snapshot.electronVersion}`, snapshot.macosVersion && `macOS ${snapshot.macosVersion}`]
    .filter(Boolean).join(" · ");
  const log = snapshot?.connectionLogs ?? [];

  return (
    <div className="card troubleshooting">
      <h3>Troubleshooting</h3>
      {error && <p role="alert" className="settings-keybind-error">{error}</p>}
      {!snapshot && !error && <p role="status" className="muted">Reading diagnostics…</p>}
      {snapshot && <>
        <p className="muted">{versions}<br />Gateway: {snapshot.gatewayStatus === "connected" ? "Connected." : "Not connected. It is optional: agents on this computer run without it."}</p>
        <SettingRow
          label="Diagnostics"
          hint="These, timings and the last 200 log lines, for a bug report. The log can name your folders, so read it before you share it."
        >
          <div className="setting-inline settings-inline-tight">
            <button className="chip" type="button" onClick={() => void copy()}>Copy diagnostics</button>
            {copied && <span role="status" className="faint">Copied</span>}
          </div>
        </SettingRow>
        <StorageRow />
        <details className="advanced troubleshooting-log">
          <summary>Recent log{log.length ? ` · ${log.length} ${log.length === 1 ? "line" : "lines"}` : ""}</summary>
          {log.length
            ? <pre className="mono">{log.join("\n")}</pre>
            : <p className="faint">Nothing logged since Capsule started.</p>}
        </details>
      </>}
    </div>
  );
}

/** Below this, rewriting the file would not be worth the pause. */
const WORTH_FREEING = 10 * 1024 * 1024;

const AGES: Record<(typeof CLEAR_OUTPUT_AFTER_DAYS)[number], string> = { 30: "a month", 90: "3 months", 365: "a year" };

/** Tool output is most of what a conversation takes, and is seldom read again. Nothing removes it but this. */
function ToolOutputRow({ cleared }: { cleared: () => Promise<unknown> }) {
  const { api, setConfirm } = useWorkspace();
  const [days, setDays] = useState<(typeof CLEAR_OUTPUT_AFTER_DAYS)[number]>(90);
  const [working, setWorking] = useState(false);
  const [said, setSaid] = useState<{ text: string; failed?: boolean }>();
  async function clear() {
    setConfirm(undefined);
    setWorking(true); setSaid(undefined);
    try {
      const { steps } = await api.clearToolOutput(days);
      setSaid({ text: steps ? `Cleared ${steps} ${steps === 1 ? "step" : "steps"}.` : "Nothing to clear." });
      await cleared();
    } catch (caught) { setSaid({ text: formatUserError(caught), failed: true }); }
    finally { setWorking(false); }
  }
  return (
    <SettingRow label="Old tool output" hint="Remove what commands and tools printed in conversations you have not used for a while. Messages, steps, failures and changed files stay.">
      <div className="setting-inline settings-inline-tight">
        {said && <span role={said.failed ? "alert" : "status"} className="faint">{said.text}</span>}
        <select className="field-select" aria-label="Conversations not used for" value={days} disabled={working} onChange={(event) => setDays(Number(event.target.value) as typeof days)}>
          {CLEAR_OUTPUT_AFTER_DAYS.map((item) => <option key={item} value={item}>Unused for {AGES[item]}</option>)}
        </select>
        <button className="chip" type="button" disabled={working} onClick={() => setConfirm({
          title: "Clear old tool output?",
          detail: `What commands and tools printed is removed from every conversation not used for ${AGES[days]}. Messages, steps, failures and changed files stay. This cannot be undone.`,
          confirmLabel: "Clear output",
          danger: true,
          onConfirm: () => void clear(),
        })}>{working ? "Clearing…" : "Clear…"}</button>
      </div>
    </SettingRow>
  );
}

function StorageRow() {
  const { api } = useWorkspace();
  const [use, setUse] = useState<StorageUse>();
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string>();
  const read = useCallback(() => api.storageUse().then(setUse, () => setUse(undefined)), [api]);
  useEffect(() => { if (api.isDesktop) void read(); }, [api, read]);
  if (!use) return null;
  async function free() {
    setWorking(true); setError(undefined);
    try { await api.compactStorage(); await read(); }
    catch (caught) { setError(formatUserError(caught)); }
    finally { setWorking(false); }
  }
  return (
    <>
    <SettingRow label="Storage" hint={`Conversations take ${formatBytes(use.database)} ${use.attachments ? `and files and pictures ${formatBytes(use.attachments)} ` : ""}on this computer.${use.reclaimable >= WORTH_FREEING ? " Deleted conversations left space that can be given back." : ""}`}>
      <div className="setting-inline settings-inline-tight">
        {error && <span role="alert" className="faint">{error}</span>}
        {use.reclaimable >= WORTH_FREEING && <button className="chip" type="button" disabled={working} onClick={() => void free()}>{working ? "Freeing up…" : `Free up ${formatBytes(use.reclaimable)}`}</button>}
      </div>
    </SettingRow>
    <ToolOutputRow cleared={read} />
    </>
  );
}
