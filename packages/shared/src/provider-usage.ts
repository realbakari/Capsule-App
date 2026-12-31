import { sanitizeUntrusted } from "./untrusted.js";
import { record } from "./values.js";

export interface ReportedQuotaWindow {
  usedPercent: number;
  resetsAtMs: number;
}

/** A provider observation, not transcript accounting or a live balance. */
export interface ProviderSubscriptionUsage {
  providerId: "muse" | "claude" | "codex";
  observedAtMs: number;
  tier?: string;
  /** The shorter allowance, and the weekly one. An agent may report either alone. */
  window?: ReportedQuotaWindow & { windowDurationMins: number };
  weekly?: ReportedQuotaWindow;
}

export interface ProviderUsageSource {
  sessionId: string;
  title: string;
  report: ProviderSubscriptionUsage;
}

export interface ProviderUsageSnapshot {
  /** From conversations that run now, newest first. Empty means none has reported; it never means zero usage. */
  reports: ProviderUsageSource[];
  /** The newest from each agent, kept after its conversation ends and after a restart. */
  latest: ProviderSubscriptionUsage[];
}

function validTimestamp(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 8.64e15;
}

function readWindow(value: unknown): ReportedQuotaWindow | undefined {
  const row = record(value);
  if (typeof row.usedPercent !== "number" || !Number.isSafeInteger(row.usedPercent) || row.usedPercent < 0 || !validTimestamp(row.resetsAtMs)) return undefined;
  return { usedPercent: row.usedPercent, resetsAtMs: row.resetsAtMs };
}

function readTier(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  // Strip terminal styling before the shared control/bidi sanitization.
  // eslint-disable-next-line no-control-regex
  const plain = value.slice(0, 512).replace(/\u001b\[[0-?]*[ -/]*[@-~]/g, "");
  return sanitizeUntrusted(plain, { singleLine: true, maxChars: 80 }).trim() || undefined;
}

const WEEK_MINS = 7 * 24 * 60;

/** Codex sends only what changed, so each report is laid over the one before. */
export function readCodexSubscriptionUsage(value: unknown, previous: ProviderSubscriptionUsage | undefined, observedAtMs: number): ProviderSubscriptionUsage | undefined {
  const row = record(value);
  // Other limits belong to one model, not to the account's plan.
  if (typeof row.limitId === "string" && row.limitId !== "codex") return undefined;
  const read: Pick<ProviderSubscriptionUsage, "window" | "weekly"> = {};
  for (const part of [row.secondary, row.primary].map(record)) {
    const quota = readWindow({ usedPercent: typeof part.usedPercent === "number" ? Math.round(part.usedPercent) : undefined, resetsAtMs: typeof part.resetsAt === "number" ? part.resetsAt * 1000 : undefined });
    const duration = part.windowDurationMins;
    if (!quota || typeof duration !== "number" || !Number.isSafeInteger(duration) || duration <= 0) continue;
    if (duration === WEEK_MINS) read.weekly = quota; else read.window = { ...quota, windowDurationMins: duration };
  }
  if (!read.window && !read.weekly) return undefined;
  const tier = readTier(row.planType);
  return { ...previous, providerId: "codex", observedAtMs, ...(tier ? { tier } : {}), ...read };
}

/** Claude reports one allowance at a time, as a share from 0 to 1. A refusal is a full one, whatever share it names. */
export function readClaudeSubscriptionUsage(value: unknown, previous: ProviderSubscriptionUsage | undefined, observedAtMs: number): ProviderSubscriptionUsage | undefined {
  const row = record(value);
  if (row.rateLimitType !== "five_hour" && row.rateLimitType !== "seven_day") return undefined;
  const share = typeof row.utilization === "number" ? Math.round(row.utilization * 100) : undefined;
  const quota = readWindow({ usedPercent: row.status === "rejected" ? Math.max(100, share ?? 0) : share, resetsAtMs: typeof row.resetsAt === "number" ? row.resetsAt * 1000 : undefined });
  if (!quota) return undefined;
  return { ...previous, providerId: "claude", observedAtMs, ...(row.rateLimitType === "seven_day" ? { weekly: quota } : { window: { ...quota, windowDurationMins: 300 } }) };
}

/** Claude's answer when asked for its plan's use: both allowances at once, as percentages. One with no reset has not begun. */
export function readClaudePlanUsage(value: unknown, observedAtMs: number): ProviderSubscriptionUsage | undefined {
  const row = record(value), limits = record(row.rate_limits), tier = readTier(row.subscription_type);
  const [window, weekly] = [limits.five_hour, limits.seven_day].map(record).map(({ utilization, resets_at }) => readWindow({
    usedPercent: typeof utilization === "number" ? Math.round(utilization) : undefined, resetsAtMs: typeof resets_at === "string" ? Date.parse(resets_at) : undefined }));
  if (!window && !weekly) return undefined;
  return { providerId: "claude", observedAtMs, ...(tier ? { tier } : {}), ...(window ? { window: { ...window, windowDurationMins: 300 } } : {}), ...(weekly ? { weekly } : {}) };
}

/** A report Capsule wrote to its own file, read back as unchecked as any other. */
export function readSavedSubscriptionUsage(value: unknown): ProviderSubscriptionUsage | undefined {
  const row = record(value), window = readWindow(row.window), weekly = readWindow(row.weekly), tier = readTier(row.tier);
  const windowDurationMins = record(row.window).windowDurationMins;
  if ((row.providerId !== "claude" && row.providerId !== "codex" && row.providerId !== "muse") || !validTimestamp(row.observedAtMs) || (!window && !weekly)) return undefined;
  if (window && (typeof windowDurationMins !== "number" || !Number.isSafeInteger(windowDurationMins) || windowDurationMins <= 0)) return undefined;
  return { providerId: row.providerId, observedAtMs: row.observedAtMs, ...(tier ? { tier } : {}),
    ...(window ? { window: { ...window, windowDurationMins: windowDurationMins as number } } : {}), ...(weekly ? { weekly } : {}) };
}

/** When an account that is out of allowance has some again. Nothing when no reported window is full. */
export function limitResetsAt(report: ProviderSubscriptionUsage | undefined, nowMs: number): number | undefined {
  const full = [report?.window, report?.weekly].flatMap((quota) => quota && quota.usedPercent >= 100 && quota.resetsAtMs > nowMs ? [quota.resetsAtMs] : []);
  return full.length ? Math.max(...full) : undefined;
}

/** Only the native adapter identifies the provider; untrusted payloads cannot. */
export function readMuseSubscriptionUsage(value: unknown): ProviderSubscriptionUsage | undefined {
  const row = record(value);
  const window = readWindow(row.window);
  const weekly = readWindow(row.weekly);
  const duration = record(row.window).windowDurationMins;
  if (!window || !weekly || !validTimestamp(row.observedAtMs) || typeof duration !== "number"
    || !Number.isSafeInteger(duration) || duration <= 0) return undefined;
  const tier = readTier(row.tier);
  if (!tier) return undefined;
  return { providerId: "muse", observedAtMs: row.observedAtMs, tier,
    window: { ...window, windowDurationMins: duration }, weekly };
}
