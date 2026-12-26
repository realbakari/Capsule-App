/**
 * A turn that stopped because the provider is out of allowance. A failure is
 * only words, so this reads the ones the agent used and, when they name a
 * time, when the limit lifts. `withResetTime` adds the time an agent reported
 * beside words that name none.
 */

export interface UsageLimit {
  limited: boolean;
  /** When the provider said the allowance returns, if it said. */
  resetsAt?: Date;
}

// "quota" alone also matched errors like "Disk quota exceeded", which are not a provider limit.
// Nor is a limit on the work itself: its context, time, memory or size.
const LIMIT = /rate limit|usage limit|session limit|(?:hit|reached) your (?:[\w-]+ ){0,3}(?<!\b(?:context(?: window| length)?|time|memory|size) )limit|(?<!disk )quota|too many requests|(?<!\b(?:context(?: window| length)?|time|memory|size) )limit (?:reached|exceeded)|out of (?:credits|budget)/i;

const UNIT_MS: Record<string, number> = { second: 1_000, sec: 1_000, s: 1_000, minute: 60_000, min: 60_000, m: 60_000, hour: 3_600_000, hr: 3_600_000, h: 3_600_000, day: 86_400_000, d: 86_400_000 };
/** Longest spelling first, or "h" would win over "hours" and drop the rest. */
const UNIT = "seconds?|secs?|s|minutes?|mins?|m|hours?|hrs?|h|days?|d";

function unitMs(raw: string | undefined): number {
  const unit = (raw ?? "s").toLowerCase();
  return UNIT_MS[unit] ?? UNIT_MS[unit.replace(/s$/, "")] ?? 1_000;
}

function relative(text: string, now: Date): Date | undefined {
  const match = new RegExp(`(?:try again|retry|resets?|available|back)\\s+(?:again\\s+)?(?:in|after)\\s+((?:\\d+\\s*(?:${UNIT})\\b,?\\s*(?:and\\s+)?)+)`, "i").exec(text)
    ?? /retry-after:?\s*(\d+)\s*(?:s|seconds?)?/i.exec(text);
  if (!match) return undefined;
  let total = 0;
  for (const part of match[1]!.matchAll(new RegExp(`(\\d+)\\s*(${UNIT})?\\b`, "gi"))) {
    total += Number(part[1]) * unitMs(part[2]);
  }
  return total > 0 ? new Date(now.getTime() + total) : undefined;
}

