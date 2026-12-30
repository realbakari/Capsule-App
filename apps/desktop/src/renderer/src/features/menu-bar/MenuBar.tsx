import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { harnessDisplayName, type MenuBarAction, type MenuBarApi, type MenuBarModel, type MenuBarThread, type ProviderSubscriptionUsage, type ReportedQuotaWindow, type TimeFormat } from "@capsule/shared";
import { latestStep } from "../../lib/board";
import { formatStamp } from "../../lib/display-prefs";
import { countdown, limitTone, pacePercent } from "../library/usage-model";
import { AgentGlyph } from "../shell/AgentGlyph";
import { ArrowRightIcon, SettingsIcon, SquarePenIcon } from "../shell/icons";
import "./menu-bar.css";

const STALE_AFTER_MS = 5 * 60_000;
const WEEK_MINS = 7 * 24 * 60;

function headline({ ready, counts }: MenuBarModel): string {
  if (!ready) return "Capsule is starting";
  const waiting = counts["needs-input"] + counts.blocked;
  return waiting ? `${waiting} ${waiting === 1 ? "needs" : "need"} you` : "Nothing needs you";
}

function detailOf({ state, asks, events, project }: MenuBarThread): string | undefined {
  if (state === "needs-input") return asks ?? "Waits for your decision";
  if (state === "blocked") return "Stopped with a problem";
  if (state === "running") return (events && latestStep(events, false)) ?? "Working";
  return project;
}

function Threads({ label, threads, act, timeFormat }: { label: string; threads: MenuBarThread[]; act: (action: MenuBarAction) => void; timeFormat?: TimeFormat }) {
  return threads.length ? <section aria-label={label}>
    {/* The headline above is already the title of what waits. */}
    {threads[0]!.state === "needs-input" || threads[0]!.state === "blocked" ? null : <h2>{label}</h2>}
    {threads.map((thread) => <button key={thread.id} type="button" className="mb-row" data-state={thread.state} title={[thread.title, thread.project].filter(Boolean).join(" · ")}
      onClick={() => act({ kind: "open-session", sessionId: thread.id })}>
      <span className="mb-mark"><AgentGlyph id={thread.harnessId} name={harnessDisplayName(thread.harnessId)} size={14} /></span>
      <span className="mb-text"><strong>{thread.title}</strong><small>{detailOf(thread)}</small></span>
      {thread.state === "running" ? null : <time dateTime={thread.at}>{formatStamp(thread.at, Date.now(), timeFormat)}</time>}
    </button>)}
  </section> : null;
}

function Allowance({ label, quota, durationMins, now }: { label: string; quota: ReportedQuotaWindow; durationMins: number; now: number }) {
  /* Past its reset, the figure describes an allowance that is over. */
  const over = quota.resetsAtMs <= now;
  const fill = over ? 0 : Math.min(100, quota.usedPercent);
  const pace = pacePercent(quota.resetsAtMs, durationMins, now);
  const left = over ? "Has reset since" : `Resets in ${countdown(quota.resetsAtMs - now)}`;
  return <div className="mb-allowance" data-tone={over ? "ok" : limitTone(quota.usedPercent)} role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={fill}
    aria-valuetext={over ? left : `${quota.usedPercent}% used. ${left}`} title={pace === undefined ? undefined : `Even use would be ${pace}% by now, where the tick is.`}>
    <span>{label}</span><strong>{over ? "–" : `${quota.usedPercent}%`}</strong>
    <span className="mb-track"><i style={{ width: `${fill}%` }} />{pace === undefined ? null : <b style={{ insetInlineStart: `${pace}%` }} />}</span>
    <small>{left}</small>
  </div>;
}

