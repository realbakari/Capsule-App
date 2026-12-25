import type { ApprovalRequest } from "./types.js";

/** Stands in for a target the agent did not name. */
export const TARGET_NOT_REPORTED = "Target not reported by the agent";

export const reportsTarget = (approval: Pick<ApprovalRequest, "target">) => Boolean(approval.target.trim()) && approval.target !== TARGET_NOT_REPORTED;

/** What a request would do: its command, page or files, in the agent's own words. */
export function requestOperation({ details, action, target }: Pick<ApprovalRequest, "details" | "action" | "target">): string {
  // Claude Code and Codex put what else a request asks for, such as leaving the sandbox, after its command. It must not be lost.
  if (details?.insists !== undefined && details.preview) return details.preview;
  return details?.subject?.command || details?.subject?.url || details?.preview || (reportsTarget({ target }) && target) || details?.locations?.join("\n") || action;
}

/** The tool a title such as "Allow Bash?" asks about, or the title itself. */
export const requestedTool = (action: string) => /^Allow (.+)\?$/u.exec(action)?.[1] ?? action;
