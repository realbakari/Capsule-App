import { useState } from "react";
import { taskProgress, type RunTask } from "@capsule/shared";
import { useOpened } from "../../lib/opened";
import { ChevronRightIcon } from "../shell/icons";

/**
 * A step's state as a drawn mark, one shape per state so it reads without
 * colour: a filled circle with a check when done, a turning arc for the step
 * under way, a ring with three dots for one that was left unfinished, a dashed
 * ring while waiting.
 */
export function PlanMark({ status, live = false, size = 14 }: { status: RunTask["status"]; live?: boolean; size?: number }) {
  return (
    <svg className={`plan-mark is-${status}${live && status === "inProgress" ? " is-live" : ""}`} width={size} height={size} viewBox="0 0 16 16" aria-hidden>
      {status === "completed" ? (
        <>
          <circle cx="8" cy="8" r="7" fill="currentColor" />
          <path d="m5 8.2 2 2 4-4.2" fill="none" stroke="var(--bg)" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        </>
      ) : status === "inProgress" && live ? (
        <>
          <circle cx="8" cy="8" r="6.3" fill="none" stroke="currentColor" strokeWidth="1.6" opacity="0.25" />
          <path d="M8 1.7a6.3 6.3 0 0 1 6.3 6.3" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
        </>
      ) : status === "inProgress" ? (
        <>
          <circle cx="8" cy="8" r="6.5" fill="none" stroke="currentColor" strokeWidth="1.3" />
          <circle cx="5.3" cy="8" r="0.9" fill="currentColor" />
          <circle cx="8" cy="8" r="0.9" fill="currentColor" />
          <circle cx="10.7" cy="8" r="0.9" fill="currentColor" />
        </>
      ) : (
        <circle cx="8" cy="8" r="6.5" fill="none" stroke="currentColor" strokeWidth="1.3" strokeDasharray="2.2 2.1" />
      )}
    </svg>
  );
}

/** A plan longer than this shows the part being worked on, so the list never fills the window. */
const SHOWN = 8;

/** The steps to show: all of a short plan, else from the last one done to a few ahead. */
export function planWindow(tasks: readonly RunTask[]): { from: number; to: number } {
  if (tasks.length <= SHOWN) return { from: 0, to: tasks.length };
  const next = tasks.findIndex((task) => task.status !== "completed");
  const from = Math.min(Math.max((next < 0 ? 0 : next) - 1, 0), tasks.length - SHOWN);
  return { from, to: from + SHOWN };
}

/**
 * The agent's plan. While its turn works it sits over the live line and
 * follows along; once the turn has settled it is kept under the prompt.
 * Closed, it is one line that still names the step under way.
 */
export function TurnPlan({ tasks, runId, live = false }: { tasks: readonly RunTask[]; runId?: string; live?: boolean }) {
  const { completedSteps, totalSteps, step } = taskProgress(tasks);
  // Nothing is left to say about a plan that was carried out, so it starts closed.
  const [open, setOpen] = useOpened(runId && `plan:${runId}`, live || completedSteps < totalSteps);
  const [all, setAll] = useState(false);
  if (tasks.length === 0) return null;
  const { from, to } = all ? { from: 0, to: tasks.length } : planWindow(tasks);
  return (
    <section className="turn-plan" aria-label={`Plan: ${completedSteps} of ${totalSteps} done`}>
      <button type="button" className="turn-plan-head" aria-expanded={open} onClick={() => setOpen((value) => !value)}>
        <span>Plan</span>
        <span className="turn-plan-now">{!open && completedSteps < totalSteps ? step : ""}</span>
        <span className="turn-plan-count">{completedSteps} of {totalSteps} done</span>
        <ChevronRightIcon size={12} className={open ? "open" : ""} aria-hidden />
      </button>
      {open && <ol className="turn-plan-list" start={from + 1}>
        {tasks.slice(from, to).map((task, index) => (
          <li key={`${task.id}:${from + index}`} className={`turn-plan-item is-${task.status}`} aria-current={live && task.status === "inProgress" ? "step" : undefined}>
            <PlanMark status={task.status} live={live} />
            <span>{task.content}</span>
            {task.status === "completed" ? <span className="sr-only">(done)</span>
              : task.status === "inProgress" && !live ? <span className="sr-only">(stopped before it finished)</span> : null}
          </li>
        ))}
      </ol>}
      {open && tasks.length > SHOWN && <button type="button" className="turn-plan-more" onClick={() => setAll((value) => !value)}>{all ? "Show fewer" : `Show all ${tasks.length} steps`}</button>}
    </section>
  );
}
