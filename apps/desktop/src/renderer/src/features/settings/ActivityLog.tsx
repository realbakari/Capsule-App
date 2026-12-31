import { useMemo, useState } from "react";
import { LOG_AREAS, logRows, type LogEntry } from "@capsule/shared";
import { dayLabel } from "../../lib/day-dividers";
import { useWorkspace } from "../../lib/workspace";
import "./activity-log.css";

const SHOWN = 60;
const clock = (at: string) => new Date(at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });

/** What Capsule has been doing, newest first: a sentence for each thing, its reason below, and the conversation it was in. */
export function ActivityLog({ entries }: { entries: readonly LogEntry[] }) {
  const { sessions = [], setProjectId, setView } = useWorkspace();
  const [query, setQuery] = useState("");
  const [troubleOnly, setTroubleOnly] = useState(false);
  const [shown, setShown] = useState(SHOWN);
  const threads = useMemo(() => new Map(sessions.map((session) => [session.id, session])), [sessions]);
  const trouble = useMemo(() => entries.filter((entry) => entry.level !== "info").length, [entries]);
  const wanted = query.trim().toLowerCase();
  const rows = useMemo(() => logRows(entries.filter((entry) => (!troubleOnly || entry.level !== "info")
    && (!wanted || [LOG_AREAS[entry.area], entry.text, entry.detail, threads.get(entry.sessionId ?? "")?.title].some((part) => part?.toLowerCase().includes(wanted))))), [entries, troubleOnly, wanted, threads]);
  return (
    <section className="activity-log" aria-label="Log">
      <header>
        <div>
          <h3>Log</h3>
          <p className="muted">What Capsule did, newest first. Your messages and the agents’ replies are never in it.</p>
        </div>
        <input type="search" className="field-select" aria-label="Search the log" placeholder="Search" value={query} onChange={(event) => { setQuery(event.target.value); setShown(SHOWN); }} />
        {(trouble > 0 || troubleOnly) && <button type="button" className="chip" aria-pressed={troubleOnly} onClick={() => { setTroubleOnly(!troubleOnly); setShown(SHOWN); }}>
          {trouble} {trouble === 1 ? "problem" : "problems"}
        </button>}
      </header>
      {!rows.length && <p className="faint">{wanted ? "Nothing in the log matches." : troubleOnly ? "No problems." : "Nothing yet."}</p>}
      <ol>
        {rows.slice(0, shown).map((row, index) => {
          const day = dayLabel(row.at);
          const thread = threads.get(row.sessionId ?? "");
          return <li key={`${row.at} ${row.text} ${row.times}`} data-level={row.level}>
            {(index === 0 || dayLabel(rows[index - 1]!.at) !== day) && <h4>{day}</h4>}
            <time dateTime={row.at} title={new Date(row.at).toLocaleString()}>{clock(row.at)}</time>
            <span className="activity-log-area">{LOG_AREAS[row.area]}</span>
            <div>
              <p>{row.level !== "info" && <span className="sr-only">{row.level === "error" ? "Error: " : "Warning: "}</span>}{row.text}{row.times > 1 && <span className="faint"> {row.times} times</span>}</p>
              {row.detail && <p className="activity-log-detail">{row.detail}</p>}
            </div>
            {thread && <button type="button" className="activity-log-thread" onClick={() => { setProjectId(thread.projectId, thread.id); setView("chat"); }}>{thread.title}</button>}
          </li>;
        })}
      </ol>
      {rows.length > shown && <button type="button" className="chip" onClick={() => setShown(shown + SHOWN * 2)}>Show earlier</button>}
    </section>
  );
}
