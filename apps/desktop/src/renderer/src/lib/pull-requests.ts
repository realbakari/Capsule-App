import type { GitPullRequest } from "@capsule/shared";
import { stackSearchText } from "./pull-request-stack";

/** The pull request when it is still open. GitHub also returns a branch's merged or closed one. */
export function openPullRequest(pullRequest: GitPullRequest | undefined): GitPullRequest | undefined {
  return pullRequest?.state.toUpperCase() === "OPEN" ? pullRequest : undefined;
}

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
    const stamp = (item: GitPullRequest) => {
      const time = Date.parse((sort === "created" ? item.createdAt : item.updatedAt) ?? "");
      return Number.isFinite(time) ? time : 0;
    };
    return stamp(b) - stamp(a) || b.number - a.number;
  });
}
