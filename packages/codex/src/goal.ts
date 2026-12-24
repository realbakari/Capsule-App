import type { GoalStatus, ReportedGoal } from "@capsule/shared";
import { CodexRequestError, object } from "./transport.js";

const STATUS: Record<string, GoalStatus> = {
  active: "active", paused: "paused", blocked: "blocked", usageLimited: "usage-limited", budgetLimited: "budget-limited", complete: "complete",
};

export function readGoal(value: unknown): ReportedGoal | undefined {
  const goal = object(value);
  const status = typeof goal.status === "string" ? STATUS[goal.status] : undefined;
  return status && typeof goal.objective === "string" && goal.objective.trim() ? { objective: goal.objective.trim(), status } : undefined;
}

/** A Codex with the feature off, or from before it. */
export function goalsUnsupported(error: unknown): boolean {
  return error instanceof CodexRequestError && (error.code === -32601 || /goals feature is disabled|unknown variant/iu.test(error.message));
}

export const GOALS_UNSUPPORTED = "This Codex installation doesn't keep goals. Update Codex, then set the goal again.";
