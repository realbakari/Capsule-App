import {
  automationMessage,
  createId,
  describeRRule,
  ENDED_RUN_STATUSES,
  nextOccurrence,
  occurrencesBetween,
  readAutomation,
  type AutomationConfig,
  type AutomationLastRun,
  type AutomationMissed,
  type AutomationView,
  type CustomizationRunRecord,
  type Provenance,
  type RRule,
  type RunStatus,
} from "@capsule/shared";
import { refreshTimeZone } from "./time-zone.js";

/*
 * Runs automations on their schedules while Capsule is open. An occurrence
 * that passed while Capsule was closed or the computer slept is counted as
 * missed and waits for the person; it is never replayed on its own.
 */

export interface AutomationEntry {
  key: string;
  /** The project its threads go to. Absent for the person's own, which go to the Inbox. */
  projectId?: string;
  automation: AutomationConfig;
  source: Provenance;
}

export interface AutomationHost {
  entries(): AutomationEntry[];
  read(key: string): string | undefined;
  write(key: string, value: string): void;
  keys(prefix: string): string[];
  /** Start a thread, or continue `last`, and send its message. `created` is called as soon as the thread exists. */
  /** `last` is the conversation to go on in, and `since` when the last run that finished began. */
  start(entry: AutomationEntry, at: Date, created: (sessionId: string) => void, last?: string, since?: string): Promise<{ sessionId: string; runId: string }>;
  runStatus(runId: string): RunStatus | undefined;
  emit(): void;
  record(run: CustomizationRunRecord): void;
}

interface StoredState {
  /** The rule's anchor: INTERVAL counts from here and nothing occurs before it. */
  firstSeenAt: string;
  /** Every occurrence up to here is accounted for: run, skipped or missed. */
  checkedAt: string;
  lastRun?: AutomationLastRun;
  /** When the last run that finished began. A failed or missed one leaves it, so nothing in between is lost. */
  completedAt?: string;
  /** Where the last run went, and the profile and workspace it was set up with. */
  thread?: { sessionId: string; setup: string };
  skippedAt?: string;
  missed?: AutomationMissed;
}

const PREFIX = "automation:";
export const AUTOMATION_TICK_MS = 30_000;
/** An occurrence later than this was missed, not due: Capsule was closed, or the computer slept through it. */
export const AUTOMATION_GRACE_MS = 2 * 60_000;
/** Counting stops here, so a missed count of 1,000 means 1,000 or more. */
export const AUTOMATION_MISSED_LIMIT = 1000;

export class AutomationScheduler {
  private ticker?: NodeJS.Timeout;
  private stopped = true;
  private readonly starting = new Set<string>();
  /** Runs started by an automation and not yet ended, by run id. */
  private readonly active = new Map<string, string>();

  constructor(
    private readonly host: AutomationHost,
    private readonly options: { tickMs?: number; now?: () => number } = {},
  ) {}

  private get now(): number { return this.options.now?.() ?? Date.now(); }

  start(): void {
    this.stopped = false;
    this.reconcile();
    this.tick();
    this.ticker = setInterval(() => this.tick(), this.options.tickMs ?? AUTOMATION_TICK_MS);
    this.ticker.unref?.();
  }

  stop(): void {
    this.stopped = true;
    if (this.ticker) clearInterval(this.ticker);
    this.ticker = undefined;
  }

  /** Account for every occurrence up to now: run the one due, count the late ones as missed. */
  tick(): void {
    if (this.stopped) return;
    refreshTimeZone();
    const now = new Date(this.now);
    const entries = this.host.entries();
    const seen = new Set(entries.map((entry) => entry.key));
    let changed = false;
    for (const entry of entries) {
      const state = this.state(entry.key, now);
      const read = readAutomation(entry.automation);
      const from = new Date(state.checkedAt);
      state.checkedAt = now.toISOString();
      if (!read.ok || entry.automation.enabled === false) {
        this.save(entry.key, state);
        continue;
      }
      const anchor = new Date(state.firstSeenAt);
      // Looked up on its own: after a long gap the late ones alone reach the limit, and the run due now must still start.
      const lateUntil = new Date(now.getTime() - AUTOMATION_GRACE_MS - 1);
      const onTime = occurrencesBetween(read.rule, new Date(Math.max(from.getTime(), lateUntil.getTime())), now, AUTOMATION_MISSED_LIMIT, anchor);
      const late = occurrencesBetween(read.rule, from, lateUntil, AUTOMATION_MISSED_LIMIT, anchor);
      if (late.length > 0) {
        state.missed = {
          count: Math.min(AUTOMATION_MISSED_LIMIT, (state.missed?.count ?? 0) + late.length),
          first: state.missed?.first ?? late[0]!.toISOString(),
          last: (late.length < AUTOMATION_MISSED_LIMIT ? late[late.length - 1]! : lastOccurrence(read.rule, late[late.length - 1]!, lateUntil, anchor)).toISOString(),
        };
        changed = true;
      }
      const occurrence = onTime[onTime.length - 1];
      if (occurrence && this.isRunning(entry.key, state)) {
        state.skippedAt = occurrence.toISOString();
        this.recordOutcome(entry, now, "skipped: the previous run was still going");
        changed = true;
      }
      this.save(entry.key, state);
      if (occurrence && !this.isRunning(entry.key, state)) {
        void this.fire(entry, "schedule");
        changed = true;
      }
    }
    // An entry gone from the files is treated like a paused one, so adding it back later does not count the gap as missed.
    for (const key of this.host.keys(PREFIX)) {
      const id = key.slice(PREFIX.length);
      if (seen.has(id)) continue;
      const state = this.load(id);
      if (state) this.save(id, { ...state, checkedAt: now.toISOString() });
    }
    if (changed) this.host.emit();
  }

