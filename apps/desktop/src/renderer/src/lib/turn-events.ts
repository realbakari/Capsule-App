import { useEffect, useMemo, useRef, useState } from "react";
import { boundRunEvents, type Run, type RunEvent, type RunEventPage } from "@capsule/shared";
import { formatUserError } from "./errors";

/** Turns whose steps are kept at once. Opening one more lets the oldest go; opening that again reads it again. */
const MAX_TURNS = 24;

/** The steps of a turn that is not the latest: not read yet, being read, or not readable. */
export interface UnreadSteps { state: "unread" | "loading" | "error"; detail?: string; load: () => void }

/** Sets `key` and forgets the oldest entries past the limit. */
export function keepNewest<T>(map: Map<string, T>, key: string, value: T, limit = MAX_TURNS): void {
  map.delete(key);
  map.set(key, value);
  while (map.size > limit) map.delete(map.keys().next().value!);
}

/**
 * What the agent did in each turn. The workspace holds only the latest turn's
 * events; those are kept here when the next turn begins, and an older turn's
 * are read the first time its work is opened.
 */
export function useTurnEvents(sessionId: string | undefined, live: RunEvent[], read: (runId: string) => Promise<RunEventPage>) {
  const owner = useRef(sessionId);
  const kept = useRef(new Map<string, RunEvent[]>());
  const [version, setVersion] = useState(0);
  const [reads, setReads] = useState<ReadonlyMap<string, { state: "loading" | "error"; detail?: string }>>(new Map());
  if (owner.current !== sessionId) { owner.current = sessionId; kept.current = new Map(); }
  useEffect(() => { setReads(new Map()); }, [sessionId]);
  useEffect(() => { if (live[0]) keepNewest(kept.current, live[0].runId, live); }, [live]);
  const byRun = useMemo(() => {
    const all = new Map(kept.current);
    if (live[0]) all.set(live[0].runId, live);
    return all;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [live, version, sessionId]);
  const load = (runId: string) => {
    if (reads.get(runId)?.state === "loading") return;
    const mark = (value?: { state: "loading" | "error"; detail?: string }) => {
      if (owner.current !== sessionId) return;
      setReads((current) => { const next = new Map(current); if (value) next.set(runId, value); else next.delete(runId); return next; });
    };
    mark({ state: "loading" });
    void read(runId).then((page) => {
      if (owner.current !== sessionId) return;
      keepNewest(kept.current, runId, boundRunEvents(page.events, page.hasMore));
      setVersion((current) => current + 1);
      mark();
    }, (error: unknown) => mark({ state: "error", detail: formatUserError(error) }));
  };
  /** Set while a settled turn's steps are not here, so the turn can offer to read them. */
  const unread = (run: Pick<Run, "id" | "completedAt">, latest: string | undefined): UnreadSteps | undefined =>
    byRun.has(run.id) || run.id === latest ? undefined
      : { state: reads.get(run.id)?.state ?? "unread", detail: reads.get(run.id)?.detail, load: () => load(run.id) };
  return { byRun, unread };
}
