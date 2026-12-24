import { describe, expect, it } from "vitest";
import { diffPlace, inDiff } from "./diff-lines.js";
import { parseUnifiedDiff } from "./diff.js";
import { parsePullRequestReview, reviewNeeds } from "./pull-request-review.js";

const note = { path: "a.ts", line: 2, side: "right", lineText: "new", body: "Why?" };
const review = { url: "https://github.com/acme/web/pull/7", number: 7, headCommit: "a".repeat(40), verdict: "comment", body: "", comments: [note] };

describe("a pull request review", () => {
  it("takes only a whole review", () => {
    expect(parsePullRequestReview({ ...review, extra: "gone" })).toEqual(review);
    for (const bad of [
      null, { ...review, number: 0 }, { ...review, number: "7" }, { ...review, headCommit: "abc1234" }, { ...review, verdict: "merge" }, { ...review, comments: "none" },
      { ...review, comments: [{ ...note, side: "RIGHT" }] }, { ...review, comments: [{ ...note, line: 1.5 }] }, { ...review, comments: [{ ...note, body: "  " }] },
      { ...review, comments: Array.from({ length: 101 }, () => note) }, { ...review, body: "x".repeat(65_537) }, { ...review, comments: [] },
    ]) expect(() => parsePullRequestReview(bad)).toThrow();
  });

  it("lets an approval stand alone and asks for words otherwise", () => {
    expect(reviewNeeds({ verdict: "approve", body: "", comments: [] })).toBeUndefined();
    expect(reviewNeeds({ verdict: "comment", body: " ", comments: [] })).toMatch(/summary or a line note/);
    expect(reviewNeeds({ verdict: "request-changes", body: "", comments: [] })).toMatch(/what should change/);
    expect(reviewNeeds({ verdict: "request-changes", body: "", comments: [{ body: "This" }] })).toBeUndefined();
  });
});

describe("a place in a diff", () => {
  const files = parseUnifiedDiff("diff --git a/a.ts b/a.ts\n--- a/a.ts\n+++ b/a.ts\n@@ -4,2 +7,2 @@\n same\n-old\n+new\n");
  it("names an unchanged line by its place in the new file, from either column", () => {
    expect(diffPlace(files[0]!, 7, "right")).toEqual({ path: "a.ts", line: 7, side: "right", lineText: "same" });
    expect(diffPlace(files[0]!, 4, "left")).toEqual({ path: "a.ts", line: 7, side: "right", lineText: "same" });
    expect(diffPlace(files[0]!, 5, "left")).toEqual({ path: "a.ts", line: 5, side: "left", lineText: "old" });
    expect(diffPlace(files[0]!, 99, "right")).toBeUndefined();
  });
  it("knows a line that reads differently is not the same line", () => {
    expect(inDiff(files, { path: "a.ts", line: 8, side: "right", lineText: "new" })).toBe(true);
    expect(inDiff(files, { path: "a.ts", line: 8, side: "right", lineText: "newer" })).toBe(false);
    expect(inDiff(files, { path: "b.ts", line: 8, side: "right", lineText: "new" })).toBe(false);
  });
});