  /** A run ended. If an automation started it, its last run says how it went. */
  runEnded(runId: string, status: RunStatus, error?: string): void {
    const key = this.active.get(runId);
    if (!key || !ENDED_RUN_STATUSES.has(status)) return;
    this.active.delete(runId);
    const state = this.load(key);
    if (!state?.lastRun || state.lastRun.runId !== runId) return;
    state.lastRun = finished(state.lastRun, status, new Date(this.now), error);
    this.save(key, state);
    const entry = this.host.entries().find((item) => item.key === key);
    if (entry) this.recordOutcome(entry, new Date(state.lastRun.at), state.lastRun.status === "completed" ? "completed" : `failed: ${state.lastRun.detail ?? status}`, state.lastRun);
    this.host.emit();
  }

  /** Start one now. This is also how missed occurrences are answered. `created` hears the thread as soon as it exists. */
  async runNow(key: string, created?: (sessionId: string) => void): Promise<AutomationLastRun> {
    const entry = this.require(key);
    const read = readAutomation(entry.automation);
    if (!read.ok) throw new Error(`${entry.automation.name} cannot run: ${read.message}`);
    const now = new Date(this.now);
    const state = this.state(key, now);
    if (this.isRunning(key, state)) throw new Error(`${entry.automation.name} is still running. Wait for that run to finish.`);
    this.save(key, { ...state, missed: undefined });
    return this.fire(entry, "manual", created);
  }

  dismissMissed(key: string): void {
    this.require(key);
    const state = this.load(key);
    if (!state?.missed) return;
    this.save(key, { ...state, missed: undefined });
    this.host.emit();
  }

  /** Its entry was removed: one added later under the same name starts with no history. */
  forget(key: string): void {
    const now = new Date(this.now).toISOString();
    if (this.load(key)) this.save(key, { firstSeenAt: now, checkedAt: now });
  }

  views(include: (entry: AutomationEntry) => boolean = () => true): AutomationView[] {
    const now = new Date(this.now);
    return this.host.entries().filter(include).map((entry) => {
      const { automation } = entry;
      const state = this.load(entry.key);
      const anchor = new Date(state?.firstSeenAt ?? now.toISOString());
      const read = readAutomation(automation);
      const enabled = automation.enabled !== false;
      const next = read.ok && enabled && !this.stopped ? nextOccurrence(read.rule, now, anchor) : undefined;
      return {
        key: entry.key,
        id: automation.id,
        name: automation.name,
        schedule: automation.schedule,
        ...(read.ok ? { scheduleText: describeRRule(read.rule, anchor) } : { problem: read.message }),
        ...(automation.prompt ? { prompt: automation.prompt } : {}),
        ...(automation.command ? { command: automation.command } : {}),
        ...(automation.profile ? { profile: automation.profile } : {}),
        ...(automation.workspace ? { workspace: automation.workspace } : {}),
        ...(automation.continues ? { continues: true } : {}),
        enabled,
        source: entry.source,
        ...(entry.projectId ? { projectId: entry.projectId } : {}),
        ...(next ? { nextRunAt: next.toISOString() } : {}),
        ...(state?.lastRun ? { lastRun: state.lastRun } : {}),
        ...(state?.skippedAt ? { skippedAt: state.skippedAt } : {}),
        ...(state?.missed ? { missed: state.missed } : {}),
        running: this.isRunning(entry.key, state),
      };
    });
  }

