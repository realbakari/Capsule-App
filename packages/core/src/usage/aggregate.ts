import { dayKey, type UsageBucket, type UsageSummary } from "@capsule/shared";
import {
  addTotals,
  dedupe,
  EMPTY_TOTALS,
  totalTokens,
  type UsageRecord,
} from "./transcripts.js";

function group(records: UsageRecord[], keyOf: (record: UsageRecord) => string): UsageBucket[] {
  const buckets = new Map<string, UsageBucket>();
  for (const record of records) {
    const key = keyOf(record);
    const bucket = buckets.get(key) ?? { key, totals: EMPTY_TOTALS, requests: 0 };
    bucket.totals = addTotals(bucket.totals, record.totals);
    bucket.requests += 1;
    buckets.set(key, bucket);
  }
  return [...buckets.values()];
}

/** Which project a transcript's folder belongs to, or "" for none. */
export type ProjectOfFolder = (cwd: string | undefined) => string;

const bySize = (a: UsageBucket, b: UsageBucket) => totalTokens(b.totals) - totalTokens(a.totals);

/**
 * Totals and groups for the usage view. De-duplicates first: grouping raw
 * records would count Claude's repeated lines once per group, which is the
 * same overcount in a shape that is harder to notice.
 */
export function summarise(input: Iterable<UsageRecord>, since?: number, projectOf?: ProjectOfFolder): UsageSummary {
  const records = dedupe(input).filter((record) => (since ? record.at >= since : true));

  let from: number | undefined;
  let to: number | undefined;
  for (const { at } of records) if (at > 0) {
    from = from === undefined ? at : Math.min(from, at);
    to = to === undefined ? at : Math.max(to, at);
  }
  return {
    totals: records.reduce((acc, record) => addTotals(acc, record.totals), EMPTY_TOTALS),
    requests: records.length,
    sessions: new Set(records.map((record) => `${record.provider}:${record.sessionId}`)).size,
    // Days ascend so a chart reads left to right; the others lead with the
    // largest, which is the question being asked of them.
    byDay: group(records, (record) => dayKey(record.at)).sort((a, b) => a.key.localeCompare(b.key)),
    byProvider: group(records, (record) => record.provider).sort(bySize),
    byModel: group(records, (record) => record.model).sort(bySize),
    ...(projectOf ? { byProject: group(records, (record) => projectOf(record.cwd)).sort(bySize) } : {}),
    from,
    to,
  };
}

/**
 * The project whose folder holds `cwd`, by the deepest matching folder, so a
 * worktree inside one project's tree belongs to the conversation's project
 * rather than to whichever folder contains it.
 */
export function projectOfFolders(folders: ReadonlyArray<{ folder: string; projectId: string }>): ProjectOfFolder {
  const known = folders
    .filter((entry) => entry.folder)
    .map((entry) => ({ prefix: entry.folder.replace(/\/+$/u, ""), projectId: entry.projectId }))
    .sort((a, b) => b.prefix.length - a.prefix.length);
  return (cwd) => {
    if (!cwd) return "";
    return known.find(({ prefix }) => cwd === prefix || cwd.startsWith(`${prefix}/`))?.projectId ?? "";
  };
}

/** Epoch ms for "n days ago, from the start of that day". */
export function sinceDaysAgo(days: number, now = Date.now()): number {
  const date = new Date(now);
  date.setHours(0, 0, 0, 0);
  date.setDate(date.getDate() - (days - 1));
  return date.getTime();
}
