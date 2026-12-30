import { afterEach, expect, it } from "vitest";
import { clearReviewComments, clearReviewDrafts, reviewComments, reviewCommentsBlock, reviewDrafts, saveReviewDraft, startReviewDraft } from "./review-comments";

afterEach(() => { clearReviewComments("t"); clearReviewDrafts("t"); });

const at = (line: number, side: "left" | "right" = "right", path = "a.ts") => ({ path, line, side, lineText: `line ${line}` });

it("stretches the open note to another line, either way, and names every line it covers", () => {
  startReviewDraft("t", at(5));
  startReviewDraft("t", at(9), true);
  startReviewDraft("t", at(3), true);
  expect(reviewDrafts("t")).toMatchObject([{ from: 3, line: 9, lineText: "line 9" }]);
  saveReviewDraft("t", reviewDrafts("t")[0]!.id, "Split this up");
  expect(reviewCommentsBlock(reviewComments("t"))).toBe("Review comments:\n- a.ts:3-9 — Split this up");
});

it("starts a note of its own where no open one can reach", () => {
  startReviewDraft("t", at(5));
  startReviewDraft("t", at(7, "left"), true);
  startReviewDraft("t", at(7, "right", "b.ts"), true);
  expect(reviewDrafts("t").map((draft) => [draft.path, draft.side, draft.from, draft.line])).toEqual([["a.ts", "right", undefined, 5], ["a.ts", "left", undefined, 7], ["b.ts", "right", undefined, 7]]);
});