function absolute(text: string, now: Date): Date | undefined {
  const iso = /(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?)/.exec(text);
  if (iso) {
    const date = new Date(iso[1]!);
    if (!Number.isNaN(date.getTime()) && date.getTime() > now.getTime()) return date;
  }
  return clockTime(text, now);
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const DAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const MONTH = "(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";
const WEEKDAY = "(?:sun(?:day)?|mon(?:day)?|tue(?:s(?:day)?)?|wed(?:nesday)?|thu(?:rs?(?:day)?)?|fri(?:day)?|sat(?:urday)?)";
const DAY_OF_MONTH = "\\d{1,2}(?:st|nd|rd|th)?";
const DATE = `(?:${WEEKDAY},?\\s+)?(?:${MONTH}\\.?\\s+${DAY_OF_MONTH}|${DAY_OF_MONTH}\\s+${MONTH})\\b(?:,?\\s+\\d{4}\\b)?|${WEEKDAY}\\b|today\\b|tomorrow\\b`;
/** Whole words only, and a time must carry minutes or am/pm: "chat 4 times", "fallback 2" and "at 3" are not clock times. */
const CLOCK = new RegExp(
  "\\b(?:resets?|refresh(?:es)?|renews?|lifts?|available|back|until|again|retry|continue|resumes?)\\s+(?:(?:on|at|after)\\s+)?"
  + `(?:(?<before>${DATE}),?\\s+(?:at\\s+)?)?`
  + "(?<hour>\\d{1,2})(?::(?<minute>\\d{2})(?::\\d{2})?)?(?:\\s*(?<half>[ap])\\.?m\\b\\.?)?(?![\\d:])"
  + `(?:,?\\s+(?:on\\s+)?(?<after>${DATE}))?`, "gi");
const REGION = /^\s*\(?\s*([A-Za-z_]+(?:\/[A-Za-z0-9_+-]+)+)\s*\)?/;
const UTC = /^\s*\(?\s*(?:UTC|GMT|Z)\b(?!\s*[+-]\s*\d)\s*\)?/i;
/** Beside a time these change what it means, and Capsule cannot place them: "3pm PST", "3pm +02:00", "3pm Pacific time". */
const OTHER_ZONE = /^\s*\(?\s*(?:[A-Z]{2,5}\b|(?:UTC|GMT)?\s*[+-]\s*\d|(?!local\b|your\b)[A-Za-z]+\s+(?:[A-Za-z]+\s+)?time\b)/;
/** Day and zone words left over once the times are read. One of these means a time was only partly understood. */
const UNREAD = new RegExp(
  `\\b(?:${MONTH}\\.?\\s+\\d|\\d{1,2}(?:st|nd|rd|th)?\\s+(?:of\\s+)?${MONTH}\\b|${WEEKDAY}\\b|today\\b|tomorrow\\b|next\\s+\\w`
  + "|\\d{4}-\\d{2}-\\d{2}|\\d{1,2}\\/\\d{1,2}|\\d+\\s+(?:days?|weeks?)\\b|(?:UTC|GMT)\\b|time\\s?zone)", "i");
/** No allowance runs longer than a couple of months, so a date without a year further off than this is an old one. */
const FARTHEST_MS = 62 * 86_400_000;

interface Wall { year: number; month: number; day: number; hour: number; minute: number }

/** The clock and calendar in `zone`, or on this computer. */
function wallIn(at: Date, zone: string | undefined): Wall {
  if (!zone) return { year: at.getFullYear(), month: at.getMonth(), day: at.getDate(), hour: at.getHours(), minute: at.getMinutes() };
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: zone, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric" }).formatToParts(at);
  const part = (type: string) => Number(parts.find((item) => item.type === type)!.value);
  return { year: part("year"), month: part("month") - 1, day: part("day"), hour: part("hour"), minute: part("minute") };
}

const asUtc = (wall: Wall) => Date.UTC(wall.year, wall.month, wall.day, wall.hour, wall.minute);

/** When a clock in `zone` shows `wall`. Nothing when it never does; the later moment when it does twice. */
function instant(wall: Wall, zone: string | undefined): Date | undefined {
  const wanted = asUtc(wall);
  const candidates = [-86_400_000, 86_400_000].map((shift) => {
    const near = new Date(wanted + shift);
    return new Date(wanted - (asUtc(wallIn(near, zone)) - Math.floor(near.getTime() / 60_000) * 60_000));
  }).filter((date) => asUtc(wallIn(date, zone)) === wanted);
  return candidates.sort((a, b) => b.getTime() - a.getTime())[0];
}

function onDate(date: string | undefined, time: { hour: number; minute: number }, zone: string | undefined, now: Date): Date | undefined {
  const today = wallIn(now, zone);
  const inDays = (days: number) => {
    const day = new Date(Date.UTC(today.year, today.month, today.day + days));
    return instant({ year: day.getUTCFullYear(), month: day.getUTCMonth(), day: day.getUTCDate(), ...time }, zone);
  };
  const ahead = (at: Date | undefined) => at && at.getTime() > now.getTime() ? at : undefined;
  const word = date?.toLowerCase();
  // A clock time already behind us means tomorrow, unless it was said to be today's.
  if (!word) return ahead(inDays(0)) ?? inDays(1);
  if (word === "today") return ahead(inDays(0));
  if (word === "tomorrow") return inDays(1);
  const month = MONTHS.indexOf(new RegExp(`\\b${MONTH}\\b`).exec(word)?.[0].slice(0, 3) ?? "");
  if (month === -1) {
    const days = (DAYS.indexOf(word.slice(0, 3)) - new Date(Date.UTC(today.year, today.month, today.day)).getUTCDay() + 7) % 7;
    return ahead(inDays(days)) ?? inDays(days + 7);
  }
  const day = Number(/\b\d{1,2}(?!\d)/.exec(word)![0]);
  const year = /\b\d{4}\b/.exec(word)?.[0];
  const inYear = (value: number) => {
    // 30 February rolls into March, which is not what was said.
    const real = new Date(Date.UTC(value, month, day)).getUTCDate() === day;
    return real ? ahead(instant({ year: value, month, day, ...time }, zone)) : undefined;
  };
  if (year) return inYear(Number(year));
  const at = inYear(today.year) ?? inYear(today.year + 1);
  return at && at.getTime() - now.getTime() <= FARTHEST_MS ? at : undefined;
}

/**
 * The one moment the text's clock times name. A date, weekday or time zone that
 * cannot be read makes the time a guess, and a resend is scheduled from it, so
 * the answer is then nothing.
 */
function clockTime(text: string, now: Date): Date | undefined {
  let rest = text;
  let found: Date | undefined;
  for (const match of text.matchAll(CLOCK)) {
    const { before, after, hour, minute, half } = match.groups!;
    if (!minute && !half) continue;
    const tail = text.slice(match.index + match[0].length);
    const region = REGION.exec(tail);
    const utc = region ? null : UTC.exec(tail);
    if ((!region && !utc && OTHER_ZONE.test(tail)) || (before && after)) return undefined;
    let hours = Number(hour);
    const minutes = Number(minute ?? "0");
    if (half) {
      if (hours < 1 || hours > 12) return undefined;
      hours = (hours % 12) + (half.toLowerCase() === "p" ? 12 : 0);
    }
    if (hours > 23 || minutes > 59) return undefined;
    let at: Date | undefined;
    try {
      at = onDate(before ?? after, { hour: hours, minute: minutes }, region?.[1] ?? (utc ? "UTC" : undefined), now);
    } catch {
      return undefined; // Not a time zone this computer knows.
    }
    if (!at || (found && found.getTime() !== at.getTime())) return undefined;
    found = at;
    rest = rest.replace(match[0] + (region ?? utc ?? [""])[0], " ");
  }
  return found && !UNREAD.test(rest) ? found : undefined;
}

export function detectUsageLimit(error: string | undefined, now = new Date()): UsageLimit {
  const text = (error ?? "").trim();
  if (!text || !LIMIT.test(text)) return { limited: false };
  const resetsAt = relative(text, now) ?? absolute(text, now);
  return resetsAt ? { limited: true, resetsAt } : { limited: true };
}

/** A limit's failure with the reset time the agent reported, when its own words name none. */
export function withResetTime(error: string, resetsAtMs: number | undefined, now = new Date()): string {
  const limit = detectUsageLimit(error, now);
  if (!limit.limited || limit.resetsAt || resetsAtMs === undefined || resetsAtMs <= now.getTime()) return error;
  const at = new Date(resetsAtMs);
  // Always these words, whatever this computer's language: they are read back to schedule a resend.
  const date = at.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
  const time = at.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }).replace(/\s/gu, " ");
  return `${error.trim().replace(/\.$/u, "")}. Resets on ${date} at ${time}.`;
}

export function formatResetTime(at: Date, now = new Date()): string {
  const sameDay = at.toDateString() === now.toDateString();
  const time = at.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  if (sameDay) return time;
  // Within the week a weekday is enough; past it the same name would mean a nearer day.
  const day = at.getTime() - now.getTime() < 6 * 86_400_000 ? { weekday: "short" as const } : { weekday: "short" as const, month: "short" as const, day: "numeric" as const };
  return `${at.toLocaleDateString(undefined, day)} ${time}`;
}
