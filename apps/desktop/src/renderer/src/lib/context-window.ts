/**
 * Context-window usage, read from the activity Capsule already receives:
 * structured `usage.context` events, or a text line in an ACP status frame
 * like "usage updated: 87690/200000".
 */

import { readReportedContextUsage, type RunEvent } from "@capsule/shared";

export interface ContextUsage {
  used: number;
  limit: number;
  /** 0–1. Clamped, because a provider may report over its own limit. */
  fraction: number;
}

/** Structured reports are snapshots, never token deltas to add together. */
export function contextUsageFromEvents(events: readonly RunEvent[]): ContextUsage | undefined {
  for (let index = events.length - 1; index >= 0; index--) {
    const event = events[index]!;
    if (event.type === "usage.context") {
      const report = readReportedContextUsage(event.data?.context);
      if (report) return { used: report.used, limit: report.size, fraction: Math.min(1, report.used / report.size) };
    }
    const legacy = parseContextUsage(event.message);
    if (legacy) return legacy;
  }
  return undefined;
}

// Tolerant of spacing and an optional colon, since the wording is the
// harness's and not a contract we control.
const USAGE = /usage\s+updated:?\s*(\d[\d,_]*)\s*\/\s*(\d[\d,_]*)/i;

function digits(value: string): number {
  return Number(value.replaceAll(",", "").replaceAll("_", ""));
}

export function parseContextUsage(text: string | undefined): ContextUsage | undefined {
  if (!text) return undefined;
  const match = USAGE.exec(text);
  if (!match?.[1] || !match[2]) return undefined;
  const used = digits(match[1]);
  const limit = digits(match[2]);
  // A zero or missing limit is a ratio nobody can render.
  if (!Number.isFinite(used) || !Number.isFinite(limit) || limit <= 0) return undefined;
  return { used, limit, fraction: Math.min(1, Math.max(0, used / limit)) };
}

/** Compact "24k / 200k" for the meter's label. */
export function formatTokens(value: number): string {
  // From here thousands would round up to "1000k".
  if (value >= 999_500) return `${(value / 1_000_000).toFixed(1)}M`;
  if (value >= 1_000) return `${Math.round(value / 1_000)}k`;
  return String(value);
}

/**
 * Warn only when it is actionable. A meter that turns red at half full trains
 * people to ignore it.
 */
export function contextTone(fraction: number): "normal" | "warn" | "critical" {
  if (fraction >= 0.9) return "critical";
  if (fraction >= 0.75) return "warn";
  return "normal";
}
