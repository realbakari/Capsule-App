/*
 * A review a person posts to GitHub from Capsule. It is pinned to the commit
 * they read, and each comment carries the line it was written about, so a
 * branch that moved is refused rather than reviewed unread.
 */

export type PullRequestReviewVerdict = "comment" | "approve" | "request-changes";

export interface PullRequestReviewComment {
  path: string;
  line: number;
  /** "left" counts in the old file, "right" in the new one. */
  side: "left" | "right";
  /** What the line read when the comment was written. */
  lineText: string;
  body: string;
}

export interface PullRequestReviewInput {
  url: string;
  number: number;
  /** The commit on screen when the review was written. */
  headCommit: string;
  verdict: PullRequestReviewVerdict;
  body: string;
  comments: PullRequestReviewComment[];
}

export interface PullRequestReviewReceipt {
  detail: string;
  url?: string;
}

/** The longest text GitHub keeps in one comment. */
export const REVIEW_TEXT_LIMIT = 65_536;
export const REVIEW_COMMENT_LIMIT = 100;

const VERDICTS: readonly string[] = ["comment", "approve", "request-changes"];

/** What a review still needs before it can be posted, in words for the person, or undefined. */
export function reviewNeeds(review: Pick<PullRequestReviewInput, "verdict" | "body"> & { comments: readonly { body: string }[] }): string | undefined {
  if (review.verdict !== "approve" && !review.body.trim() && !review.comments.length) {
    return review.verdict === "comment" ? "Write a summary or a line note first." : "Say what should change, in the summary or a line note.";
  }
  if (review.comments.length > REVIEW_COMMENT_LIMIT) return `One review can hold ${REVIEW_COMMENT_LIMIT} line notes; this one has ${review.comments.length}.`;
  if ([review.body, ...review.comments.map((comment) => comment.body)].some((text) => text.length > REVIEW_TEXT_LIMIT)) {
    return `GitHub takes up to ${REVIEW_TEXT_LIMIT.toLocaleString("en-US")} characters in one comment. Shorten the longest one.`;
  }
  return undefined;
}

/** A review from outside this process, checked field by field. Throws on anything else. */
export function parsePullRequestReview(value: unknown): PullRequestReviewInput {
  const raw = record(value, "review");
  const number = raw.number;
  if (typeof number !== "number" || !Number.isInteger(number) || number < 1) throw new Error("The review has no pull request number.");
  const headCommit = text(raw.headCommit, "commit", 64);
  if (!/^[a-f0-9]{40,64}$/iu.test(headCommit)) throw new Error("The review does not say which commit was read.");
  if (typeof raw.verdict !== "string" || !VERDICTS.includes(raw.verdict)) throw new Error("The review has no verdict.");
  if (!Array.isArray(raw.comments) || raw.comments.length > REVIEW_COMMENT_LIMIT) throw new Error("The review's line notes could not be read.");
  const review: PullRequestReviewInput = {
    url: text(raw.url, "address", 2_000),
    number,
    headCommit: headCommit.toLowerCase(),
    verdict: raw.verdict as PullRequestReviewVerdict,
    body: text(raw.body, "summary", REVIEW_TEXT_LIMIT),
    comments: raw.comments.map((item) => {
      const comment = record(item, "line note");
      const line = comment.line;
      if (typeof line !== "number" || !Number.isInteger(line) || line < 1) throw new Error("A line note has no line.");
      if (comment.side !== "left" && comment.side !== "right") throw new Error("A line note has no side.");
      const body = text(comment.body, "line note", REVIEW_TEXT_LIMIT);
      if (!body.trim()) throw new Error("A line note is empty.");
      return { path: text(comment.path, "file", 4_096), line, side: comment.side, lineText: text(comment.lineText, "line", 1_000_000), body };
    }),
  };
  const missing = reviewNeeds(review);
  if (missing) throw new Error(missing);
  return review;
}

function record(value: unknown, name: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new Error(`The ${name} could not be read.`);
  return value as Record<string, unknown>;
}

function text(value: unknown, name: string, limit: number): string {
  if (typeof value !== "string" || value.length > limit) throw new Error(`The review's ${name} could not be read.`);
  return value;
}
