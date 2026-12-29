/**
 * Context-window usage, read from the activity Capsule already receives:
 * structured `usage.context` events, or a text line in an ACP status frame
 * like "usage updated: 87690/200000".
 */

import { readReportedContextUsage, type Run, type RunEvent, type Session } from "@capsule/shared";

export interface ContextUsage {
  used: number;
  limit: number;
  /** 0–1. Clamped, because a provider may report over its own limit. */
  fraction: number;
}

/**
 * The newest reading, if it is `agentId`'s own. Structured reports are
 * snapshots, never token deltas to add together. Another agent's reading ends
 * the search: whoever comes after it starts a session of its own, so an older
 * reading no longer holds either.
 */
export function contextUsageFromEvents(events: readonly RunEvent[], agentId?: string, runs: readonly Pick<Run, "id" | "agentId">[] = []): ContextUsage | undefined {
  for (let index = events.length - 1; index >= 0; index--) {
    const event = events[index]!;
    const usage = readUsage(event);
    if (!usage) continue;
    // Events saved before the agent was named in them belong to their turn's agent.
    const reader = typeof event.data?.harnessId === "string" ? event.data.harnessId : runs.find((run) => run.id === event.runId)?.agentId;
    return agentId && reader && reader !== agentId ? undefined : usage;
  }
  return undefined;
}

/**
 * What an imported session held when it was imported, for as long as that is
 * still so: the agent's own session is the one to continue, and no turn has
 * ended here. A turn that ends reports for itself, or leaves it unknown.
 */
export function importedContextUsage(session: Session | undefined, agentId: string | undefined, runs: readonly Pick<Run, "sessionId" | "status">[]): ContextUsage | undefined {
  const origin = session?.origin;
  if (origin?.kind !== "import" || origin.agent !== agentId || session?.directSession?.sessionId !== origin.nativeSessionId) return undefined;
  if (runs.some((run) => run.sessionId === session.id && run.status === "completed")) return undefined;
  return fromReport(readReportedContextUsage(origin.context));
}

function fromReport(report: ReturnType<typeof readReportedContextUsage>): ContextUsage | undefined {
  return report && { used: report.used, limit: report.size, fraction: Math.min(1, report.used / report.size) };
}

function readUsage(event: RunEvent): ContextUsage | undefined {
  const report = event.type === "usage.context" ? readReportedContextUsage(event.data?.context) : undefined;
  return fromReport(report) ?? parseContextUsage(event.message);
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
