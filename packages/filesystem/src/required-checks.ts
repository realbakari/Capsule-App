import type { GitPullRequest, GitPullRequestCheck } from "@capsule/shared";
import type { CommandResult } from "./github-read.js";
import { githubRepoFromPullRequestUrl } from "./github-stacks.js";

/**
 * GitHub's list of checks holds only those that have started. A required one
 * that has not is missing from it, so everything listed can have passed while
 * the merge is still held up for the rest.
 */
export interface RequiredChecks {
  names: string[];
  /** False when part of the rules could not be read, so `names` may lack some. */
  complete: boolean;
}

type Command = (command: string, args: string[], cwd: string, timeout: number) => Promise<CommandResult>;

const READ_TIMEOUT_MS = 12_000;
/** Rules change on the scale of days, and a watched pull request is read every half minute. */
const KEPT_MS = 5 * 60_000;
const kept = new Map<string, { at: number; value: RequiredChecks }>();

export function clearRequiredChecks(): void {
  kept.clear();
}

const contexts = (value: unknown): string[] => (Array.isArray(value) ? value : []).flatMap((item) => {
  const name = typeof item === "string" ? item : (item as { context?: unknown } | null)?.context;
  return typeof name === "string" && name ? [name] : [];
});

/** Names a repository's or an organization's rulesets ask for on a branch. Undefined when the answer is not one. */
export function parseBranchRules(raw: string): string[] | undefined {
  try {
    const rules = JSON.parse(raw) as Array<{ type?: string; parameters?: { required_status_checks?: unknown } } | null>;
    if (!Array.isArray(rules)) return undefined;
    return rules.flatMap((rule) => rule?.type === "required_status_checks" ? contexts(rule.parameters?.required_status_checks) : []);
  } catch { return undefined; }
}

/** Names a branch's own protection asks for. Undefined when it is protected and GitHub does not say how. */
export function parseBranchProtection(raw: string): string[] | undefined {
  try {
    const branch = JSON.parse(raw) as { protected?: unknown; protection?: { required_status_checks?: { contexts?: unknown; checks?: unknown } } } | null;
    if (!branch || typeof branch !== "object" || (branch.protected && !branch.protection)) return undefined;
    const required = branch.protection?.required_status_checks;
    return [...contexts(required?.contexts), ...contexts(required?.checks)];
  } catch { return undefined; }
}

async function readRequiredChecks(cwd: string, url: string, base: string, run: Command, now = Date.now()): Promise<RequiredChecks> {
  const repo = githubRepoFromPullRequestUrl(url);
  if (!repo) return { names: [], complete: false };
  const key = [repo.host, repo.owner, repo.repo, base].join("/");
  const known = kept.get(key);
  if (known && now - known.at < KEPT_MS) return known.value;
  const read = (path: string) => run("gh", ["api", `repos/${repo.owner}/${repo.repo}/${path}`, "--hostname", repo.host, "--method", "GET"], cwd, READ_TIMEOUT_MS);
  const [rules, branch] = await Promise.all([read(`rules/branches/${encodeURIComponent(base)}?per_page=100`), read(`branches/${encodeURIComponent(base)}`)]);
  const parts = [rules.ok ? parseBranchRules(rules.stdout) : undefined, branch.ok ? parseBranchProtection(branch.stdout) : undefined];
  const value = { names: [...new Set(parts.flatMap((part) => part ?? []))], complete: parts.every(Boolean) };
  kept.set(key, { at: now, value });
  return value;
}

/**
 * The checks GitHub still waits for although all it lists have passed, asked
 * only when it says the merge is blocked. `unsure` means something holds the
 * merge up, no review explains it, and the rules could not be read.
 */
export async function awaitedChecks(
  cwd: string,
  pullRequest: Pick<GitPullRequest, "url" | "state" | "checks" | "mergeState" | "reviewDecision"> & { baseRefName?: string },
  reported: readonly string[],
  run: Command,
): Promise<{ missing: GitPullRequestCheck[]; unsure: boolean }> {
  if (pullRequest.state !== "OPEN" || pullRequest.checks !== "success" || pullRequest.mergeState !== "BLOCKED") return { missing: [], unsure: false };
  const required = pullRequest.baseRefName ? await readRequiredChecks(cwd, pullRequest.url, pullRequest.baseRefName, run) : { names: [], complete: false };
  const seen = new Set(reported);
  const missing = required.names.filter((name) => !seen.has(name)).map((name): GitPullRequestCheck => ({ name, state: "pending" }));
  const review = pullRequest.reviewDecision === "REVIEW_REQUIRED" || pullRequest.reviewDecision === "CHANGES_REQUESTED";
  return { missing, unsure: !missing.length && !required.complete && !review };
}
