import { describe, expect, it } from "vitest";
import {
  enrichPullRequestsWithStacks,
  githubRepoFromPullRequestUrl,
  githubRepoFromRemote,
  headsMatch,
  isTopStackLayer,
  mergePullRequestStack,
  mergeStackArgs,
  mergeStackPollArgs,
  parsePullRequestStacksJson,
  parseStackMembershipsJson,
  rebasePullRequestStack,
  sameGithubRepo,
  stackMembershipQuery,
} from "./github-stacks.js";
import type { ReadCommand } from "./github-read.js";
import { mergeLayersThrough, type GitPullRequestStack } from "@capsule/shared";

const stack: GitPullRequestStack = {
  number: 9,
  base: "main",
  layers: [
    { number: 1, title: "Base", headBranch: "feat/one", headSha: "a".repeat(40), state: "open" },
    { number: 2, title: "Middle", headBranch: "feat/two", headSha: "b".repeat(40), state: "open", isDraft: true },
    { number: 3, title: "Top", headBranch: "feat/three", headSha: "c".repeat(40), state: "open" },
  ],
};

describe("GitHub stack parsing", () => {
  it("reads owner and repo from a pull request URL and ignores other hosts", () => {
    expect(githubRepoFromPullRequestUrl("https://github.com/acme/web/pull/7")).toEqual({
      host: "github.com",
      owner: "acme",
      repo: "web",
    });
    expect(githubRepoFromPullRequestUrl("https://www.github.com/acme/web/pull/7/files")).toEqual({
      host: "github.com",
      owner: "acme",
      repo: "web",
    });
    expect(githubRepoFromPullRequestUrl("https://github.acme.test/acme/web/pull/7")).toMatchObject({
      host: "github.acme.test",
    });
    expect(githubRepoFromPullRequestUrl("https://github.com/../web/pull/7")).toBeUndefined();
  });

  it("refuses to put an untrusted repository name into a GraphQL document", () => {
    expect(stackMembershipQuery({ host: "github.com", owner: 'acme") { x } #', repo: "web" }, [1])).toBeUndefined();
    expect(stackMembershipQuery({ host: "github.com", owner: "acme", repo: "web" }, [0])).toBeUndefined();
    expect(stackMembershipQuery({ host: "github.acme.test", owner: "acme", repo: "web" }, [1])).toBeUndefined();
    expect(stackMembershipQuery({ host: "github.com", owner: "acme", repo: "web" }, [4, 5])).toContain("pullRequest(number: 4)");
  });

  it("maps aliased membership rows and skips incomplete ones", () => {
    const memberships = parseStackMembershipsJson(
      JSON.stringify({
        data: {
          s0: { pullRequest: { stack: { number: 3, size: 2, baseRefName: "main" }, stackEntry: { position: 1 } } },
          s1: { pullRequest: { stack: null, stackEntry: null } },
          s2: null,
          s3: { pullRequest: { stack: null, stackEntry: null, viewerLatestReviewRequest: { id: "RR_1" } } },
        },
      }),
      [4, 5, 6, 7],
    );
    expect([...memberships]).toEqual([[4, { stack: { number: 3, size: 2, base: "main", position: 1 } }], [7, { awaitsReview: true }]]);
  });

  it("keeps layer titles, draft state and expected revisions from a stack payload", () => {
    expect(
      parsePullRequestStacksJson(
        JSON.stringify({
          number: 3,
          url: "https://api.github.com/repos/acme/web/stacks/3",
          base: { ref: "main" },
          pull_requests: [
            { number: 7, title: "First", draft: false, head: { ref: "feat/one", sha: "abc1234" }, state: "open", merged_at: null },
            { number: 8, title: "Second", draft: true, head: { ref: "feat/two", sha: "def5678" }, state: "OPEN", merged_at: null },
          ],
        }),
      ),
    ).toEqual({
      number: 3,
      url: "https://api.github.com/repos/acme/web/stacks/3",
      base: "main",
      layers: [
        { number: 7, title: "First", isDraft: false, headSha: "abc1234", headBranch: "feat/one", state: "open" },
        { number: 8, title: "Second", isDraft: true, headSha: "def5678", headBranch: "feat/two", state: "open" },
      ],
    });
    expect(parsePullRequestStacksJson("[]")).toBeUndefined();
    expect(parsePullRequestStacksJson("{")).toBeUndefined();
  });
});

