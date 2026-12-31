import { useEffect, useState } from "react";
import { fenceUntrusted, FENCE_LABELS, resolvedContext, type GithubIssue, type ResolvedContext } from "@capsule/shared";
import { CircleDotIcon } from "../shell/icons";
import type { SuggestItem } from "./ComposerMenu";
import { matchesSearch } from "../../lib/menu-search";

interface IssueApi { isDesktop?: boolean; listGithubIssues: (projectId: string) => Promise<{ items?: GithubIssue[]; error?: string }> }

const FRESH_MS = 5 * 60_000;
const cache = new Map<string, { at: number; items: GithubIssue[] }>();

/** Issues matching what follows `#`: a number from its start, or words of the title. */
export function matchIssues(issues: readonly GithubIssue[], query: string): GithubIssue[] {
  const matches = issues.filter((issue) => /^\d+$/.test(query) ? String(issue.number).startsWith(query) : matchesSearch(issue.title, query));
  return matches.sort((a, b) => Number(String(b.number) === query) - Number(String(a.number) === query)).slice(0, 8);
}

export function issueContext(issue: GithubIssue): ResolvedContext {
  const text = `#${issue.number} ${issue.title}\n\n${issue.body.trim() || "(The issue has no description.)"}`;
  return resolvedContext("url", `#${issue.number} ${issue.title}`, `GitHub issue: ${issue.url}\n\n${fenceUntrusted(FENCE_LABELS.githubIssue, text)}`, issue.url);
}

/**
 * Open issues for `#`. The list is read once something follows the `#`, so a
 * Markdown heading never asks GitHub for anything; a project with no issues,
 * or no GitHub, simply offers none.
 */
export function useIssueMentions({ api, projectId, query, attach }: {
  api: IssueApi; projectId?: string; query?: string; attach: (context: ResolvedContext) => Promise<boolean>;
}): SuggestItem[] {
  const [issues, setIssues] = useState<{ projectId: string; items: GithubIssue[] }>();
  const wanted = Boolean(query) && api.isDesktop === true ? projectId : undefined;
  useEffect(() => {
    if (!wanted) return;
    const known = cache.get(wanted);
    if (known && Date.now() - known.at < FRESH_MS) { setIssues({ projectId: wanted, items: known.items }); return; }
    let current = true;
    // A failure is remembered as none, so typing on does not ask again for every letter.
    void api.listGithubIssues(wanted).then((result) => result.items ?? [], () => []).then((items: GithubIssue[]) => {
      cache.set(wanted, { at: Date.now(), items });
      if (current) setIssues({ projectId: wanted, items });
    });
    return () => { current = false; };
  }, [api, wanted]);
  if (!query || !wanted || issues?.projectId !== wanted) return [];
  return matchIssues(issues.items, query).map((issue) => ({
    id: `issue-${issue.number}`,
    label: `#${issue.number}`,
    detail: issue.title,
    icon: <CircleDotIcon size={14} />,
    insert: `#${issue.number} `,
    run: async () => { await attach(issueContext(issue)); },
  }));
}
