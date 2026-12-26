import { sanitizeUntrusted, type GitPullRequestActivity, type GitPullRequestCheck } from "@capsule/shared";

/*
 * Prompts that hand a pull request's state back to the agent working on it.
 * Everything quoted comes from GitHub, so it is sanitised and bounded: a
 * comment can contain anything, including text shaped like instructions.
 */

const MAX_ITEMS = 8;
const MAX_BODY = 1_000;
const MAX_REPLIES = 4;

const line = (value: string, maxChars = 200) => sanitizeUntrusted(value, { singleLine: true, maxChars });
const quote = (value: string) => sanitizeUntrusted(value.trim(), { maxChars: MAX_BODY }).split("\n").map((text) => `> ${text}`).join("\n");

/** Names every failing check, with its link, or undefined when nothing fails. */
export function fixChecksPrompt(number: number, checks: readonly GitPullRequestCheck[]): string | undefined {
  const failing = checks.filter((check) => check.state === "failure");
  if (failing.length === 0) return undefined;
  const rows = failing.slice(0, MAX_ITEMS).map((check) => {
    const name = line(check.workflow ? `${check.workflow} / ${check.name}` : check.name);
    return check.url ? `- ${name}: ${line(check.url, 500)}` : `- ${name}`;
  });
  const more = failing.length > MAX_ITEMS ? `\n- and ${failing.length - MAX_ITEMS} more` : "";
  return `These checks are failing on PR #${number}:\n\n${rows.join("\n")}${more}\n\n`
    + "Find out why each one fails (run it locally if you can), fix the cause, and tell me what you changed. Don't skip or disable a check to make it pass.";
}

/** `quote`, saying so when there was more: a comment cut mid-sentence can read as the opposite of what it asked. */
function quoteWithin(value: string): string {
  const text = value.trim();
  return `${quote(text)}${text.length > MAX_BODY ? "\n> … (cut here; read the rest on GitHub)" : ""}`;
}

const settled = (item: GitPullRequestActivity) => Boolean(item.thread?.resolved || item.thread?.outdated);

/**
 * Quotes the review feedback worth acting on, oldest first, or undefined when
 * there is none: reviews that asked for changes or commented, and comments,
 * leaving out the pull request author's own and conversations that were
 * resolved or whose code has changed. When there is too much, conversations
 * on the code and requested changes stay before loose comments.
 */
export function addressReviewPrompt(number: number, activity: readonly GitPullRequestActivity[], author?: string): string | undefined {
  const feedback = activity.filter((item) => item.body.trim() && !settled(item)
    && (item.author !== author || item.replies?.some((reply) => reply.author !== author))
    && (item.kind === "comment" || ["CHANGES_REQUESTED", "COMMENTED"].includes(item.state?.toUpperCase() ?? "")));
  if (feedback.length === 0) return undefined;
  const asked = (item: GitPullRequestActivity) => Boolean(item.path) || item.state?.toUpperCase() === "CHANGES_REQUESTED";
  const newest = [...feedback].reverse();
  const kept = new Set([...newest.filter(asked), ...newest.filter((item) => !asked(item))].slice(0, MAX_ITEMS));
  const name = (item: GitPullRequestActivity) => item.author ? line(item.author, 60) : "A reviewer";
  const shown = feedback.filter((item) => kept.has(item)).map((item) => {
    const what = item.kind === "review" && item.state?.toUpperCase() === "CHANGES_REQUESTED" ? "requested changes" : "commented";
    const where = item.path ? ` on ${line(item.path, 200)}${item.line ? `, line ${item.line}` : " (that code has changed since)"}` : "";
    const replies = item.replies ?? [];
    const last = replies.slice(-MAX_REPLIES);
    return [`${name(item)} ${what}${where}:\n${quoteWithin(item.body)}`,
      ...(replies.length > last.length ? [`(${replies.length - last.length} earlier replies are not shown.)`] : []),
      ...last.map((reply) => `${name(reply)} replied:\n${quoteWithin(reply.body)}`)].join("\n");
  });
  const left = feedback.length - kept.size;
  const more = left ? `(${left} more ${left === 1 ? "comment is" : "comments are"} not shown.)\n\n` : "";
  return `Review feedback on PR #${number}:\n\n${more}${shown.join("\n\n")}\n\n`
    + "Address each point in the code. Where you disagree or a point is already handled, say so instead of changing it, and list what you did for each.";
}
