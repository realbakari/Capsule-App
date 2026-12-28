import { describeRRule, parseRRule } from "./rrule.js";

/*
 * Some agents write codes in a reply for their own app to draw: a marker
 * between private-use characters, or a `::name{title="…"}` line. Nothing else
 * can draw them, so they are put into words or left out before a reply is
 * shown or saved.
 */
const OPEN = "\ue200";
const CLOSE = "\ue201";
const PART = "\ue202";
const MARKER = new RegExp(`${OPEN}([a-z_]{2,32})(?:${PART}([^${OPEN}${CLOSE}]*))?${CLOSE}`, "gu");
/** A marker whose end has not arrived. It never spans lines, so prose after a broken one is kept. */
const UNFINISHED = new RegExp(`${OPEN}(?:[a-z_]{0,32}|[a-z_]{2,32}${PART}[^${OPEN}${CLOSE}\n]*)$`, "u");
/** Attributes are required to look like attributes, so a stylesheet's `::after{…}` stays. */
const DIRECTIVE = /^ {0,3}::[a-z][\w-]{1,40}\{((?:[\w-]+=(?:"(?:[^"\\]|\\.)*"|[^\s"{}]+)(?:\s+|(?=\})))*)\}\s*$/u;
const UNFINISHED_DIRECTIVE = /^ {0,3}::[a-z][\w-]{1,40}\{[^\n]*$/u;

/** Puts one marker into words. */
export type MarkerText = (name: string, payload: string) => string;

export interface ReplyAutomation {
  id: string;
  title: string;
  enabled: boolean;
  /** The calendar text the agent gave for its schedule. */
  schedule?: string;
  /** The schedule in the service's own words. */
  scheduleText?: string;
  timeZone?: string;
  nextRun?: string;
}

const NO_DETAILS = "> **Automation**\n>\n> The agent did not send its details here. Ask it to describe this automation.";
const NO_LIST = "> **Automations**\n>\n> The agent did not send the list here. Ask it to describe your automations.";

/** What a marker says when nothing more is known of it. A citation points into the agent's own search results, so it says nothing. */
export const plainMarker: MarkerText = (name, payload) => {
  if (name !== "genui") return "";
  if (payload.includes("\"list_automations\"")) return NO_LIST;
  return payload.includes("\"display_automation\"") ? NO_DETAILS : "> The agent sent something only its own app can show. Ask it to describe it in words.";
};

export function replaceMarkers(text: string, show: MarkerText = plainMarker): string {
  return text.includes(OPEN) ? text.replace(MARKER, (_, name: string, payload: string | undefined) => show(name, payload ?? "")) : text;
}

/** Streamed text that can be passed on, and the start of a marker still arriving. */
export function holdMarker(text: string): { ready: string; held: string } {
  const at = text.includes(OPEN) ? text.search(UNFINISHED) : -1;
  return at < 0 ? { ready: text, held: "" } : { ready: text.slice(0, at), held: text.slice(at) };
}

function directiveText(attributes: string): string {
  const given = new Map([...attributes.matchAll(/([\w-]+)=(?:"((?:[^"\\]|\\.)*)"|([^\s"{}]+))/gu)]
    .map(([, name, quoted, bare]) => [name!, (quoted?.replace(/\\(.)/gu, (_, next: string) => next === "n" ? "\n" : next) ?? bare ?? "").trim()]));
  const title = given.get("title"); const body = given.get("body"); const file = given.get("file");
  const where = file && `\`${file}${given.get("start") ? `:${given.get("start")}` : ""}\``;
  if (!body && !where) return title ?? "";
  return [title && `**${title}**`, where, body].filter(Boolean).join("\n\n");
}

