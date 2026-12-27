import { useEffect, useMemo, useRef, useState } from "react";
import { ENDED_RUN_STATUSES, boundRunEvents, type Run, type RunEvent, type RunEventCursor, type RunEventPage } from "@capsule/shared";
import { formatUserError } from "./errors";

/** Turns whose steps are kept at once. Opening one more lets the oldest go; opening that again reads it again. */
const MAX_TURNS = 24;
/** Of those, how many keep the earlier steps someone asked for, which have no bound of their own. */
const MAX_WHOLE_TURNS = 4;

/** The steps of a turn that is not the latest: not read yet, being read, or not readable. */
export interface UnreadSteps { state: "unread" | "loading" | "error"; detail?: string; load: () => void }

/** Sets `key` and forgets the oldest entries past the limit. */
export function keepNewest<T>(map: Map<string, T>, key: string, value: T, limit = MAX_TURNS): void {
  map.delete(key);
  map.set(key, value);
  while (map.size > limit) map.delete(map.keys().next().value!);
}

/** A turn's steps with the older ones in front. Only the first event says whether there are more. */
export function withEarlier(older: readonly RunEvent[], more: boolean, recent: readonly RunEvent[]): RunEvent[] {
  const plain = (event: RunEvent): RunEvent => {
    if (!event.data?.earlierEvents) return event;
    const { earlierEvents: _marker, ...data } = event.data;
    return { ...event, data };
  };
  const events = [...older, ...recent].map(plain);
  if (more && events[0]) events[0] = { ...events[0], data: { ...events[0].data, earlierEvents: true } };
  return events;
}

/**
 * What the agent did in each turn. The workspace holds only the latest turn's
 * events; those are kept here when the next turn begins, and an older turn's
 * are read the first time its work is opened.
 */
export function useTurnEvents(sessionId: string | undefined, live: RunEvent[], read: (runId: string, before?: RunEventCursor) => Promise<RunEventPage>) {
  const owner = useRef(sessionId);
  const kept = useRef(new Map<string, RunEvent[]>());
  /* Pages read past what a turn keeps, for one whose first steps were asked for. */
  const older = useRef(new Map<string, { events: RunEvent[]; more: boolean }>());
  const [version, setVersion] = useState(0);
  const [reads, setReads] = useState<ReadonlyMap<string, { state: "loading" | "error"; detail?: string }>>(new Map());
  if (owner.current !== sessionId) { owner.current = sessionId; kept.current = new Map(); older.current = new Map(); }
  useEffect(() => { setReads(new Map()); }, [sessionId]);
  useEffect(() => { if (live[0]) keepNewest(kept.current, live[0].runId, live); }, [live]);
  const byRun = useMemo(() => {
    const all = new Map(kept.current);
    if (live[0]) all.set(live[0].runId, live);
    for (const [runId, { events, more }] of older.current) { const recent = all.get(runId); if (recent) all.set(runId, withEarlier(events, more, recent)); }
    return all;
    // `version` and `sessionId` stand for changes inside `kept`.
  }, [live, version, sessionId]);
  const reading = (runId: string, work: () => Promise<void>) => {
    if (reads.get(runId)?.state === "loading") return;
    const mark = (value?: { state: "loading" | "error"; detail?: string }) => {
      if (owner.current !== sessionId) return;
      setReads((current) => { const next = new Map(current); if (value) next.set(runId, value); else next.delete(runId); return next; });
    };
    mark({ state: "loading" });
    void work().then(() => { setVersion((current) => current + 1); mark(); }, (error: unknown) => mark({ state: "error", detail: formatUserError(error) }));
  };
  const load = (runId: string) => reading(runId, async () => {
    const page = await read(runId);
    if (owner.current === sessionId) keepNewest(kept.current, runId, boundRunEvents(page.events, page.hasMore));
  });
  const loadEarlier = (runId: string) => reading(runId, async () => {
    const events = byRun.get(runId) ?? [];
    const first = events[0];
    // Everything may be here already, only past the number of steps a turn lists.
    const page = first?.data?.earlierEvents ? await read(runId, { timestamp: first.timestamp, id: first.id }) : { events: [], hasMore: false };
    if (owner.current === sessionId) keepNewest(older.current, runId, { events: [...page.events, ...(older.current.get(runId)?.events ?? [])], more: page.hasMore }, MAX_WHOLE_TURNS);
  });
  /** Set while a settled turn's steps are not here, so the turn can offer to read them. */
  const unread = (run: Pick<Run, "id" | "completedAt">, latest: string | undefined): UnreadSteps | undefined =>
    byRun.has(run.id) || run.id === latest ? undefined
      : { state: reads.get(run.id)?.state ?? "unread", detail: reads.get(run.id)?.detail, load: () => load(run.id) };
  /** For a settled turn that lists only its latest steps. */
  const earlier = (run: Pick<Run, "id" | "status">): UnreadSteps | undefined => !ENDED_RUN_STATUSES.has(run.status) || !byRun.has(run.id) ? undefined
    : { state: reads.get(run.id)?.state ?? "unread", detail: reads.get(run.id)?.detail, load: () => loadEarlier(run.id) };
  /** Whether the person asked for all of it, so nothing here is left out for length. */
  const asked = (runId: string) => older.current.has(runId);
  return { byRun, unread, earlier, asked };
}
