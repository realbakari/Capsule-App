import { useEffect, useState } from "react";
import type { CapsuleSettings } from "@capsule/shared";
import { useWorkspace } from "../../lib/workspace";
import { AdvancedRows, SettingRow, Switch } from "./controls";

export function AnalyticsSettings({ settings, patch }: {
  settings: CapsuleSettings; patch: (input: Partial<CapsuleSettings>) => Promise<void>;
}) {
  const { api } = useWorkspace();
  const [status, setStatus] = useState<Awaited<ReturnType<typeof api.analyticsStatus>>>();
  const [saveError, setSaveError] = useState<string>();
  const [readFailed, setReadFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!api.isDesktop) return;
    let alive = true;
    let loading = false;
    const load = async () => {
      if (loading) return;
      loading = true;
      try {
        const next = await api.analyticsStatus();
        if (alive) { setStatus(next); setReadFailed(false); }
      } catch {
        if (alive) setReadFailed(true);
      } finally {
        loading = false;
      }
    };
    void load();
    const timer = setInterval(() => void load(), 5000);
    return () => { alive = false; clearInterval(timer); };
  }, [api, settings.analyticsEnabled]);
  const error = saveError ?? (readFailed ? "Could not refresh usage reports. Retrying…" : status?.error);
  return <section className="card">
    <h3>Help improve Capsule</h3>
    <SettingRow label="Share usage reports" setting="analyticsEnabled" hint="Off by default. Helps the maintainers measure reliability and speed. Reports never include prompts, code, file paths, credentials or logs.">
      <Switch label="Share usage reports" checked={settings.analyticsEnabled}
        disabled={!api.isDesktop || busy}
        title={api.isDesktop ? undefined : "Change this choice on the host computer."}
        onChange={(analyticsEnabled) => {
          setBusy(true); setSaveError(undefined);
          void patch({ analyticsEnabled })
            .catch(() => setSaveError("Could not save your choice. Please try again."))
            .finally(() => setBusy(false));
        }} />
    </SettingRow>
    <AdvancedRows label="What a report contains">
      <p className="settings-advanced-note">A random installation identifier, the app version, operating system, agent, how the turn ran, its outcome and duration, and Capsule's CPU and memory use. Reports go to a US analytics service, which sees your network address. There is no session recording or click tracking.</p>
      <p className="settings-advanced-note">Turning reports off discards unsent ones and removes the local identifier. Reports already delivered are not erased.</p>
    </AdvancedRows>
    {!api.isDesktop ? <p className="faint">Change this choice on the host computer.</p> : <>
      {status && <p className="usage-report-status" role="status">
        {status.enabled ? status.lastSentAt
          ? <>Last delivery <time dateTime={status.lastSentAt}>{new Date(status.lastSentAt).toLocaleString()}</time></>
          : !error && "Enabled · waiting for the first delivery"
          : "Collection is off"}
        {status.enabled && status.pending > 0 && <span>{status.pending} queued</span>}
      </p>}
      {error && <p role="alert" className="usage-report-error">{error}</p>}
    </>}
  </section>;
}
