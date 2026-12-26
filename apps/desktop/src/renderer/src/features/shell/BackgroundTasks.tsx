import { useEffect, useState } from "react";
import type { ProjectActionRun } from "@capsule/shared";
import { formatUserError } from "../../lib/errors";
import { useWorkspace } from "../../lib/workspace";
import { RunElapsed } from "../conversation/RunElapsed";
import { ChevronRightIcon, StopIcon, TerminalIcon } from "./icons";

const OUTPUT_LINES = 12;
const POLL_MS = 1500;

/**
 * Project actions running for this conversation (a dev server, a watcher). Each
 * row counts its own time, opens to show its latest output, and can be stopped
 * from here. The turn itself is told, and stopped, in the conversation.
 * Nothing is drawn while nothing runs.
 */
export function BackgroundTasks() {
  const { api, project, session, setNotice } = useWorkspace();
  const [actionRuns, setActionRuns] = useState<ProjectActionRun[]>([]);
  const [open, setOpen] = useState<string>();

  useEffect(() => {
    if (!project?.id) { setActionRuns([]); return undefined; }
    let disposed = false;
    const refresh = () => {
      void api.listProjectActionRuns(project.id, session?.id)
        .then((next) => { if (!disposed) setActionRuns(next as ProjectActionRun[]); })
        .catch(() => { /* Keep the last reading; the row says nothing new rather than flicker. */ });
    };
    refresh();
    const id = window.setInterval(refresh, POLL_MS);
    return () => { disposed = true; window.clearInterval(id); };
  }, [api, project?.id, session?.id]);

  const names = new Map((project?.actions ?? []).map((action) => [action.id, action.name]));
  const running = actionRuns.filter((run) => run.status === "running" || run.status === "stopping");
  if (running.length === 0) return null;
  const stop = async (actionId: string) => {
    if (!project) return;
    const next = (await api.stopProjectAction(project.id, actionId, session?.id)) as ProjectActionRun;
    setActionRuns((current) => current.map((item) => (item.actionId === next.actionId ? next : item)));
  };
  return (
    <section className="background-tasks">
      <h4>Background tasks</h4>
      {running.map((run) => {
        const label = names.get(run.actionId) ?? "Project action";
        const stopping = run.status === "stopping";
        const expanded = open === run.actionId;
        const lines = run.output?.trimEnd().split("\n").slice(-OUTPUT_LINES).join("\n");
        return (
          <div className="background-task" key={run.actionId} data-open={expanded || undefined}>
            <div className="background-task-row">
              <button type="button" className="background-task-toggle" aria-expanded={expanded} onClick={() => setOpen(expanded ? undefined : run.actionId)}>
                <ChevronRightIcon size={12} />
                <TerminalIcon size={14} />
                <span className="truncate">{label}</span>
                <RunElapsed startedAt={run.startedAt} className="background-task-time" />
              </button>
              <button
                type="button"
                className="icon-btn"
                title={stopping ? "Stopping…" : `Stop ${label}`}
                aria-label={`Stop ${label}`}
                disabled={stopping}
                onClick={() => void stop(run.actionId).catch((error) => setNotice(formatUserError(error)))}
              >
                <StopIcon size={12} />
              </button>
            </div>
            {expanded ? (
              <pre className="background-task-output">{lines || "No output yet"}</pre>
            ) : null}
          </div>
        );
      })}
    </section>
  );
}
