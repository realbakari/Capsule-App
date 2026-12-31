import type { TurnMode } from "./plan-mode.js";
import { readQuotes } from "./quotes.js";

/*
 * A goal: a finish line the agent checks its own work against, starting its
 * next step until it is met. The agent owns the loop and the check. Capsule
 * sets the goal, shows how it stands, and makes sure nothing keeps working
 * once the turn in the conversation has ended.
 */

/** The longest goal the agents take. */
export const GOAL_LIMIT = 4_000;

export type GoalStatus =
  | "active"
  /** Stopped before it was met. Nothing works on it until it is resumed. */
  | "paused"
  /** The agent gave up on it or could not go on; `lastCheck` says why. */
  | "blocked"
  | "usage-limited"
  | "budget-limited"
  | "complete"
  /** The agent finished with it and did not say whether it was met. */
  | "ended";

/** What an agent reports about its goal. */
export interface ReportedGoal {
  objective: string;
  status: GoalStatus;
  /** How many times the agent checked and found it not met yet. */
  checks?: number;
  /** What the latest check said. */
  lastCheck?: string;
}

export interface SessionGoal extends ReportedGoal {
  setAt: string;
  updatedAt: string;
  /** Cleared while its agent wasn't running to be told. Not shown; the agent is told before its next message. */
  forget?: boolean;
}

export type GoalCommand = { type: "set"; objective: string } | { type: "show" | "pause" | "resume" | "clear" };

/** Words that act on the goal instead of naming one. The agents share most of them. */
const ACTIONS: Record<string, "show" | "pause" | "resume" | "clear"> = {
  "": "show", pause: "pause", stop: "pause", resume: "resume", continue: "resume", clear: "clear", off: "clear", none: "clear", reset: "clear",
};

/** `/goal`, alone, with an action, or with what to reach; undefined when the text is anything else. */
export function goalCommand(text: string): GoalCommand | undefined {
  const match = /^\/goal(?=\s|$)\s*([\s\S]*)$/iu.exec(text.trim());
  if (!match) return undefined;
  const rest = match[1]!.trim();
  // What was quoted follows the command it was sent with, and is not part of the word.
  const word = readQuotes(text.trim()).text.slice("/goal".length).trim();
  const action = ACTIONS[(word || rest).toLowerCase()];
  return action ? { type: action } : { type: "set", objective: rest };
}

/** The agents that keep a goal, on the route where Capsule can follow it. */
const NATIVE = new Set(["claude", "codex"]);

export interface GoalRoute {
  harnessId?: string;
  harnessName?: string;
  runtime: "mock" | "direct" | "gateway";
}

/** Why this conversation's agent can't take a goal, or undefined when it can. */
export function goalUnavailable(route: GoalRoute): string | undefined {
  if (route.runtime === "mock") return undefined;
  const name = route.harnessName ?? "This agent";
  if (!route.harnessId || !NATIVE.has(route.harnessId)) return `${name} doesn’t keep goals. Claude Code and Codex do.`;
  if (route.runtime === "gateway") return `Goals work when ${name} runs on this computer, not through the Gateway.`;
  return undefined;
}

/** What stops this goal being sent as it is, in words for the person, or undefined. */
export function goalRefusal(input: { objective: string; turnMode?: TurnMode; attachments: number; skill: boolean }): string | undefined {
  if (!input.objective.trim()) return "Say what to reach, such as /goal the tests pass.";
  if (input.turnMode === "plan") return "A goal needs Act. Switch from Plan, then set it.";
  if (input.attachments > 0) return "A goal is text only. Send the files first, then set the goal.";
  if (input.skill) return "A goal can’t carry a skill. Remove the skill, or name it in the goal.";
  if (input.objective.length > GOAL_LIMIT) return `A goal can be up to ${GOAL_LIMIT.toLocaleString("en-US")} characters; this one is ${input.objective.length.toLocaleString("en-US")}. Put the details in a file and point to it.`;
  return undefined;
}

/** Whether a goal can be picked up again. */
export function goalCanResume(goal: Pick<ReportedGoal, "status">): boolean {
  return ["paused", "blocked", "usage-limited", "budget-limited"].includes(goal.status);
}

/** How a goal stands. `active` with nothing running was interrupted, so it reads as paused. */
export function goalStatusLabel(goal: Pick<ReportedGoal, "status">, working: boolean): string {
  switch (goal.status) {
    case "active": return working ? "Working toward" : "Paused";
    case "paused": return "Paused";
    case "blocked": return "Blocked";
    case "usage-limited": return "Usage limit reached";
    case "budget-limited": return "Budget reached";
    case "complete": return "Goal met";
    case "ended": return "Goal ended";
  }
}
