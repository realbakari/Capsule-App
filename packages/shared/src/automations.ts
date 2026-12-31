import type { AutomationConfig, Provenance } from "./config.js";
import { parseRRule, WEEKDAYS, type RRule, type Weekday } from "./rrule.js";

export type AutomationRunStatus = "running" | "completed" | "failed";

export interface AutomationLastRun {
  at: string;
  trigger: "schedule" | "manual";
  status: AutomationRunStatus;
  sessionId?: string;
  runId?: string;
  finishedAt?: string;
  /** Why it failed, in a sentence. */
  detail?: string;
}

/** Occurrences that passed while Capsule was closed or asleep. They wait for the person; nothing replays them. */
export interface AutomationMissed {
  count: number;
  first: string;
  last: string;
}

/** One automation as the renderer sees it: the file's entry plus what the scheduler knows. */
export interface AutomationView {
  /** Unique across files: the project for a project's automation, `user` for yours. */
  key: string;
  id: string;
  name: string;
  schedule: string;
  /** The schedule in words. Absent when it does not parse. */
  scheduleText?: string;
  /** Why it cannot run: a schedule that does not parse, or neither or both of prompt and command. */
  problem?: string;
  prompt?: string;
  command?: string;
  profile?: string;
  workspace?: "local" | "worktree";
  continues?: boolean;
  enabled: boolean;
  source: Provenance;
  /** Where its threads go. Absent for yours, which run in the Inbox. */
  projectId?: string;
  nextRunAt?: string;
  lastRun?: AutomationLastRun;
  /** The last occurrence skipped because the previous run was still going. */
  skippedAt?: string;
  missed?: AutomationMissed;
  running: boolean;
}

export function automationKey(projectId: string | undefined, id: string): string {
  return `${projectId ?? "user"}:${id}`;
}

/** The rule to schedule by, or why there is none. */
export function readAutomation(automation: AutomationConfig): { ok: true; rule: RRule } | { ok: false; message: string } {
  const hasPrompt = Boolean(automation.prompt?.trim());
  const hasCommand = Boolean(automation.command?.trim());
  if (hasPrompt === hasCommand) return { ok: false, message: "Give exactly one of prompt or command." };
  return parseRRule(automation.schedule);
}

/** What a run sends: the prompt, or the command as the person would type it. */
export function automationMessage(automation: AutomationConfig, since?: string): string {
  const prompt = automation.prompt?.trim();
  // Days off, a failed run and a computer that was asleep all make "since yesterday" wrong.
  if (prompt) return since ? `${prompt}\n\nThe last run of this that finished began ${new Date(since).toLocaleString(undefined, { dateStyle: "full", timeStyle: "short" })}. If you are asked for what is new, start from there.` : prompt;
  const command = (automation.command ?? "").trim();
  return command.startsWith("/") ? command : `/${command}`;
}

/** What Settings → Automations → New automation fills in. The id comes from the name. */
export interface AutomationDraft {
  name: string;
  /** An RRULE, usually built by `scheduleRule`. */
  schedule: string;
  /** Sent as if typed, so a leading `/command` expands as it would in the composer. */
  prompt: string;
  /** Only for a project's automation; the Inbox has no repository. */
  workspace?: "worktree";
  /** Go on in the last run's conversation. */
  continues?: true;
}

export interface AutomationCreateInput {
  draft: AutomationDraft;
  /** `user` runs in the Inbox; `local` belongs to one project and is yours alone. */
  scope: "user" | "local";
  projectId?: string;
}

/** The entry a draft becomes, on, or the first thing wrong with it in a sentence. */
export function automationFromDraft(draft: AutomationDraft): { ok: true; automation: AutomationConfig } | { ok: false; message: string } {
  const name = draft.name.trim();
  if (!name) return { ok: false, message: "Give it a name." };
  const prompt = draft.prompt.trim();
  if (!prompt) return { ok: false, message: "Write what it should send." };
  const id = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48) || "automation";
  const automation: AutomationConfig = { id, name, schedule: draft.schedule.trim(), prompt, ...(draft.workspace ? { workspace: draft.workspace } : {}), ...(draft.continues ? { continues: true } : {}), enabled: true };
  const read = readAutomation(automation);
  return read.ok ? { ok: true, automation } : { ok: false, message: read.message };
}

/** The schedules the form offers. Anything else is written in the settings file. */
export type ScheduleChoice =
  | { kind: "minutes"; every: number }
  | { kind: "hourly" }
  | { kind: "daily"; hour: number; minute: number }
  | { kind: "weekdays"; hour: number; minute: number }
  | { kind: "weekly"; day: Weekday; hour: number; minute: number };

export function scheduleRule(choice: ScheduleChoice): string {
  const at = (hour: number, minute: number) => `BYHOUR=${hour};BYMINUTE=${minute}`;
  switch (choice.kind) {
    case "minutes": return `RRULE:FREQ=MINUTELY;INTERVAL=${choice.every}`;
    case "hourly": return "RRULE:FREQ=HOURLY;BYMINUTE=0";
    case "daily": return `RRULE:FREQ=DAILY;${at(choice.hour, choice.minute)}`;
    case "weekdays": return `RRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR;${at(choice.hour, choice.minute)}`;
    case "weekly": return `RRULE:FREQ=WEEKLY;BYDAY=${choice.day};${at(choice.hour, choice.minute)}`;
  }
}

/** The form's choice that means exactly this rule, or undefined when the form has none for it. */
export function scheduleChoice(schedule: string): ScheduleChoice | undefined {
  const parsed = parseRRule(schedule);
  if (!parsed.ok) return undefined;
  const { rule } = parsed;
  const hour = rule.byHour[0] ?? 0;
  const minute = rule.byMinute[0] ?? 0;
  const candidates: ScheduleChoice[] = [{ kind: "minutes", every: rule.interval }, { kind: "hourly" }, { kind: "daily", hour, minute }, { kind: "weekdays", hour, minute }, { kind: "weekly", day: rule.byDay[0] ?? "MO", hour, minute }];
  const plain = (value: RRule) => JSON.stringify([value.freq, value.interval, WEEKDAYS.filter((day) => value.byDay.includes(day)), value.byHour, value.byMinute, value.byMonthDay, value.until ?? null]);
  return candidates.find((choice) => {
    const same = parseRRule(scheduleRule(choice));
    return same.ok && plain(same.rule) === plain(rule);
  });
}

/** The fields an edit changed. One it leaves out stays as its file has it now. */
export interface AutomationChange extends Partial<Pick<AutomationDraft, "name" | "schedule" | "prompt">> {
  /** Whether each run gets its own worktree. */
  worktree?: boolean;
  /** Whether each run goes on in the last one's conversation. */
  continues?: boolean;
}

/** What the form changes about an automation already in a settings file. Everything else in its entry is kept. */
export interface AutomationUpdateInput extends AutomationKeyInput {
  change: AutomationChange;
}

export interface AutomationEnabledInput {
  key: string;
  enabled: boolean;
  projectId?: string;
}

export interface AutomationKeyInput {
  key: string;
  projectId?: string;
}
