import { expect, it, vi, beforeEach } from "vitest";
import { clearPullRequestHosts, foreignPullRequestHost, pullRequestHeads, remoteHost } from "./pull-request-host.js";

const ok = (stdout = "") => ({ ok: true, stdout, stderr: "" });
const no = (stderr = "") => ({ ok: false, stdout: "", stderr });
const answers = (table: Record<string, ReturnType<typeof ok>>) => vi.fn(async (command: string, args: string[]) => table[[command, ...args.slice(0, 2)].join(" ")] ?? table[`${command} ${args[0]}`] ?? no());
const origin = "origin\tgit@github.com:example/repo.git (fetch)\norigin\tgit@github.com:example/repo.git (push)\n";
const mine = "mine\thttps://github.com/me/repo.git (fetch)\nmine\thttps://github.com/me/repo.git (push)\n";

beforeEach(clearPullRequestHosts);

it("looks for a fork's pull request under its owner and its own branch name", async () => {
  const run = answers({ "git for-each-ref": ok("https://github.com/someone/repo.git\n"), "git config": ok("refs/heads/fix/login\n") });
  expect(await pullRequestHeads("/repo", "capsule/pr-7", origin, false, run)).toEqual(["someone:fix/login", "fix/login"]);
});

it("looks for one opened from a fork that is a remote here, then for one in the repository itself", async () => {
  const run = answers({ "git for-each-ref": ok("mine\n") });
  expect(await pullRequestHeads("/repo", "fix", origin + mine, true, run)).toEqual(["me:fix", "fix"]);
});

it("asks nothing more for a branch that can only be the repository's own", async () => {
  const run = answers({});
  expect(await pullRequestHeads("/repo", "fix", origin, true, run)).toEqual(["fix"]);
  expect(run).not.toHaveBeenCalled();
});

it("reads the host of each kind of address, never a nickname", () => {
  expect(remoteHost("https://user@gitlab.com/a/b.git")).toBe("gitlab.com");
  expect(remoteHost("ssh://git@git.example.com:2222/a/b.git")).toBe("git.example.com");
  expect(remoteHost("git@bitbucket.org:a/b.git")).toBe("bitbucket.org");
  expect(remoteHost("work:a/b.git")).toBeUndefined();
  expect(remoteHost("/srv/git/b.git")).toBeUndefined();
});

it("names a host GitHub's command line has no account on, and only when that is certain", async () => {
  const at = (address: string, status: ReturnType<typeof ok>) => answers({ "git remote": ok(`${address}\n`), "gh auth": status });
  const none = no("You are not logged into any accounts on gitlab.com\n");
  expect(await foreignPullRequestHost("/repo", "origin", at("git@gitlab.com:a/b.git", none))).toBe("gitlab.com");
  // The host's own GitHub, one that could not be asked, and GitHub itself all keep the button.
  expect(await foreignPullRequestHost("/repo", "origin", at("git@git.example.com:a/b.git", ok()))).toBeUndefined();
  expect(await foreignPullRequestHost("/repo", "origin", at("git@code.example.com:a/b.git", no("timeout")))).toBeUndefined();
  const github = at("git@github.com-work:a/b.git", none);
  expect(await foreignPullRequestHost("/repo", "origin", github)).toBeUndefined();
  expect(github).toHaveBeenCalledTimes(1);
});
