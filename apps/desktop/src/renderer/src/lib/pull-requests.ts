import type { GitPullRequest } from "@capsule/shared";
import { activityTime } from "./pull-request-activity";
import { stackSearchText } from "./pull-request-stack";

/** The pull request when it is still open. GitHub also returns a branch's merged or closed one. */
export function openPullRequest(pullRequest: GitPullRequest | undefined): GitPullRequest | undefined {
  return pullRequest?.state.toUpperCase() === "OPEN" ? pullRequest : undefined;
}

/** Someone is waiting for these, so they come before the rest. */
export const reviewsFirst = (a: GitPullRequest, b: GitPullRequest) => Number(Boolean(b.awaitsReview)) - Number(Boolean(a.awaitsReview));

export type PullRequestSort = "updated" | "created";

export function visiblePullRequests(
  items: GitPullRequest[],
  query: string,
  sort: PullRequestSort,
): GitPullRequest[] {
  const terms = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  return items.filter((item) => {
    const text = `#${item.number} ${item.title} ${item.author ?? ""} ${item.headRefName ?? ""} ${stackSearchText(item)}`.toLowerCase();
    return terms.every((term) => text.includes(term));
  }).sort((a, b) => {
    const stamp = (item: GitPullRequest) => activityTime(sort === "created" ? item.createdAt : item.updatedAt);
    return reviewsFirst(a, b) || stamp(b) - stamp(a) || b.number - a.number;
  });
}