function Limit({ report, now, timeFormat }: { report: ProviderSubscriptionUsage; now: number; timeFormat?: TimeFormat }) {
  const { window: short, weekly, tier, providerId, observedAtMs } = report;
  const name = harnessDisplayName(providerId), mins = short?.windowDurationMins ?? 0;
  return <article className="mb-limit" aria-label={`${name} limits`}>
    <header><AgentGlyph id={providerId} name={name} size={14} /><strong>{name}</strong>{tier ? <span>{tier}</span> : null}
      {now - observedAtMs > STALE_AFTER_MS ? <time dateTime={new Date(observedAtMs).toISOString()}>as of {formatStamp(observedAtMs, now, timeFormat)}</time> : null}</header>
    {short ? <Allowance label={mins >= 2 * 1440 ? `${Math.round(mins / 1440)} days` : mins >= 60 ? `${Math.round(mins / 60)} hours` : `${mins} min`} quota={short} durationMins={mins} now={now} /> : null}
    {weekly ? <Allowance label="Week" quota={weekly} durationMins={WEEK_MINS} now={now} /> : null}
  </article>;
}

/** What the person wants to know without opening Capsule: who needs them, who is working, and how much is left. */
export function MenuBar({ api }: { api: MenuBarApi }) {
  const [model, setModel] = useState<MenuBarModel>();
  const panel = useRef<HTMLElement>(null);
  useEffect(() => {
    void api.read().then(setModel);
    return api.onModel(setModel);
  }, [api]);
  // Every model is answered with a height, since the window waits for one before it shows.
  useLayoutEffect(() => {
    if (model && panel.current) api.height(Array.from(panel.current.children).reduce((sum, part) => sum + part.scrollHeight, 0));
  }, [api, model]);
  if (!model) return null;

  const act = (action: MenuBarAction) => api.act(action);
  const onKeyDown = (event: KeyboardEvent) => {
    const shortcut = event.metaKey ? ({ n: "new-conversation", ",": "settings", o: "show" } as const)[event.key] : event.key === "Escape" ? "close" as const : undefined;
    const step = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
    if (shortcut) act({ kind: shortcut });
    else if (step) {
      const buttons = Array.from(panel.current!.querySelectorAll<HTMLButtonElement>("button:not(:disabled)"));
      const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
      buttons[at < 0 ? (step > 0 ? 0 : buttons.length - 1) : (at + step + buttons.length) % buttons.length]?.focus();
    } else return;
    event.preventDefault();
  };
  const { threads, timeFormat } = model;
  const group = (label: string, ...states: Array<MenuBarThread["state"]>): ReactNode => <Threads label={label} threads={threads.filter(({ state }) => states.includes(state))} act={act} timeFormat={timeFormat} />;
  const limits = <section aria-label="Limits">
    <h2><button type="button" disabled={!model.ready} onClick={() => act({ kind: "usage" })}>Limits <ArrowRightIcon size={11} /></button></h2>
    {model.limits.length ? model.limits.map((report) => <Limit key={report.providerId} report={report} now={Date.now()} timeFormat={timeFormat} />)
      : <p>{harnessDisplayName("claude")}, {harnessDisplayName("codex")} and {harnessDisplayName("muse")} show what is left of their plan here after their next turn.</p>}
  </section>;
  return <main ref={panel} className="menu-bar" tabIndex={-1} autoFocus onKeyDown={onKeyDown}>
    <header className="mb-head">
      <h1 role="status">{headline(model)}</h1>
      <button type="button" className="mb-icon" aria-label="Settings" title="Settings (⌘,)" disabled={!model.ready} onClick={() => act({ kind: "settings" })}><SettingsIcon size={15} /></button>
    </header>
    <div className="mb-list">
      {group("Needs you", "needs-input", "blocked")}
      {group("Working", "running")}
      {limits}
      {group("Finished", "ready")}
      {model.more ? <button type="button" className="mb-more" onClick={() => act({ kind: "show" })}>{model.more} more in Capsule</button> : null}
      <Threads label="Recent" threads={model.recent} act={act} timeFormat={timeFormat} />
    </div>
    <footer className="mb-foot">
      <button type="button" disabled={!model.ready} onClick={() => act({ kind: "new-conversation" })}><SquarePenIcon size={14} />New conversation<kbd>⌘N</kbd></button>
      <button type="button" disabled={!model.ready} onClick={() => act({ kind: "show" })}>Open Capsule</button>
    </footer>
  </main>;
}
