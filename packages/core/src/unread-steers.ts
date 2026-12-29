import type { SteerReport } from "@capsule/acp";
import { readSteers } from "@capsule/claude";
import { record } from "@capsule/shared";

/** What a turn has not read, as it is kept for a crash: the messages, and where the agent would have saved that it read them. */
export function keepSteers({ unread, transcript }: SteerReport): string {
  return JSON.stringify({ texts: unread, ...(transcript ? { transcript } : {}) });
}

/** The messages of `kept` the agent never read. Read any later than its last report, a message is only in the agent's transcript. */
export function unreadSteers(kept: string): string[] {
  const saved: unknown = JSON.parse(kept);
  // An earlier Capsule kept the messages alone.
  const texts: unknown = Array.isArray(saved) ? saved : record(saved).texts;
  if (!Array.isArray(texts)) return [];
  const { projects, sessionId, ids } = record(record(saved).transcript);
  const known = Array.isArray(ids) && ids.length === texts.length && ids.every((id) => typeof id === "string" && id) ? ids as string[] : [];
  const read = typeof projects === "string" && typeof sessionId === "string" ? readSteers({ projects, sessionId, ids: known }) : new Set<string>();
  return texts.filter((text, index): text is string => typeof text === "string" && Boolean(text.trim()) && !read.has(known[index] ?? ""));
}
