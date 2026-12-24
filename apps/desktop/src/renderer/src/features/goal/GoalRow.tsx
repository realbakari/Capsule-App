import { goalCanResume, goalStatusLabel, type SessionGoal } from "@capsule/shared";
import { useOpened } from "../../lib/opened";
import { CheckIcon, ChevronRightIcon, GoalIcon, XIcon } from "../shell/icons";
import "./goal.css";

/**
 * What the agent keeps working toward, over the message field. Closed it is
 * one line; opened it is the whole goal and what the last check said. Stop
 * stays in the composer and pauses the goal with its turn.
 */
export function GoalRow({ sessionId, goal, working, onResume, onEdit, onClear }: {
  sessionId: string;
  goal: SessionGoal;
  working: boolean;
  /** Absent where nothing can be sent. */
  onResume?: () => void;
  onEdit?: () => void;
  onClear?: () => void;
}) {
  const [open, setOpen] = useOpened(`goal:${sessionId}`);
  if (goal.forget) return null;
  const status = goalStatusLabel(goal, working);
  const active = goal.status === "active" && working;
  const met = goal.status === "complete";
  const resumable = !active && (goalCanResume(goal) || goal.status === "active");
  const checks = goal.checks ? `${goal.checks} ${goal.checks === 1 ? "check" : "checks"}` : undefined;
  const blocked = goal.status === "blocked";
  return (
    <section className="goal-row" aria-label="Goal" data-status={active ? "working" : goal.status}>
      <div className="goal-line">
        <button type="button" className="goal-toggle" aria-expanded={open} onClick={() => setOpen((value) => !value)}
          aria-label={`${status}: ${goal.objective}${checks ? `. ${checks}` : ""}. ${open ? "Hide" : "Show"} details`}>
          {met ? <CheckIcon size={14} aria-hidden /> : <GoalIcon size={14} aria-hidden />}
          <span className={`goal-status${active ? " shimmer-text" : ""}`}>{status}</span>
          <span className="goal-objective">{open ? null : goal.objective}</span>
          {checks ? <span className="goal-checks">{checks}</span> : null}
          <ChevronRightIcon size={13} className={open ? "open" : ""} aria-hidden />
        </button>
        {resumable && onResume ? <button type="button" className="goal-action" onClick={onResume}>Resume</button> : null}
        {!active && onEdit ? <button type="button" className="goal-action" onClick={onEdit}>Edit</button> : null}
        {onClear ? <button type="button" className="goal-clear" onClick={onClear}
          aria-label={active ? "Stop and clear the goal" : "Clear the goal"} title={active ? "Stop and clear the goal" : "Clear the goal"}><XIcon size={13} /></button> : null}
      </div>
      {open || blocked ? <div className="goal-details">
        {open ? <p className="goal-whole">{goal.objective}</p> : null}
        {goal.lastCheck ? <p className="goal-last-check"><span className="faint">{met || blocked ? "Why" : "Last check"}</span> {goal.lastCheck}</p>
          : open && !checks ? <p className="faint">{active ? "Not checked yet." : "No check was reported."}</p> : null}
      </div> : null}
    </section>
  );
}
