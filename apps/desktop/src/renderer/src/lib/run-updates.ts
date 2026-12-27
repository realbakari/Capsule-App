import type { ChatMessage, Run, RunEvent } from "@capsule/shared";
import { boundRunEvents, compactRunEvent, localTimings } from "@capsule/shared";

/** Snapshots and the live channel overlap; IDs, not arrival timing, deduplicate them. */
export function mergeRuns(snapshot: Run[], live: Run[]): Run[] {
  const merged = new Map(snapshot.map((run) => [run.id, run]));
  for (const run of live) {
    const existing = merged.get(run.id);
    if (!existing || run.updatedAt >= existing.updatedAt) merged.set(run.id, run);
  }
  return [...merged.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id)).slice(0, 1000);
}

export function mergeRunEvents(snapshot: RunEvent[], live: RunEvent[], runId: string): RunEvent[] {
  const merged = new Map<string, RunEvent>();
  // The mark sits on the first event shown, and an unmarked copy of that event may replace it here.
  let earlier = false;
  for (const event of [...snapshot, ...live]) if (event.runId === runId) {
    merged.set(event.id, event);
    earlier ||= Boolean(event.data?.earlierEvents);
  }
  return boundRunEvents([...merged.values()].map(compactRunEvent).sort((a, b) => a.timestamp.localeCompare(b.timestamp)), earlier);
}

/** A newest-page refresh must not discard older pages or frames received during the read. */
export function mergeMessagePage(current: ChatMessage[], page: ChatMessage[]): ChatMessage[] {
  const merged = new Map(current.filter((item) => !item.id.startsWith("local-") || !page.some(
    (saved) => saved.role === item.role && saved.content === item.content,
  )).map((item) => [item.id, item]));
  for (const message of page) merged.delete(message.id);
  /*
   * Two messages can share a millisecond, and only the page knows which was
   * written first: the sort keeps the order they are given here. One that is
   * not on the page is older than all of it or newer than all of it.
   */
  const rest = [...merged.values()], first = page[0]?.createdAt ?? "", last = page.at(-1)?.createdAt ?? "";
  const older = rest.filter((item) => item.createdAt <= first && item.createdAt !== last);
  return [...older, ...page, ...rest.filter((item) => !older.includes(item))].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

/**
 * What may stay beside a newest page. After a long disconnection the page can
 * begin after everything held, with a stretch between them that nobody read.
 * Then only what is as new as the page stays, and scrolling up reads the rest.
 */
export function keptBesidePage<T extends { id: string }>(current: T[], page: { items: readonly T[]; hasMore: boolean }, held: ReadonlySet<string>, time: (item: T) => string): T[] {
  const first = page.items[0];
  if (!page.hasMore || !first || page.items.some((item) => held.has(item.id))) return current;
  return current.filter((item) => time(item) >= time(first));
}

/** Flush on a short cadence, or early for a large burst. Never drop terminal frames. */
export function batchRunFrames(consume: (frames: Array<Run | RunEvent>) => void, delay = 50) {
  let frames: Array<Run | RunEvent> = [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  const flush = () => {
    clearTimeout(timer); timer = undefined;
    const batch = frames; frames = [];
    if (batch.length) {
      const end = localTimings.start("events.renderer");
      try { consume(batch); end(); } catch (error) { end(true); throw error; }
    }
  };
  return {
    push(frame: Run | RunEvent) {
      frames.push(frame);
      if (frames.length >= 128 || ("status" in frame && Boolean(frame.completedAt))) flush();
      else timer ??= setTimeout(flush, delay);
    },
    dispose() { clearTimeout(timer); frames = []; },
  };
}
