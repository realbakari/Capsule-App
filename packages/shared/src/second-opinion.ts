import { ellipsis } from "./message-text.js";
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

/**
 * How the project's checking agent left a turn: still reading it, nothing to
 * fix, findings gone back to the agent that wrote it, findings left for the
 * person after its last try, or no answer to go by.
 */
export interface TurnReview {
  by: HarnessId;
  state: "reading" | "clear" | "returned" | "open" | "unfinished";
  /** The reviewer's conversation, once there is one. */
  sessionId?: string;
  /** Why there is no answer. */
  note?: string;
}

const QUOTE_LIMIT = 4_000;
const quoted = (text: string) => `> ${ellipsis(text, QUOTE_LIMIT).replaceAll("\n", "\n> ")}`;

/** Asked for only when Capsule acts on the answer by itself. */
const VERDICT = "End with a line of its own: `Verdict: fix` if anything you listed should be fixed, or `Verdict: clear` if nothing should.";
const VERDICT_LINE = /\n?^[\s*_`#>-]*verdict[\s*_`]*:[\s*_`]*(fix|clear)[\s*_`.]*$\s*(?![\s\S])/imu;

/** A remark nobody has to act on would otherwise send the work back, and use up one of its tries. */
const GROUPS = "Put what you find under up to three headings: Must fix, Small, and There before this change. Leave a heading out if nothing belongs under it. Only what is under Must fix should be fixed now.";

/** A review Capsule asked for itself. Its result shows on the turn it read, so it is not news of its own. */
export const isTurnReview = (prompt: string | undefined) => Boolean(prompt?.endsWith(VERDICT));

export function readVerdict(reply: string): { verdict?: "fix" | "clear"; findings: string } {
  const line = VERDICT_LINE.exec(reply);
  return { verdict: line?.[1]!.toLowerCase() as "fix" | "clear" | undefined, findings: reply.replace(VERDICT_LINE, "").trim() };
}

/** What the reviewer is asked once the agent has worked on the change again. */
export function secondOpinionAgain(input: { request?: string; reply?: string }): string {
  return [
    "The changes in this folder have been worked on again. Read them as they are now.",
    ...(input.request?.trim() ? [`What was asked for:\n\n${quoted(input.request.trim())}`] : []),
    ...(input.reply?.trim() ? [`What the agent that wrote them says, which you should check rather than believe:\n\n${quoted(input.reply.trim())}`] : []),
    "List only what is still wrong or newly wrong, most serious first, each with its file and line. Drop a point it was right to leave. Do not change any files.",
    GROUPS,
    VERDICT,
  ].join("\n\n");
}

/** What the reviewer is asked. `base` is the branch the work left, when it is on one of its own. */
export function secondOpinionPrompt(input: { request?: string; base?: string; verdict?: boolean }): string {
  const request = input.request?.trim();
  return [
    `Review the changes in this folder${input.base ? `: everything since this branch left ${input.base}, and anything not committed` : " that are not committed. If there are none, review the last commit"}.${request ? " Another agent wrote them." : ""}`,
    ...(request ? [`What was asked for:\n\n${quoted(request)}`] : []),
    "Read the changed files and the code around them. Look for bugs, missed cases, security problems, and anything asked for that is missing.",
    "If the change is to something people see, judge that as its designer would: what leads the screen, spacing, wording, the empty, loading and failed states, keyboard focus, dark mode, and anything that looks as if nobody decided it. Say what to do instead. Leave out other matters of taste.",
    "List what you find, most serious first, each with its file and line, what goes wrong and when. Say so plainly if you find nothing. Do not change any files.",
    GROUPS,
    ...(input.verdict ? [VERDICT] : []),
  ].join("\n\n");
}

/** How a review that has been sent back is known again. */
export const SECOND_OPINION_OPEN = "reviewed your changes.";

/** The findings as they go back to the agent that wrote the change. */
export function secondOpinionReturn(reviewer: string, findings: string): string {
  return `${reviewer} ${SECOND_OPINION_OPEN} Check each point against the code first. Fix the ones that are right, and say which you leave and why.\n\n${findings.trim()}`;
}

/** Findings that went back as a message, which another agent wrote and not the person. */
export function readFindings(content: string): { from: string; text: string } | undefined {
  const sent = /^([^\n]{1,60}?) reviewed your changes\. Check each point [^\n]*\n\n/u.exec(content);
  return sent ? { from: sent[1]!, text: content.slice(sent[0].length) } : undefined;
}
