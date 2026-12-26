import { describe, expect, it } from "vitest";
import { gitWriter, parseGitTextKind, parseGitTextNotes, parseNewPullRequest } from "./git-text.js";

const harness = (id: string, more: object = {}) => ({ id, name: id.toUpperCase(), binaryPath: `/bin/${id}`, loginState: "logged_in", ...more }) as Parameters<typeof gitWriter>[0][number];

describe("gitWriter", () => {
  it("prefers this conversation's agent, then the usual one, then any that can", () => {
    const all = [harness("claude"), harness("codex"), harness("opencode")];
    expect(gitWriter(all, ["codex", "claude"])?.id).toBe("codex");
    expect(gitWriter(all, ["opencode", "codex"])?.id).toBe("codex");
    expect(gitWriter(all, [undefined, "general"])?.id).toBe("claude");
  });

  it("offers nobody who is missing, signed out or switched off", () => {
    expect(gitWriter([harness("opencode"), harness("claude", { binaryPath: undefined }), harness("codex", { loginState: "logged_out" })], ["claude"])).toBeUndefined();
    expect(gitWriter([harness("claude"), harness("codex")], ["claude"], { claude: { enabled: false } })?.id).toBe("codex");
  });
});

it("checks what a new pull request may hold", () => {
  expect(parseNewPullRequest(undefined)).toEqual({});
  expect(parseNewPullRequest({ title: "A", body: "", draft: false, exact: true, sessionId: "s", other: 1 })).toEqual({ title: "A", body: "", draft: false, exact: true, sessionId: "s" });
  expect(() => parseNewPullRequest({ title: "a".repeat(257), exact: true })).toThrow("Shorten the title");
  expect(() => parseNewPullRequest({ body: "a".repeat(65_537) })).toThrow("Shorten the description");
  expect(() => parseNewPullRequest({ draft: "yes" })).toThrow("true or false");
  expect(parseNewPullRequest({ base: "develop" })).toEqual({ base: "develop" });
  expect(() => parseNewPullRequest({ base: 1 })).toThrow("must be text");
  expect(() => parseNewPullRequest("title")).toThrow("object");
  expect(() => parseGitTextKind("review")).toThrow("commit message");
  expect(parseGitTextNotes("  ")).toBeUndefined();
  expect(() => parseGitTextNotes("a".repeat(4_001))).toThrow("4000");
});