/** A reply without the codes only its agent's own app understands. `live` also hides one that is still arriving. */
export function cleanReply(text: string, { live = false }: { live?: boolean } = {}): string {
  let clean = replaceMarkers(text);
  if (clean.includes(OPEN)) clean = holdMarker(clean).ready;
  if (!clean.includes("::")) return clean;
  let fence: string | undefined;
  const lines = clean.split("\n");
  return lines.map((line, index) => {
    const mark = /^ {0,3}(`{3,}|~{3,})/u.exec(line)?.[1];
    if (mark) { if (!fence) fence = mark; else if (mark[0] === fence[0] && mark.length >= fence.length) fence = undefined; return line; }
    if (fence) return line;
    const directive = DIRECTIVE.exec(line);
    if (directive) return directiveText(directive[1]!);
    return live && index === lines.length - 1 && UNFINISHED_DIRECTIVE.test(line) ? "" : line;
  }).join("\n");
}

/** Whether a message is nothing but notes to the agent's own app. */
export function onlyDirectives(text: string): boolean {
  const lines = text.split("\n").filter((line) => line.trim());
  return lines.length > 0 && lines.every((line) => DIRECTIVE.test(line));
}

const text = (value: unknown, limit: number) => typeof value === "string" && value.trim() ? value.replace(/\s+/gu, " ").trim().slice(0, limit) : undefined;

export function readReplyAutomation(value: unknown): ReplyAutomation | undefined {
  if (!value || typeof value !== "object") return undefined;
  const given = value as Record<string, unknown>;
  const id = text(given.id, 200); const title = text(given.title, 120);
  if (!id || !title) return undefined;
  return {
    id, title, enabled: given.is_enabled !== false,
    ...(typeof given.schedule === "string" ? { schedule: given.schedule.slice(0, 2000) } : {}),
    ...(text(given.display_schedule, 200) ? { scheduleText: text(given.display_schedule, 200)! } : {}),
    ...(text(given.default_timezone, 64) ? { timeZone: text(given.default_timezone, 64)! } : {}),
    ...(text(given.next_run_time, 64) ? { nextRun: text(given.next_run_time, 64)! } : {}),
  };
}

function scheduleWords({ schedule, scheduleText, timeZone }: ReplyAutomation): string | undefined {
  if (scheduleText) return scheduleText.replace(/\.$/u, "");
  const rule = /^RRULE:(.+)$/mu.exec(schedule ?? "")?.[1];
  if (!rule) return /^DTSTART/mu.test(schedule ?? "") ? "once" : undefined;
  const read = parseRRule(rule);
  if (!read.ok) return undefined;
  const words = describeRRule(read.rule);
  // Its hours are the automation's own; the next run is shown in the reader's.
  const elsewhere = read.rule.byHour.length > 0 && timeZone && timeZone !== Intl.DateTimeFormat().resolvedOptions().timeZone;
  return `${words[0]!.toLowerCase()}${words.slice(1)}${elsewhere ? ` (${timeZone})` : ""}`;
}

const plain = (value: string) => value.replace(/[\\`*_[\]<>#|~]/gu, "\\$&");

function automationLine(automation: ReplyAutomation): string {
  const words = scheduleWords(automation);
  const at = automation.nextRun ? new Date(automation.nextRun) : undefined;
  const next = at && !Number.isNaN(at.getTime()) ? at.toLocaleString(undefined, { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : undefined;
  if (!automation.enabled) return `Paused.${words ? ` Set to run ${plain(words)}.` : ""}`;
  return [words ? `Runs ${plain(words)}.` : "On.", next && `Next run: ${next}.`].filter(Boolean).join(" ");
}

const LIST_LIMIT = 10;

/** Automations the agent's own service runs, as quoted text any view of the reply can show. */
export function automationText(automations: readonly ReplyAutomation[], agent: string): string {
  const managed = `Managed by ${agent}, not Capsule. Ask ${agent} to change or stop ${automations.length === 1 ? "it" : "them"}.`;
  if (automations.length === 0) return `> **No automations**\n>\n> ${agent} has none set up.`;
  const shown = automations.slice(0, LIST_LIMIT).map((item) => `> **${plain(item.title)}**\n>\n> ${automationLine(item)}`);
  const more = automations.length - LIST_LIMIT;
  return [...shown, ...(more > 0 ? [`> And ${more} more.`] : []), `> ${managed}`].join("\n>\n");
}

const record = (value: unknown): Record<string, unknown> => value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
const KNOWN_LIMIT = 200;

/** What a tool returned as data. A hosted connector wraps it once more. */
export function structuredResult(result: unknown): Record<string, unknown> {
  const outer = record(record(result).structuredContent);
  return outer.structuredContent ? record(outer.structuredContent) : outer;
}

/** The automations an agent's tools reported, for the markers in its replies that only name them. */
export class ReportedAutomations {
  private readonly known = new Map<string, ReplyAutomation>();
  private listed = false;

  constructor(private readonly agent: string) {}

  note(tool: unknown, result: unknown): void {
    if (typeof tool !== "string" || !tool.startsWith("automations.")) return;
    const given = structuredResult(result);
    if (Array.isArray(given.automations)) this.listed = true;
    for (const value of [...(Array.isArray(given.automations) ? given.automations : []), given.automation]) {
      const automation = readReplyAutomation(value);
      if (automation && (this.known.has(automation.id) || this.known.size < KNOWN_LIMIT)) this.known.set(automation.id, automation);
    }
  }

  readonly show: MarkerText = (name, payload) => {
    if (name === "genui") {
      let asked: Record<string, unknown> = {};
      try { asked = record(JSON.parse(payload)); } catch { /* Said in plain words below. */ }
      const one = this.known.get(String(record(asked.display_automation).automation_id));
      if (one) return automationText([one], this.agent);
      if (asked.list_automations && (this.listed || this.known.size > 0)) return automationText([...this.known.values()], this.agent);
    }
    return plainMarker(name, payload);
  };
}