describe("GitHub stack actions", () => {
  it("merges from the base through the selected open layer and refuses a draft in that set", () => {
    expect(mergeLayersThrough(stack, 1)?.map((layer) => layer.number)).toEqual([1]);
    expect(mergeLayersThrough(stack, 2)).toBeUndefined();
    expect(mergeLayersThrough({ ...stack, layers: stack.layers.map((layer) => ({ ...layer, isDraft: false })) }, 3)?.map((layer) => layer.number)).toEqual([1, 2, 3]);
    expect(mergeLayersThrough({
      ...stack,
      layers: [
        { ...stack.layers[0]!, state: "closed" },
        { ...stack.layers[1]!, isDraft: false },
      ],
    }, 2)).toBeUndefined();
    expect(isTopStackLayer(stack, 3)).toBe(true);
    expect(isTopStackLayer(stack, 1)).toBe(false);
  });

  it("requires the shown head revisions before merging", () => {
    const open = stack.layers.filter((layer) => layer.number === 1);
    expect(headsMatch([{ number: 1, headSha: "a".repeat(40) }], open)).toBe(true);
    expect(headsMatch([{ number: 1, headSha: "d".repeat(40) }], open)).toBe(false);
  });

  it("builds a merge-async request from a validated revision", () => {
    const repo = { host: "github.com", owner: "acme", repo: "web" };
    const sha = "a".repeat(40);
    expect(mergeStackArgs(repo, 7, "squash", sha)).toEqual([
      "api", "--hostname", "github.com", "--method", "PUT",
      "repos/acme/web/pulls/7/merge-async",
      "-f", "merge_method=squash", "-f", "merge_action=default", "-f", `sha=${sha}`,
    ]);
    expect(mergeStackPollArgs(repo, 7, "merge-uuid")).toEqual([
      "api", "--hostname", "github.com", "repos/acme/web/pulls/7/merge-async/merge-uuid",
    ]);
    expect(githubRepoFromRemote("origin https://github.com/acme/web.git (fetch)\n")).toEqual({
      host: "github.com", owner: "acme", repo: "web",
    });
    expect(sameGithubRepo(
      { host: "github.com", owner: "acme", repo: "web" },
      { host: "github.com", owner: "Acme", repo: "web" },
    )).toBe(true);
    expect(() => mergeStackArgs(repo, 7, "squash", "HEAD")).toThrow("stacked pull request");
    expect(() => mergeStackPollArgs(repo, 7, "../x")).toThrow("tracked");
  });

  it("keeps a listing when stack membership cannot be read", async () => {
    const items = [{
      number: 7,
      url: "https://github.com/acme/web/pull/7",
      title: "One",
      isDraft: false,
      state: "OPEN",
    }];
    const run: ReadCommand = async () => ({ ok: false, stdout: "", stderr: "HTTP 502" });
    expect(await enrichPullRequestsWithStacks("/repo", items, run)).toEqual(items);
  });

  it("marks the pull requests that wait for the signed-in person", async () => {
    const items = [7, 8].map((number) => ({ number, url: `https://github.com/acme/web/pull/${number}`, title: "One", isDraft: false, state: "OPEN" }));
    const run: ReadCommand = async () => ({ ok: true, stderr: "", stdout: JSON.stringify({ data: { s0: { pullRequest: { viewerLatestReviewRequest: null } }, s1: { pullRequest: { viewerLatestReviewRequest: { id: "RR_1" } } } } }) });
    expect((await enrichPullRequestsWithStacks("/repo", items, run)).map((item) => item.awaitsReview)).toEqual([undefined, true]);
  });

  it("says what a stopped rebase already changed on GitHub, and nothing it did not", async () => {
    const heads = ["a", "b", "c"].map((letter, index) => ({ number: index + 7, headSha: letter.repeat(40) }));
    const payload = { number: 3, base: { ref: "main" }, pull_requests: heads.map((head) => ({ number: head.number, title: "Layer", draft: false, head: { ref: `feat/${head.number}`, sha: head.headSha }, state: "open" })) };
    /** `behind` is each layer's distance from its base; a layer not named cannot be read. `refused` is the update GitHub turns down. */
    const rebase = (behind: Record<number, number>, refused?: number) => rebasePullRequestStack("/repo", { number: 9, url: "https://github.com/acme/web/pull/9", stackNumber: 3, heads }, async (command, args) => {
      const ok = (value: unknown) => ({ ok: true, stdout: typeof value === "string" ? value : JSON.stringify(value), stderr: "" });
      const failed = { ok: false, stdout: "", stderr: "HTTP 502" };
      if (command === "git") return ok("origin https://github.com/acme/web.git (fetch)\n");
      const query = args.find((arg) => arg.startsWith("query=")) ?? "";
      if (query.includes("updatePullRequestBranch")) return args.includes(`id=PR_${refused}`) ? failed : ok({ data: {} });
      if (query.includes("behindBy")) {
        const number = Number(args.find((arg) => arg.startsWith("number="))!.slice(7));
        const head = heads.find((item) => item.number === number)!;
        return number in behind ? ok({ data: { repository: { pullRequest: { id: `PR_${number}`, headRefOid: head.headSha, baseRef: { compare: { behindBy: behind[number] } } } } } }) : failed;
      }
      if (args.some((arg) => arg.includes("stacks"))) return ok(payload);
      return ok({ data: { repository: Object.fromEntries(heads.map((head) => [`pr${head.number}`, { maintainerCanModify: true }])) } });
    });
    const unread = await rebase({});
    expect(unread.ok).toBe(false);
    expect(await rebase({ 7: 0 })).toEqual(unread);
    expect(await rebase({ 7: 1 }, 7)).toEqual({ ok: false, detail: "Stack rebase stopped at PR #7. No other branch was updated. Resolve that layer before retrying." });
    expect(await rebase({ 7: 0, 8: 1, 9: 1 }, 9)).toEqual({ ok: false, detail: "Stack rebase stopped at PR #9 after updating 1 layer. Earlier updates remain on GitHub; resolve that layer before retrying." });
    expect((await rebase({ 7: 1, 8: 1 })).detail).toBe("Stack rebase stopped at PR #9 after updating 2 layers. Earlier updates remain on GitHub.");
    expect(await rebase({ 7: 0, 8: 1, 9: 1 })).toMatchObject({ ok: true });
  });

  it("targets the selected upstream explicitly even when the first remote is a fork", async () => {
    const payload = {
      number: 3,
      base: { ref: "main" },
      pull_requests: [
        { number: 7, title: "First", draft: false, head: { ref: "feat/one", sha: "a".repeat(40) }, state: "open" },
        { number: 8, title: "Second", draft: false, head: { ref: "feat/two", sha: "b".repeat(40) }, state: "open" },
      ],
    };
    const run: ReadCommand = async (command, args) => {
      if (command === "git" && args[0] === "remote") {
        return { ok: true, stdout: "origin https://github.com/fixture-fork/web.git (fetch)\nupstream https://github.com/acme/web.git (fetch)\n", stderr: "" };
      }
      if (args.includes("graphql")) return { ok: false, stdout: "", stderr: "unused" };
      if (args.some((arg) => String(arg).includes("stacks"))) {
        return { ok: true, stdout: JSON.stringify(payload), stderr: "" };
      }
      if (args.includes("PUT")) {
        expect(args.some((arg) => arg.startsWith("repos/acme/web/pulls/"))).toBe(true);
        expect(args.join(" ")).not.toContain("{owner}");
        return { ok: true, stdout: JSON.stringify({ status: "merged", details: {} }), stderr: "" };
      }
      return { ok: false, stdout: "", stderr: `unexpected ${args.join(" ")}` };
    };
    const result = await mergePullRequestStack("/repo", "squash", {
      number: 8,
      url: "https://github.com/acme/web/pull/8",
      stackNumber: 3,
      heads: [
        { number: 7, headSha: "a".repeat(40) },
        { number: 8, headSha: "b".repeat(40) },
      ],
    }, run);
    expect(result).toEqual({ ok: true, detail: "The stack was merged." });
    const otherRepo = await mergePullRequestStack("/repo", "squash", {
      number: 8,
      url: "https://github.com/other/repo/pull/8",
      stackNumber: 3,
      heads: [
        { number: 7, headSha: "a".repeat(40) },
        { number: 8, headSha: "b".repeat(40) },
      ],
    }, run);
    expect(otherRepo.ok).toBe(false);
    expect(otherRepo.detail).toMatch(/remote/i);
    const unknown = await mergePullRequestStack("/repo", "squash", {
      number: 8,
      url: "https://github.com/acme/web/pull/8",
      stackNumber: 3,
      heads: [
        { number: 7, headSha: "a".repeat(40) },
        { number: 8, headSha: "b".repeat(40) },
      ],
    }, async (command, args) => {
      if (command === "git" && args[0] === "remote") {
        return { ok: true, stdout: "origin https://github.com/acme/web.git (fetch)\n", stderr: "" };
      }
      if (args.some((arg) => String(arg).includes("stacks"))) {
        return { ok: true, stdout: JSON.stringify(payload), stderr: "" };
      }
      if (args.includes("PUT")) {
        return { ok: true, stdout: JSON.stringify({ status: "mystery", details: {} }), stderr: "" };
      }
      return { ok: false, stdout: "", stderr: "unused" };
    });
    expect(unknown).toEqual({ ok: false, detail: "GitHub reported an unexpected merge status (mystery)." });
    const stale = await mergePullRequestStack("/repo", "squash", {
      number: 8,
      url: "https://github.com/acme/web/pull/8",
      stackNumber: 3,
      heads: [
        { number: 7, headSha: "c".repeat(40) },
        { number: 8, headSha: "b".repeat(40) },
      ],
    }, run);
    expect(stale.ok).toBe(false);
    expect(stale.detail).toMatch(/changed/i);
  });
});
