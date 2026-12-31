import { useEffect, useRef, useState } from "react";
import { harnessDisplayName, type ProviderSubscriptionUsage, type ProviderUsageSnapshot, type ReportedQuotaWindow } from "@capsule/shared";
import { useWorkspace } from "../../lib/workspace";
import { formatUserError } from "../../lib/errors";
import { AgentGlyph } from "../shell/AgentGlyph";
import { formatFullStamp, formatStamp } from "../../lib/display-prefs";
import { limitTone, pacePercent, resetText } from "./usage-model";

const STALE_AFTER_MS = 5 * 60_000;

export function quotaObservationLabel(report: ProviderSubscriptionUsage, now: number, failed = false): string {
  if (report.observedAtMs - now > STALE_AFTER_MS) return "Reported clock differs from this device";
  if (failed || now - report.observedAtMs > STALE_AFTER_MS) return `Last reported ${formatStamp(new Date(report.observedAtMs).toISOString())}`;
  const minutes = Math.floor(Math.max(0, now - report.observedAtMs) / 60_000);
  return minutes === 0 ? "Reported just now" : `Reported ${minutes} min ago`;
}

const WEEK_MINS = 7 * 24 * 60;
const TONE_NOTE = { ok: "", near: " · near limit", over: " · at limit" } as const;

function QuotaWindow({ label, quota, durationMins, now }: { label: string; quota: ReportedQuotaWindow; durationMins: number; now: number }) {
  const fill = Math.min(100, quota.usedPercent);
  /* Past its reset, the figure describes a window that is over. */
  const expired = quota.resetsAtMs <= now;
  const tone = expired ? "ok" : limitTone(quota.usedPercent);
  const pace = pacePercent(quota.resetsAtMs, durationMins, now);
  const even = pace === undefined ? undefined : `Even use would be ${pace}% by now`;
  return <div className="provider-quota-window" data-tone={tone} title={even && `${even}, where the tick is.`}>
    <div className="provider-quota-window-heading"><span>{label}</span><strong>{quota.usedPercent}% used{expired ? " before the reset" : TONE_NOTE[tone]}</strong></div>
    <div className="provider-quota-track" role="progressbar" aria-label={label}
      aria-valuemin={0} aria-valuemax={100} aria-valuenow={fill} aria-valuetext={`${quota.usedPercent}% used${even ? `. ${even}` : ""}`}>
      <span style={{ width: `${fill}%` }} />
      {pace !== undefined && <i className="provider-quota-pace" style={{ left: `${pace}%` }} aria-hidden />}
    </div>
    <p>{resetText(quota.resetsAtMs, now)}</p>
  </div>;
}

export function ProviderQuotaCard({ report, now, failed = false }: { report: ProviderSubscriptionUsage; now: number; failed?: boolean }) {
  const observed = new Date(report.observedAtMs);
  const duration = report.window?.windowDurationMins ?? 0;
  const windowLabel = duration >= 2 * 1440 && duration % 1440 === 0 ? `${duration / 1440}-day window` : duration % 60 === 0 ? `${duration / 60}-hour window` : `${duration}-minute window`;
  const agent = harnessDisplayName(report.providerId);
  return <article className="provider-quota-card" aria-label={`${agent} limits`}>
    <header><strong><AgentGlyph id={report.providerId} name={agent} size={16} />{agent}{report.tier && <span>{report.tier}</span>}</strong><time dateTime={observed.toISOString()} title={formatFullStamp(observed.toISOString())}>{quotaObservationLabel(report, now, failed)}</time></header>
    <div className="provider-quota-windows">
      {report.window && <QuotaWindow label={windowLabel} quota={report.window} durationMins={duration} now={now} />}
      {report.weekly && <QuotaWindow label="Weekly window" quota={report.weekly} durationMins={WEEK_MINS} now={now} />}
    </div>
  </article>;
}

/** The agents that can tell Capsule what is left of a plan. */
const REPORTS: readonly string[] = ["claude", "codex", "muse"] satisfies Array<ProviderSubscriptionUsage["providerId"]>;
const inWords = new Intl.ListFormat("en", { type: "conjunction" });

/** One card for each agent, with its newest report. Snapshot reads only. Signals coalesce; no polling of a CLI or provider. */
export function ProviderQuota({ refreshNonce = 0 }: { refreshNonce?: number }) {
  const { api, harnesses = [] } = useWorkspace();
  const [snapshot, setSnapshot] = useState<ProviderUsageSnapshot>();
  const [error, setError] = useState<string>();
  const [loading, setLoading] = useState(false);
  const [now, setNow] = useState(Date.now);
  const requestRefresh = useRef(() => {});

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    setSnapshot(undefined);
    setError(undefined);
    let active = true;
    let reading = false;
    let invalidated = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const refresh = () => {
      if (!active) return;
      if (reading) { invalidated = true; return; }
      if (timer !== undefined) return;
      timer = setTimeout(() => { timer = undefined; void read(); }, 0);
    };
    const read = async () => {
      reading = true;
      setLoading(true);
      try {
        const next = await api.providerUsage();
        // An invalidation during this read can mean that a source closed.
        // Read once more before displaying the potentially obsolete response.
        if (active && !invalidated) { setSnapshot(next); setError(undefined); setNow(Date.now()); }
      } catch (failure) {
        if (active && !invalidated) setError(formatUserError(failure));
      } finally {
        reading = false;
        if (active) {
          setLoading(false);
          if (invalidated) { invalidated = false; refresh(); }
        }
      }
    };
    requestRefresh.current = refresh;
    const stateOff = api.on("state", (payload) => {
      if ((payload as { command?: string })?.command === "provider-usage") refresh();
    });
    const connectionOff = api.on("connection", refresh);
    refresh();
    return () => {
      active = false;
      clearTimeout(timer);
      stateOff(); connectionOff();
      requestRefresh.current = () => {};
    };
  }, [api]);

  useEffect(() => { requestRefresh.current(); }, [refreshNonce]);
  const latest = snapshot?.latest ?? [];
  const names = (of: typeof harnesses) => inWords.format(of.map((harness) => harness.name));
  const ready = harnesses.filter((harness) => harness.readiness === "ready" && !latest.some((report) => report.providerId === harness.id));
  const waiting = ready.filter((harness) => REPORTS.includes(harness.id)), silent = ready.filter((harness) => !REPORTS.includes(harness.id));

  return <section className="card provider-quotas" aria-label="Limits" aria-busy={loading}>
    <h3>Limits</h3>
    {loading && !snapshot ? <p role="status" className="muted">Reading reported limits…</p>
      : !latest.length && !error ? <p className="muted">No limits reported yet. {inWords.format(REPORTS.map((id) => harnessDisplayName(id)))} report their plan’s limits when a conversation runs on this computer.</p> : null}
    {error && <p role="alert" className="settings-keybind-error">Could not read limit reports: {error} Use Refresh to retry. Previous values may be out of date.</p>}
    {latest.map((report) => <ProviderQuotaCard key={report.providerId} report={report} now={now} failed={Boolean(error)} />)}
    {snapshot && latest.length > 0 && waiting.length > 0 && <p className="provider-quota-others">{names(waiting)}: shown after the next turn, if the account has a plan.</p>}
    {snapshot && silent.length > 0 && <p className="provider-quota-others">{names(silent)}: {silent.length > 1 ? "these agents don’t" : "this agent doesn’t"} tell other apps about limits. If a turn stops on one, the conversation says when it resets.</p>}
  </section>;
}
