import { describe, expect, it } from "vitest";
import { addressReviewPrompt, fixChecksPrompt } from "./pull-request-prompts";

describe("pull request prompts", () => {
  it("names only failing checks, with their links", () => {
    const prompt = fixChecksPrompt(12, [
      { name: "unit", workflow: "CI", state: "failure", url: "https://example.test/run/1" },
      { name: "lint", state: "success" },
    ]);
    expect(prompt).toContain("- CI / unit: https://example.test/run/1");
    expect(prompt).not.toContain("lint");
    expect(fixChecksPrompt(12, [{ name: "lint", state: "success" }])).toBeUndefined();
  });

  it("quotes reviewer feedback, not the author's own or approvals", () => {
    const prompt = addressReviewPrompt(7, [
      { id: "1", kind: "review", author: "rev", state: "CHANGES_REQUESTED", body: "Rename this.\nAnd add a test." },
      { id: "2", kind: "review", author: "rev", state: "APPROVED", body: "Looks good" },
      { id: "3", kind: "comment", author: "me", body: "Thanks!" },
    ], "me");
    expect(prompt).toContain("rev requested changes:\n> Rename this.\n> And add a test.");
    expect(prompt).not.toContain("Looks good");
    expect(prompt).not.toContain("Thanks!");
    expect(addressReviewPrompt(7, [{ id: "3", kind: "comment", author: "me", body: "Thanks!" }], "me")).toBeUndefined();
  });

  it("leaves out what was resolved or whose code has changed, and keeps replies with their comment", () => {
    const thread = (id: string, body: string, more: object = {}) => ({ id, kind: "comment" as const, author: "rev", body, path: "src/a.ts", line: 4, thread: { resolved: false, outdated: false }, ...more });
    const prompt = addressReviewPrompt(7, [
      thread("1", "Settled", { thread: { resolved: true, outdated: false } }),
      thread("2", "Old code", { thread: { resolved: false, outdated: true } }),
      thread("3", "Check for null", { replies: [{ id: "4", kind: "comment", author: "me", body: "Where?" }, { id: "5", kind: "comment", author: "rev", body: "In parse()" }] }),
    ], "me");
    expect(prompt).not.toMatch(/Settled|Old code/);
    expect(prompt).toContain("rev commented on src/a.ts, line 4:\n> Check for null\nme replied:\n> Where?\nrev replied:\n> In parse()");
    expect(addressReviewPrompt(7, [thread("1", "Settled", { thread: { resolved: true, outdated: false } })], "me")).toBeUndefined();
  });

  it("keeps open conversations when loose comments would crowd them out, and says what was cut", () => {
    const prompt = addressReviewPrompt(7, [
      { id: "1", kind: "comment", author: "rev", body: `Do not ${"x".repeat(2_000)}`, path: "src/a.ts", line: 1, thread: { resolved: false, outdated: false } },
      ...Array.from({ length: 9 }, (_, index) => ({ id: `bot-${index}`, kind: "comment" as const, author: "bot", body: `Build ${index}` })),
    ], "me")!;
    expect(prompt).toContain("Do not xxx");
    expect(prompt).toContain("(cut here; read the rest on GitHub)");
    expect(prompt).toContain("(2 more comments are not shown.)");
    expect(prompt).not.toContain("Build 1\n");
    expect(prompt).toContain("Build 8");
  });
});
