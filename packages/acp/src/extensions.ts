import { GOAL_LIMIT, type DelegationDetails, type ReportedGoal } from "@capsule/shared";

/*
 * What an agent adds to ACP under `_meta` or a method of its own. It is read
 * into Capsule's terms here, so the session never depends on one agent.
 */

/** Said in `initialize`, so a subagent's work comes under its own name instead of mixed into the reply. */
export const CLIENT_EXTENSIONS = { "opencode/child-session-updates": true };
export const CHILD_UPDATE = "opencode/session/child_update";

const record = (value: unknown): Record<string, unknown> => value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
const id = (value: unknown) => typeof value === "string" && value && value.length <= 1024 ? value : undefined;

/** Whether the agent answers a prompt that is one of its commands at once, and carries the command out after. */
export function commandsRunAfter(initialization: unknown): boolean {
  return record(record(initialization).agentInfo).name === "OpenCode";
}

/** Which subagent session a tool call started, from its result. */
export function startedSession(rawOutput: unknown): string | undefined {
  return id(record(record(rawOutput).metadata).sessionID);
}

/** What a subagent reports: a step it takes, or how it ended. */
export function readChildUpdate(params: unknown): { root: string; child: string; status?: "completed" | "failed"; delegation: DelegationDetails } | undefined {
  const data = record(params);
  const root = id(data.rootSessionId), child = id(data.childSessionId);
  if (!root || !child) return undefined;
  if (data.type === "update") {
    const { sessionUpdate, title } = record(data.update);
    if (!/^tool_call(?:_update)?$/u.test(String(sessionUpdate)) || typeof title !== "string") return undefined;
    const name = typeof data.title === "string" ? `${data.title}: ` : "";
    return { root, child, delegation: { step: title.startsWith(name) ? title.slice(name.length) : title } };
  }
  if (data.status === "completed") return { root, child, status: "completed", delegation: { finished: true } };
  if (data.status === "interrupted") return { root, child, status: "failed", delegation: { finished: true, error: "It was stopped." } };
  if (data.status !== "failed") return undefined;
  const { message } = record(data.error);
  return { root, child, status: "failed", delegation: { finished: true, ...(typeof message === "string" ? { error: message.slice(0, 300) } : {}) } };
}

const GOAL_STATUS: Record<string, ReportedGoal["status"]> = { active: "active", paused: "paused", complete: "complete" };

/** How the agent's goal stands. `null` means it let go of it. */
function readGoal(value: unknown): ReportedGoal | null | undefined {
  if (value === null) return null;
  const { objective, status, rounds, reason } = record(value);
  const known = GOAL_STATUS[String(status)];
  if (typeof objective !== "string" || !objective || !known) return undefined;
  return {
    objective: objective.slice(0, GOAL_LIMIT), status: known,
    ...(Number.isSafeInteger(rounds) ? { checks: rounds as number } : {}),
    ...(typeof reason === "string" && reason ? { lastCheck: reason.slice(0, 1000) } : {}),
  };
}

export interface SessionInfo { waiting?: string; notice?: string; compacted?: "auto" | "manual"; goal?: ReportedGoal | null }

/** Why nothing is happening, whether the agent made room, or how its goal stands, from a `session_info_update`. */
export function readSessionInfo(update: unknown, now = Date.now()): SessionInfo | undefined {
  const meta = record(record(update)._meta);
  const goal = readGoal(meta["opencode/goal"]);
  if (goal !== undefined) return { goal };
  const retry = record(meta["opencode/retry"]), compaction = record(meta["opencode/compaction"]);
  if (compaction.status === "completed") return { compacted: compaction.reason === "manual" ? "manual" : "auto" };
  if (compaction.status === "started") return { waiting: "Compacting the conversation to make room." };
  if (compaction.status === "failed") {
    const { type, message } = record(compaction.error);
    if (type === "aborted" || type === "compaction.interrupted") return undefined;
    // A fault inside the agent comes as a printout of many lines.
    const why = typeof message === "string" && message && !message.includes("\n") ? ` ${message.slice(0, 300)}` : "";
    return { notice: `The conversation could not be compacted.${why}` };
  }
  if (!Number.isSafeInteger(retry.attempt)) return undefined;
  const at = Date.parse(String(retry.nextRetryAt));
  const seconds = Math.max(1, Math.round((at - now) / 1000));
  const why = record(retry.error).status === 429 ? "The provider is limiting requests." : "The model didn't answer.";
  return { waiting: `${why} Trying again${Number.isFinite(at) ? ` in ${seconds} ${seconds === 1 ? "second" : "seconds"}` : ""} (attempt ${retry.attempt}).` };
}
