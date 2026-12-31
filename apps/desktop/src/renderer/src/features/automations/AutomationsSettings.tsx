import { useEffect, useRef, useState } from "react";
import { automationFromDraft, automationMessage, describeRRule, nextOccurrence, parseRRule, scheduleChoice, scheduleRule, WEEKDAYS, type AutomationChange, type AutomationView, type ScheduleChoice, type Weekday } from "@capsule/shared";
import { PENDING_KIND_LABELS, pendingTrust, settingsFileTarget, shownPrograms, sourceChip, sourceFileTarget } from "../../lib/config-view";
import { formatUserError } from "../../lib/errors";
import { useWorkspace } from "../../lib/workspace";
import { SettingRow, Switch } from "../settings/controls";
import "../conversation/commands.css";
import "./automations.css";

const DESKTOP_ONLY = "Change this on the desktop.";
const SAFE_MODE = "Safe mode runs no automation.";

const EXAMPLE = `"automations": [
  {
    "id": "triage-issues",
    "name": "Triage new issues",
    "schedule": "RRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR;BYHOUR=9;BYMINUTE=0",
    "prompt": "Triage the issues opened since the last run."
  }
]`;

function automationWhen(iso: string): string {
  const date = new Date(iso);
  const sameDay = new Date().toDateString() === date.toDateString();
  const time = date.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  return sameDay ? `today ${time}` : `${date.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" })} ${time}`;
}

function lastRunText(view: AutomationView): string | undefined {
  const last = view.lastRun;
  if (!last) return undefined;
  const when = automationWhen(last.at);
  if (last.status === "running") return `Running since ${when}`;
  if (last.status === "completed") return `Last run ${when} · done`;
  return `Last run ${when} · failed${last.detail ? `: ${last.detail}` : ""}`;
}

