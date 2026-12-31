import { useState } from "react";
import { backgroundLabel } from "../../lib/live-status";
import { useWorkspace } from "../../lib/workspace";

/** Between turns: what the agent still runs, which no turn shows, and the way to end it. */
export function BackgroundWork({ readOnly }: { readOnly: boolean }) {
  const { session, activeRun, harnessStatuses, cancelHarness } = useWorkspace();
  const [stopping, setStopping] = useState(false);
  const tasks = session ? harnessStatuses?.[session.id]?.parsed?.background?.map((task) => task.name) ?? [] : [];
  const label = backgroundLabel(tasks);
  if (!session || !label || activeRun?.sessionId === session.id) return null;
  return (
    <div className="turn-status turn-status-background" role="status">
      <span className="turn-status-step">
        <span className="turn-status-pulse" aria-hidden />
        <span className="turn-status-state" title={tasks.join("\n")}>{label}</span>
      </span>
      {!readOnly && <button type="button" className="chip" disabled={stopping} aria-label="Stop what is running in the background"
        onClick={() => { setStopping(true); void cancelHarness(session.id).finally(() => setStopping(false)); }}>
        {stopping ? "Stopping…" : tasks.length > 1 ? "Stop all" : "Stop"}
      </button>}
    </div>
  );
}
