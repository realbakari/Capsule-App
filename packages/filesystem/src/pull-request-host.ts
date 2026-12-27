import type { ReadCommand } from "./github-read.js";
import { githubRepoFromRemote } from "./github-stacks.js";

/*
 * Where a branch's pull request is, and whether its host is one the GitHub
 * command line can open one on. Read from this checkout's own configuration.
 */

const OWN_TIMEOUT_MS = 3_000;

/** Where a push of this branch goes: a remote's name, or the address itself for a fork's branch. */
async function pushRemote(cwd: string, branch: string, run: ReadCommand): Promise<string> {
  const read = await run("git", ["for-each-ref", "--format=%(push:remotename)", `refs/heads/${branch}`], cwd, OWN_TIMEOUT_MS);
  return read.ok ? read.stdout.trim() : "";
}

const pushAddress = (remotes: string, name: string) => remotes.split("\n").find((line) => line.startsWith(`${name}\t`) && line.endsWith("(push)"));

/**
 * What GitHub may know this branch's pull request by, best first. One from a
 * fork is listed under `owner:branch`, and its local name can be another. Only
 * a checkout that pushes to an address, or has a second remote, can hold one.
 */
export async function pullRequestHeads(cwd: string, branch: string, remotes: string, tracked: boolean, run: ReadCommand): Promise<string[]> {
  const names = new Set(remotes.split("\n").map((line) => line.split("\t")[0]!.trim()).filter(Boolean));
  if (tracked && names.size < 2) return [branch];
  const target = await pushRemote(cwd, branch, run);
  if (!target) return [branch];
  if (names.has(target)) {
    const owner = names.size > 1 ? githubRepoFromRemote(pushAddress(remotes, target) ?? "")?.owner : undefined;
    return owner ? [`${owner}:${branch}`, branch] : [branch];
  }
  const owner = githubRepoFromRemote(target)?.owner;
  const merge = await run("git", ["config", "--get", `branch.${branch}.merge`], cwd, OWN_TIMEOUT_MS);
  const head = merge.ok ? merge.stdout.trim().replace(/^refs\/heads\//, "") : "";
  return owner && head ? [`${owner}:${head}`, head] : [branch];
}

/** The host in a remote's address. A bare name is a nickname from someone's ssh settings, which could be any host. */
export function remoteHost(address: string): string | undefined {
  const host = (/^[a-z][a-z+]*:\/\/(?:[^/@]*@)?([^/:]+)/iu.exec(address) ?? /^(?:[^/@:]+@)?([^/:]+):(?!\/\/)/u.exec(address))?.[1]?.toLowerCase();
  return host?.includes(".") ? host : undefined;
}

const verdicts = new Map<string, boolean>();

/** Forget what was learned, for someone who has just signed in to another host. */
export function clearPullRequestHosts(): void { verdicts.clear(); }

/**
 * The host this checkout pushes to when it is certain that the GitHub command
 * line has no account there, so a pull request cannot be opened from here. An
 * unclear answer is not one: the button stays and GitHub's own words decide.
 */
export async function foreignPullRequestHost(cwd: string, remote: string | undefined, run: ReadCommand): Promise<string | undefined> {
  if (!remote) return undefined;
  const read = await run("git", ["remote", "get-url", "--push", "--", remote], cwd, OWN_TIMEOUT_MS);
  const host = read.ok ? remoteHost(read.stdout.trim()) : undefined;
  // Nicknames such as `github.com-work` name GitHub too.
  if (!host || host.includes("github") || host.endsWith(".ghe.com")) return undefined;
  let foreign = verdicts.get(host);
  if (foreign === undefined) {
    const status = await run("gh", ["auth", "status", "--hostname", host], cwd, 10_000);
    foreign = !status.ok && /not logged in ?to any/iu.test(`${status.stderr}\n${status.stdout}`);
    if (status.ok || foreign) verdicts.set(host, foreign);
  }
  return foreign ? host : undefined;
}