  private async fire(entry: AutomationEntry, trigger: AutomationLastRun["trigger"], created?: (sessionId: string) => void): Promise<AutomationLastRun> {
    this.starting.add(entry.key);
    const startedAt = new Date(this.now);
    const { continues, profile, workspace } = entry.automation;
    const setup = JSON.stringify([profile, workspace]);
    const before = this.load(entry.key), thread = before?.thread;
    const completedAt = before?.lastRun?.status === "completed" ? before.lastRun.at : before?.completedAt;
    let last: AutomationLastRun = { at: startedAt.toISOString(), trigger, status: "running" };
    this.patch(entry.key, { lastRun: last, completedAt });
    this.host.emit();
    try {
      const { sessionId, runId } = await this.host.start(entry, startedAt, (sessionId) => {
        last = { ...last, sessionId };
        this.patch(entry.key, { thread: { sessionId, setup } });
        created?.(sessionId);
      }, continues && thread?.setup === setup ? thread.sessionId : undefined, completedAt);
      last = { ...last, sessionId, runId };
      const status = this.host.runStatus(runId);
      if (status && ENDED_RUN_STATUSES.has(status)) last = finished(last, status, new Date(this.now));
      else this.active.set(runId, entry.key);
    } catch (error) {
      last = { ...last, status: "failed", finishedAt: new Date(this.now).toISOString(), detail: error instanceof Error ? error.message : String(error) };
    } finally {
      this.starting.delete(entry.key);
    }
    this.patch(entry.key, { lastRun: last });
    if (last.status !== "running") this.recordOutcome(entry, startedAt, last.status === "completed" ? "completed" : `failed: ${last.detail ?? "did not start"}`, last);
    this.host.emit();
    return last;
  }

  /** After a restart: a run left "running" either ended while Capsule was away or never started. */
  private reconcile(): void {
    const now = new Date(this.now);
    for (const key of this.host.keys(PREFIX)) {
      const id = key.slice(PREFIX.length);
      const state = this.load(id);
      if (state?.lastRun?.status !== "running") continue;
      const status = state.lastRun.runId ? this.host.runStatus(state.lastRun.runId) : undefined;
      if (status && !ENDED_RUN_STATUSES.has(status)) { this.active.set(state.lastRun.runId!, id); continue; }
      state.lastRun = status ? finished(state.lastRun, status, now, status === "cancelled" ? "Capsule quit during the run." : undefined) : { ...state.lastRun, status: "failed", finishedAt: now.toISOString(), detail: "Capsule closed before the run started." };
      this.save(id, state);
    }
  }

  private isRunning(key: string, state: StoredState | undefined): boolean {
    return this.starting.has(key) || (state?.lastRun?.status === "running" && (!state.lastRun.runId || this.active.has(state.lastRun.runId)));
  }

  private require(key: string): AutomationEntry {
    const entry = this.host.entries().find((item) => item.key === key);
    if (!entry) throw new Error("That automation is no longer in your settings files.");
    return entry;
  }

  private recordOutcome(entry: AutomationEntry, at: Date, outcome: string, last?: AutomationLastRun): void {
    this.host.record({
      id: createId("automation"),
      kind: "automation",
      label: entry.automation.name,
      command: automationMessage(entry.automation),
      source: entry.source.path ?? entry.source.scope,
      startedAt: at.toISOString(),
      durationMs: last?.finishedAt ? Math.max(0, Date.parse(last.finishedAt) - at.getTime()) : 0,
      exitCode: null,
      outcome,
    });
  }

  private state(key: string, now: Date): StoredState {
    return this.load(key) ?? { firstSeenAt: now.toISOString(), checkedAt: now.toISOString() };
  }

  private load(key: string): StoredState | undefined {
    const raw = this.host.read(PREFIX + key);
    if (!raw) return undefined;
    try {
      const value = JSON.parse(raw) as StoredState;
      return typeof value.firstSeenAt === "string" && typeof value.checkedAt === "string" ? value : undefined;
    } catch {
      return undefined;
    }
  }

  private save(key: string, state: StoredState): void {
    this.host.write(PREFIX + key, JSON.stringify(state));
  }

  private patch(key: string, change: Partial<StoredState>): void {
    this.save(key, { ...this.state(key, new Date(this.now)), ...change });
  }
}

/** The last occurrence in (known, until], or `known`. Looks back from the end, so a long gap is not walked. */
function lastOccurrence(rule: RRule, known: Date, until: Date, anchor: Date): Date {
  for (let back = 60 * 60_000; ; back *= 2) {
    const from = Math.max(known.getTime(), until.getTime() - back);
    const found = occurrencesBetween(rule, new Date(from), until, AUTOMATION_MISSED_LIMIT, anchor).at(-1);
    if (found) return found;
    if (from === known.getTime()) return known;
  }
}

function finished(last: AutomationLastRun, status: RunStatus, at: Date, error?: string): AutomationLastRun {
  const ok = status === "completed";
  return {
    ...last,
    status: ok ? "completed" : "failed",
    finishedAt: at.toISOString(),
    ...(ok ? {} : { detail: error?.trim() || (status === "cancelled" ? "The run was stopped." : status === "blocked" ? "The run was blocked." : "The run failed.") }),
  };
}
