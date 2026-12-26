import { formatClock, formatFullStamp } from "../../lib/display-prefs";
import { useEffect, useRef, useState } from "react";
import type { RunEventCursor, RunEventPage } from "@capsule/shared";
import { useWorkspace } from "../../lib/workspace";
import { formatUserError } from "../../lib/errors";

// Collapse only adjacent messages with the same visible diagnostic. Keep the
// original page and its cursor intact so every occurrence remains inspectable.
function groupEvents(events: RunEventPage["events"]) {
  const groups: RunEventPage["events"][] = [];
  for (const event of events) {
    const last = groups.at(-1);
    const first = last?.[0];
    if (last && first && first.type === event.type && first.message === event.message &&
        first.data?.payloadTruncated === event.data?.payloadTruncated &&
        first.data?.streamKind === event.data?.streamKind) last.push(event);
    else groups.push([event]);
  }
  return groups;
}

function EventGroup({ events }: { events: RunEventPage["events"] }) {
  const [expanded, setExpanded] = useState(false);
  return <>{(expanded ? events : events.slice(0, 1)).map((event, index) => <div key={event.id}>
    <time className="event-time" dateTime={event.timestamp} title={formatFullStamp(event.timestamp)}>{formatClock(event.timestamp)}</time>
    <span className="event-kind">{event.type}</span>
    <span className="event-text">{event.message}{event.data?.payloadTruncated ? "\n[Diagnostic payload truncated]" : ""}
      {index === 0 && events.length > 1 && <button type="button" className="event-repeat" aria-expanded={expanded}
        onClick={() => setExpanded(!expanded)}>{expanded ? "Collapse repeats" : `Show all ${events.length} occurrences`}</button>}
    </span>
  </div>)}</>;
}

/** A failed or blocked turn's recorded events. Pages replace one another: opening an old run never mounts its entire history. */
export function RunEventLog({ runId }: { runId: string }) {
  const { api, settings } = useWorkspace();
  const [open, setOpen] = useState(false);
  const [page, setPage] = useState<RunEventPage>();
  const [cursors, setCursors] = useState<Array<RunEventCursor | undefined>>([undefined]);
  const [error, setError] = useState<string>();
  const [loading, setLoading] = useState(false);
  const [retry, setRetry] = useState(0);
  const generation = useRef(0);
  useEffect(() => {
    const version = ++generation.current;
    if (!open) return;
    setLoading(true); setError(undefined); setPage(undefined);
    void api.listRunEventPage(runId, cursors.at(-1)).then((next) => {
      if (generation.current === version) setPage(next);
    }).catch((error) => {
      if (generation.current === version) setError(formatUserError(error));
    }).finally(() => { if (generation.current === version) setLoading(false); });
    return () => { generation.current++; };
  }, [api, runId, open, cursors, retry]);
  const visible = page?.events.filter((event) => settings?.reasoningSummary !== "hidden" ||
    !/think|reason|thought/i.test(String(event.data?.streamKind ?? event.type))) ?? [];
  return <details className="advanced run-event-log" onToggle={(event) => setOpen(event.currentTarget.open)}>
    <summary>What the agent reported</summary>
    {open && <>
      {loading && <p role="status">Loading events…</p>}
      {error && <p role="alert">Couldn't load this turn's log. {error} <button onClick={() => setRetry((value) => value + 1)}>Retry</button></p>}
      <div className="event-log">{groupEvents(visible).map((events) =>
        <EventGroup key={events[0]!.id} events={events} />)}</div>
      {page && !visible.length && <p className="faint">{page.events.length ? "All events on this page are hidden by your reasoning settings." : "No recorded events."}</p>}
      {page && (page.hasMore || cursors.length > 1) && <div className="run-log-pages">
        <button disabled={loading || cursors.length === 1} onClick={() => setCursors((values) => values.slice(0, -1))}>Newer events</button>
        <button disabled={loading || !page?.hasMore} onClick={() => setCursors((values) => [...values, page?.before])}>Older events</button>
      </div>}
    </>}
  </details>;
}
