import type { ApprovalRequest, ChatMessage, Run } from "@capsule/shared";
import { isInternalVerdict } from "./thread-error.js";

/**
 * The pending requests a conversation must show. A request names its
 * conversation, so it shows even when its turn is older than the loaded
 * history; the turn decides only for a host that does not send the name.
 */
export function requestsFor(approvals: readonly ApprovalRequest[], runs: readonly Pick<Run, "id" | "sessionId">[], sessionId: string | undefined): ApprovalRequest[] {
  if (!sessionId) return [];
  return approvals.filter((item) => item.status === "pending"
    && (item.sessionId ?? runs.find((run) => run.id === item.runId)?.sessionId) === sessionId);
}

/** What the end of a conversation looked like when the reader scrolled away from it. */
export interface ThreadEnd { reply?: string; run?: string; failed?: boolean }

export function threadEnd(messages: readonly Pick<ChatMessage, "id" | "role">[], latest: Pick<Run, "id" | "status"> | undefined): ThreadEnd {
  return { reply: messages.findLast((message) => message.role === "assistant")?.id, run: latest?.id, failed: latest?.status === "failed" || latest?.status === "blocked" };
}

/** What has arrived there since, for the button that goes back to it. */
export function waitingBelow(left: ThreadEnd | undefined, now: ThreadEnd): "New reply" | "Failed" | undefined {
  if (!left) return undefined;
  if (now.failed && (!left.failed || left.run !== now.run)) return "Failed";
  return now.reply && now.reply !== left.reply ? "New reply" : undefined;
}

/** The agent sends this in place of a target it does not know. */
export const reportsTarget = (approval: Pick<ApprovalRequest, "target">) => Boolean(approval.target.trim()) && approval.target !== "Target not reported by the agent";

/** What a request would do: its command, page or files, in the agent's own words. */
export function requestOperation({ details, action, target }: Pick<ApprovalRequest, "details" | "action" | "target">): string {
  return details?.subject?.command || details?.subject?.url || details?.preview || (reportsTarget({ target }) && target) || details?.locations?.join("\n") || action;
}

/** What a conversation has waited on longest, and how many more requests wait behind it. */
export function waitingRequest(requests: readonly ApprovalRequest[]): { request: ApprovalRequest; question?: string; more: number } | undefined {
  const request = [...requests].sort((left, right) => left.createdAt < right.createdAt ? -1 : 1)[0];
  return request && { request, question: request.details?.questions?.[0]?.question, more: requests.length - 1 };
}

/** The first line of why a turn failed, unless only Capsule would understand it. */
export function failureReason(failed: Pick<Run, "error"> | undefined): string | undefined {
  const reason = failed?.error?.split("\n").find((line) => line.trim())?.trim();
  return reason && !isInternalVerdict(reason) ? reason : undefined;
}
