/** What a line in Capsule's own log is about. */
export const LOG_AREAS = { app: "Capsule", turn: "Turn", agent: "Agent", approval: "Approval", git: "Git", gateway: "Gateway", update: "Update", device: "Device", window: "Window" } as const;
export type LogArea = keyof typeof LOG_AREAS;
export type LogLevel = "info" | "warn" | "error";

/** Something worth writing down: a short sentence, and why if there is a reason. */
export interface LogNote {
  text: string;
  detail?: string;
  /** Left out, a sentence that says something could not be done is a warning. */
  level?: LogLevel;
  area?: LogArea;
  sessionId?: string;
}
export interface LogEntry extends LogNote { at: string; level: LogLevel; area: LogArea }

const TROUBLE = /^(?:could not|cannot|unable to)\b|\b(?:failed|unavailable|not available|refus\w+)\b/iu;
const oneLine = (text: string) => text.replace(/\s+/gu, " ").trim();

export function logEntry(note: LogNote, at: string): LogEntry {
  const { sessionId } = note;
  let text = oneLine(note.text), detail = note.detail && oneLine(note.detail);
  const trouble = TROUBLE.test(text);
  const colon = trouble && !detail ? text.indexOf(": ") : -1;
  if (colon > 0) { detail = text.slice(colon + 2); text = text.slice(0, colon); }
  detail = detail?.replace(/^(?:Error: )+/u, "");
  return { at, level: note.level ?? (trouble ? "warn" : "info"), area: note.area ?? "app", text,
    ...(detail ? { detail } : {}), ...(sessionId && /^[\w-]{1,64}$/u.test(sessionId) ? { sessionId } : {}) };
}

/** One line for the file, in columns a person can read: when, how bad, what about, what happened, which conversation, why. */
export function formatLogEntry({ at, level, area, text, detail, sessionId }: LogEntry): string {
  return [at, level.padEnd(5), area.padEnd(8), text, ...(sessionId ? [`[${sessionId}]`] : []), ...(detail ? [`| ${detail}`] : [])].join("  ");
}

export function parseLogEntry(line: string): LogEntry | undefined {
  const at = /^\d{4}-\d\d-\d\dT[\d:.]+Z/u.exec(line)?.[0];
  if (!at) return undefined;
  const [level = "", area = "", text = "", ...rest] = line.slice(at.length).trim().split(/\s{2,}/u);
  // Written before lines had columns.
  if (!/^(?:info|warn|error)$/u.test(level) || !Object.hasOwn(LOG_AREAS, area)) return logEntry({ text: line.slice(at.length) }, at);
  return { at, level: level as LogLevel, area: area as LogArea, text,
    ...(rest[0]?.startsWith("[") ? { sessionId: rest[0].slice(1, -1) } : {}),
    ...(rest.at(-1)?.startsWith("| ") ? { detail: rest.at(-1)!.slice(2) } : {}) };
}

/** The newest first, with the same thing said again and again counted instead of listed. */
export function logRows(entries: readonly LogEntry[]): Array<LogEntry & { times: number }> {
  const rows: Array<LogEntry & { times: number }> = [];
  for (const entry of [...entries].reverse()) {
    const last = rows.at(-1);
    if (last && last.text === entry.text && last.detail === entry.detail && last.area === entry.area && last.sessionId === entry.sessionId) last.times++;
    else rows.push({ ...entry, times: 1 });
  }
  return rows;
}