/** Settings → Automations: prompts and commands on a schedule, with what ran, what is next, and what was missed. */
export function AutomationsSettings() {
  const { api, project, projectId, config, configDiagnostics, sessions, setProjectId, setView, setConfirm } = useWorkspace();
  const [failure, setFailure] = useState<string>();
  /** The form that is open: a new automation, or the key of the one being changed. */
  const [form, setForm] = useState<string>();
  const writing = form === "";
  const [busy, setBusy] = useState<string>();
  const unavailable = api.isDesktop !== true ? DESKTOP_ONLY : config?.safeMode ? SAFE_MODE : undefined;
  const desktop = !unavailable;
  const automations = config?.automations ?? [];
  const here = project?.workingDirectory ? project : undefined;
  /* Trust covers the whole folder, so asking for it here names what else it lets run. */
  const untrusted = pendingTrust(config, configDiagnostics);
  const pending = untrusted.filter((item) => item.kind === "automation");
  const trust = () => {
    const target = config?.project;
    if (!target) return;
    setConfirm({
      title: `Trust ${here?.name ?? "this project"}?`,
      detail: `Its settings files may then run these on this computer: ${untrusted.map((item) => `${PENDING_KIND_LABELS[item.kind].toLowerCase()} “${item.detail}”`).join("; ")}.`,
      confirmLabel: "Trust this project",
      onConfirm: () => { setConfirm(undefined); run("trust", () => api.configTrust(target.projectId, true, shownPrograms(untrusted))); },
    });
  };
  const scoped = projectId ? { projectId } : {};
  const run = (label: string, work: () => Promise<unknown>) => {
    setFailure(undefined);
    setBusy(label);
    void work().catch((caught: unknown) => setFailure(formatUserError(caught))).finally(() => setBusy(undefined));
  };
  const openThread = (sessionId: string) => {
    const session = sessions.find((item) => item.id === sessionId);
    if (!session) return;
    setProjectId(session.projectId, session.id);
    setView("chat");
  };

  return (
    <div className="card commands-card automations-card">
      <p className="muted">A prompt or command Capsule sends on a schedule while it is open. Each run starts a new conversation, unless you have it continue the last.</p>
      <SettingRow label="Schedule a prompt" hint={automations.length || pending.length ? "Runs go to the Inbox, or to the project you choose." : "No automations yet. Runs go to the Inbox, or to the project you choose."}>
        <button type="button" className="chip" disabled={!desktop || form !== undefined} title={unavailable} onClick={() => setForm("")}>New automation</button>
      </SettingRow>
      {writing && <AutomationForm projectName={here?.name} projectId={here ? projectId : undefined} onClose={() => setForm(undefined)} />}
      {failure && <p className="commands-card-error" role="alert">{failure}</p>}
      {config?.safeMode && <p className="muted">Safe mode is on, so no automation runs.</p>}
      {automations.length > 0 && (
        <ul className="commands-card-list" aria-label="Automations">
          {automations.map((view) => {
            const chip = sourceChip(view.source);
            const last = lastRunText(view);
            return (
              <li key={view.key} data-automation={view.key} data-enabled={view.enabled}>
                <div className="automation-row-head">
                  <strong>{view.name}</strong>
                  {chip && <span className="setting-source-chip" data-layer={chip.layer} title={chip.path}>{chip.label}</span>}
                  {view.command && <code>/{view.command.replace(/^\//, "")}</code>}
                  <span className="automation-row-controls">
                    <label>{view.enabled ? "On" : "Paused"}
                      <Switch label={`${view.name} on`} checked={view.enabled} disabled={!desktop || Boolean(busy)} title={unavailable}
                        onChange={(enabled) => run(view.key, () => api.automationsSetEnabled({ key: view.key, enabled, ...scoped }))} />
                    </label>
                    {desktop && view.source.scope !== "plugin" && view.source.path && (
                      <button type="button" className="ghost" aria-label={`Edit ${view.name}`} disabled={form !== undefined || Boolean(busy)} onClick={() => setForm(view.key)}>Edit</button>
                    )}
                    <button type="button" className="chip" disabled={!desktop || view.running || Boolean(view.problem) || Boolean(busy)}
                      title={unavailable ?? (view.running ? "Still running" : view.problem)}
                      onClick={() => run(view.key, () => api.automationsRunNow({ key: view.key, ...scoped }))}>{busy === view.key ? "Starting…" : "Run now"}</button>
                  </span>
                </div>
                <p className="automation-schedule">
                  {view.problem ? <span className="automation-problem">{view.problem}</span> : view.scheduleText}
                  {view.nextRunAt && <> · next {automationWhen(view.nextRunAt)}</>}
                  {!view.projectId && <> · Inbox</>}
                </p>
                {form === view.key && (
                  <AutomationForm editing={view} projectName={here?.name} projectId={view.projectId} onClose={() => setForm(undefined)}
                    openFile={() => run("open", () => { const target = sourceFileTarget({ kind: "settings", scope: view.source.scope }, view.projectId); return target ? api.configOpenFile(target) : api.openPath(view.source.path!); })}
                    onRemove={view.source.scope === "project" ? undefined : () => setConfirm({
                      title: `Remove ${view.name}?`,
                      detail: `It stops running. Conversations it started stay.${view.projectId ? " If the project shares an automation with the same id, that one takes over again." : ""}`,
                      confirmLabel: "Remove",
                      danger: true,
                      onConfirm: () => { setConfirm(undefined); setForm(undefined); run(view.key, () => api.automationsRemove({ key: view.key, ...scoped })); },
                    })} />
                )}
                {form !== view.key && view.prompt && <p className="commands-card-description automation-prompt" title={view.prompt}>{view.prompt}</p>}
                {(last || view.skippedAt) && (
                  <p className="automation-last" data-status={view.lastRun?.status}>
                    {last}
                    {view.lastRun?.sessionId && sessions.some((item) => item.id === view.lastRun!.sessionId) && (
                      <> · <button type="button" className="mcp-link" onClick={() => openThread(view.lastRun!.sessionId!)}>Open thread</button></>
                    )}
                    {view.skippedAt && <>{last ? " · " : ""}Skipped {automationWhen(view.skippedAt)}, the previous run was still going</>}
                  </p>
                )}
                {view.missed && (
                  <div className="automation-missed" role="status">
                    <span>Missed while closed: {view.missed.count >= 1000 ? "1,000+" : view.missed.count}{view.missed.count === 1 ? ` (${automationWhen(view.missed.last)})` : `, last ${automationWhen(view.missed.last)}`}</span>
                    <button type="button" className="chip" disabled={!desktop || view.running || Boolean(busy)} title={unavailable ?? "Runs it once now"}
                      onClick={() => run(view.key, () => api.automationsRunNow({ key: view.key, ...scoped }))}>Run now</button>
                    <button type="button" className="ghost" disabled={!desktop || Boolean(busy)} title={unavailable}
                      onClick={() => run(view.key, () => api.automationsDismissMissed({ key: view.key, ...scoped }))}>Dismiss</button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {pending.length > 0 && (
        <details className="advanced commands-card-problems" open>
          <summary>{pending.length} {pending.length === 1 ? "automation waits" : "automations wait"} until you trust {here?.name ?? "this project"}</summary>
          <ul>{pending.map((item, index) => <li key={`${item.path}-${index}`}><span>{item.detail}</span></li>)}</ul>
          <button type="button" className="chip" disabled={!desktop || Boolean(busy)} title={unavailable} onClick={trust}>Trust this project</button>
        </details>
      )}
      <details className="advanced">
        <summary>Write one by hand</summary>
        <p className="muted">For a schedule the form does not offer, or a profile, add an entry under <code>automations</code> in a settings file. <code>schedule</code> is a recurrence rule in your computer’s local time.</p>
        <pre className="automation-example">{EXAMPLE}</pre>
      </details>
      <details className="advanced">
        <summary>How automations run</summary>
        <ul className="automation-rules">
          <li>Capsule has to be open. An occurrence that passes while it is closed, or while the computer sleeps, is counted as missed and waits here. It never runs on its own later.</li>
          <li>One run at a time. If a run is still going when the next one comes round, that one is skipped and noted.</li>
          <li>A run sends its prompt or command like a message you typed, so commands, hooks and the profile apply.</li>
          <li>A paired device sees this list. Changing, pausing and running stay on the desktop.</li>
        </ul>
      </details>
    </div>
  );
}

const DAY_NAMES: Record<Weekday, string> = { MO: "Monday", TU: "Tuesday", WE: "Wednesday", TH: "Thursday", FR: "Friday", SA: "Saturday", SU: "Sunday" };

/** `written`: a schedule the form has no choice for, kept as the file has it. */
type When = ScheduleChoice["kind"] | "written";

function choiceOf(when: ScheduleChoice["kind"], time: string, day: Weekday, every: number): ScheduleChoice {
  const [hour = 9, minute = 0] = time.split(":").map(Number);
  switch (when) {
    case "minutes": return { kind: "minutes", every };
    case "hourly": return { kind: "hourly" };
    case "weekly": return { kind: "weekly", day, hour, minute };
    default: return { kind: when, hour, minute };
  }
}

interface Timing { when: When; time: string; day: Weekday; every: number }

/** A schedule as the form's fields show it. */
function timingOf(known: ScheduleChoice | undefined, written: boolean): Timing {
  return {
    when: known?.kind ?? (written ? "written" : "weekdays"),
    time: known && "hour" in known ? clock(known.hour, known.minute) : "09:00",
    day: known?.kind === "weekly" ? known.day : "MO",
    every: known?.kind === "minutes" ? known.every : 30,
  };
}

const clock = (hour: number, minute: number) => `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;

/** The form behind New automation and Edit: what to send, when, and where its threads go. A new one is on once created. */
function AutomationForm({ editing, projectName, projectId, onClose, onRemove, openFile }: {
  editing?: AutomationView; projectName?: string; projectId?: string; onClose: () => void;
  /** Absent for one the project shares, which is not yours to remove. */
  onRemove?: () => void; openFile?: () => void;
}) {
  const { api, git, setConfirm } = useWorkspace();
  const known = editing && scheduleChoice(editing.schedule);
  /* Only what the person changed is kept here. The rest follows the file, which can change while this is open. */
  const [typed, setTyped] = useState<{ name?: string; prompt?: string; timing?: Timing; worktree?: boolean; continues?: boolean }>({});
  const name = typed.name ?? editing?.name ?? "";
  const prompt = typed.prompt ?? (editing ? automationMessage(editing) : "");
  const timing = typed.timing ?? timingOf(known, Boolean(editing));
  const { when, time, day, every } = timing;
  const worktree = typed.worktree ?? editing?.workspace === "worktree";
  const continues = typed.continues ?? editing?.continues ?? false;
  const type = (change: typeof typed) => setTyped((current) => ({ ...current, ...change }));
  const setTiming = (change: Partial<Timing>) => type({ timing: { ...timing, ...change } });
  const [where, setWhere] = useState<"user" | "local">(projectId ? "local" : "user");
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const first = useRef<HTMLInputElement>(null);
  useEffect(() => { first.current?.focus(); }, []);

  const schedule = when === "written" ? editing?.schedule ?? "" : scheduleRule(choiceOf(when, time, day, every));
  const parsed = parseRRule(schedule);
  /* The scheduler counts an interval from when it first sees the rule, which is about now. */
  const now = new Date();
  const sameSchedule = editing && (when === "written" || known && schedule === scheduleRule(known));
  const next = sameSchedule ? editing.nextRunAt : editing && (!editing.enabled || when === "minutes") ? undefined
    : parsed.ok ? nextOccurrence(parsed.rule, now, now)?.toISOString() : undefined;
  const offerWorktree = where === "local" && (git?.isRepo === true || editing?.workspace === "worktree");
  const draft = { name, schedule, prompt, ...(offerWorktree && worktree ? { workspace: "worktree" as const } : {}), ...(continues ? { continues: true as const } : {}) };
  const change: AutomationChange = editing ? {
    ...(name !== editing.name ? { name } : {}),
    ...(prompt !== automationMessage(editing) ? { prompt } : {}),
    ...(sameSchedule ? {} : { schedule }),
    ...(worktree !== (editing.workspace === "worktree") ? { worktree } : {}),
    ...(continues !== (editing.continues ?? false) ? { continues } : {}),
  } : {};

  const touched = editing ? Object.keys(change).length > 0 : Boolean(name.trim() || prompt.trim());
  const leave = () => {
    if (!touched) { onClose(); return; }
    setConfirm({ title: editing ? "Discard your changes?" : "Discard this automation?", detail: "What you typed here is not saved yet.", confirmLabel: "Discard", danger: true,
      onConfirm: () => { setConfirm(undefined); onClose(); } });
  };

  const submit = () => {
    const read = automationFromDraft(draft);
    if (!read.ok) { setError(read.message); return; }
    setBusy(true);
    setError(undefined);
    void (editing ? api.automationsUpdate({ key: editing.key, change, ...(projectId ? { projectId } : {}) })
      : api.automationsCreate({ draft, scope: where, ...(where === "local" && projectId ? { projectId } : {}) }))
      .then(onClose, (caught: unknown) => setError(formatUserError(caught)))
      .finally(() => setBusy(false));
  };

  return (
    <form className="automation-form" aria-label={editing ? `Edit ${editing.name}` : "New automation"} onSubmit={(event) => { event.preventDefault(); submit(); }}
      onKeyDown={(event) => { if (event.key === "Escape" && !event.nativeEvent.isComposing) { event.preventDefault(); event.stopPropagation(); leave(); } }}>
      <label>
        <span>Name</span>
        <input ref={first} type="text" value={name} placeholder="Triage new issues" onChange={(event) => type({ name: event.target.value })} />
      </label>
      <label>
        <span>Message</span>
        <textarea className="field" rows={3} value={prompt} placeholder="Triage the issues opened since the last run and list the ones that need me. A /command works too."
          onChange={(event) => type({ prompt: event.target.value })}
          onKeyDown={(event) => { if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) { event.preventDefault(); submit(); } }} />
      </label>
      <div className="automation-form-row">
        <label>
          <span>When</span>
          <select value={when} onChange={(event) => setTiming({ when: event.target.value as When })}>
            <option value="weekdays">Weekdays</option>
            <option value="daily">Every day</option>
            <option value="weekly">Every week</option>
            <option value="hourly">Every hour</option>
            <option value="minutes">Every few minutes</option>
            {editing && !known && <option value="written">As written in the file</option>}
          </select>
        </label>
        {when === "weekly" && (
          <label>
            <span>On</span>
            <select value={day} onChange={(event) => setTiming({ day: event.target.value as Weekday })}>
              {WEEKDAYS.map((item) => <option key={item} value={item}>{DAY_NAMES[item]}</option>)}
            </select>
          </label>
        )}
        {(when === "weekdays" || when === "daily" || when === "weekly") && (
          <label>
            <span>At</span>
            <input type="time" value={time} required onChange={(event) => setTiming({ time: event.target.value })} />
          </label>
        )}
        {when === "minutes" && (
          <label>
            <span>Every</span>
            <select value={every} onChange={(event) => setTiming({ every: Number(event.target.value) })}>
              {[...new Set([5, 10, 15, 30, every])].sort((a, b) => a - b).map((value) => <option key={value} value={value}>{value} minutes</option>)}
            </select>
          </label>
        )}
        {!editing && <label>
          <span>Conversations go to</span>
          <select value={where} onChange={(event) => setWhere(event.target.value as "user" | "local")}>
            <option value="user">Inbox</option>
            {projectId && <option value="local">{projectName}</option>}
          </select>
        </label>}
      </div>
      <label className="automation-form-check">
        <input type="checkbox" checked={continues} onChange={(event) => type({ continues: event.target.checked })} />
        <span>Continue in the same conversation each time</span>
      </label>
      {offerWorktree && (
        <label className="automation-form-check">
          <input type="checkbox" checked={worktree} onChange={(event) => type({ worktree: event.target.checked })} />
          <span>{continues ? "Work in its own worktree" : "Give each run its own worktree"}</span>
        </label>
      )}
      <p className="automation-form-preview" role="status">
        {parsed.ok ? `${sameSchedule ? editing.scheduleText : describeRRule(parsed.rule)}${next ? `. ${editing ? "Next" : "First"} run ${automationWhen(next)}` : ""}.` : parsed.message}
        {" "}{editing ? editing.source.scope === "project" ? "The project shares this one. Saving keeps your version in your local settings, so your teammates’ stays as it is." : null
          : where === "user" ? "Saved in your settings file." : `Saved in ${projectName}’s local settings, which only you use.`}
      </p>
      {error && <p className="commands-card-error" role="alert">{error}</p>}
      <div className="automation-form-actions">
        {onRemove && <button type="button" className="danger" onClick={onRemove} disabled={busy}>Remove</button>}
        {openFile && <button type="button" className="ghost" onClick={openFile} disabled={busy}>Open the file</button>}
        <span className="automation-form-gap" />
        <button type="button" className="ghost" onClick={onClose} disabled={busy}>Cancel</button>
        <button type="submit" className="send" disabled={busy || Boolean(editing) && !touched}>{editing ? busy ? "Saving…" : "Save" : busy ? "Creating…" : "Create"}</button>
      </div>
    </form>
  );
}
