import { isHarnessId, type HarnessId } from "./harness.js";

/**
 * A second opinion: another agent reads what a conversation changed, in a
 * conversation of its own that can only read, and its findings go back with
 * one press. It is not shown how the first agent explained itself, so it
 * judges the change and not the story about it.
 */
export interface SecondOpinionInput { sessionId: string; harnessId: HarnessId; model?: string }

export function readSecondOpinion(value: unknown): SecondOpinionInput | undefined {
  if (!value || typeof value !== "object") return undefined;
  const { sessionId, harnessId, model } = value as Record<string, unknown>;
  if (typeof sessionId !== "string" || !sessionId || sessionId.length > 256 || typeof harnessId !== "string" || !isHarnessId(harnessId)) return undefined;
  if (model !== undefined && (typeof model !== "string" || !model.trim() || model.length > 256)) return undefined;
  return { sessionId, harnessId, ...(model ? { model: (model as string).trim() } : {}) };
}

const REQUEST_LIMIT = 4_000;

/** What the reviewer is asked. `base` is the branch the work left, when it is on one of its own. */
export function secondOpinionPrompt(input: { request?: string; base?: string }): string {
  const request = input.request?.trim();
  return [
    `Review the changes in this folder${input.base ? `: everything since this branch left ${input.base}, and anything not committed` : " that are not committed. If there are none, review the last commit"}. Another agent wrote them.`,
    ...(request ? [`What was asked for:\n\n> ${(request.length > REQUEST_LIMIT ? `${request.slice(0, REQUEST_LIMIT)}…` : request).replaceAll("\n", "\n> ")}`] : []),
    "Read the changed files and the code around them. Look for bugs, missed cases, security problems, and anything asked for that is missing. Leave out matters of taste.",
    "List what you find, most serious first, each with its file and line, what goes wrong and when. Say so plainly if you find nothing. Do not change any files.",
  ].join("\n\n");
}

/** How a review that has been sent back is known again. */
export const SECOND_OPINION_OPEN = "reviewed your changes.";

/** The findings as they go back to the agent that wrote the change. */
export function secondOpinionReturn(reviewer: string, findings: string): string {
  return `${reviewer} ${SECOND_OPINION_OPEN} Check each point against the code first. Fix the ones that are right, and say which you leave and why.\n\n${findings.trim()}`;
}
