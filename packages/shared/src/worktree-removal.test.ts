import { expect, it } from "vitest";
import { removalNeedsAsking, worktreeRemovalSentences, type WorktreeRemoval } from "./worktree-removal.js";

const clean: WorktreeRemoval = { path: "/work/one", uncommitted: [], uncommittedCount: 0, localFiles: [], localCount: 0, rebuilt: [] };

it("says what stays, what can be got back and what is deleted", () => {
  expect(worktreeRemovalSentences({ ...clean, localFiles: [".env", "data/", "a.key", "b.key"], localCount: 6, rebuilt: ["node_modules", "dist"], busyTerminals: 1 })).toEqual([
    "Its worktree folder is removed. Commits stay on its branch.",
    ".env, data/, a.key and 3 more are not in Git and move to the Trash.",
    "node_modules and dist are deleted.",
    "A program is still running in its terminal and will be stopped.",
  ]);
  expect(worktreeRemovalSentences({ ...clean, localFiles: [".env"], localCount: 1 })[1]).toBe(".env is not in Git and moves to the Trash.");
});

it("says where uncommitted work stays, and stops no program there", () => {
  expect(worktreeRemovalSentences({ ...clean, keeps: "It has 2 uncommitted files.", uncommitted: ["a.ts", "b.ts"], uncommittedCount: 2, localFiles: [".env"], localCount: 1, busyTerminals: 2 }))
    .toEqual(["Its folder stays at /work/one. It has 2 uncommitted files (a.ts and b.ts)."]);
});

it("asks only when something local is at stake", () => {
  expect(removalNeedsAsking(undefined)).toBe(false);
  expect(removalNeedsAsking({ ...clean, rebuilt: ["node_modules"] })).toBe(false);
  expect(removalNeedsAsking({ ...clean, keeps: "It has 1 uncommitted file." })).toBe(true);
  expect(removalNeedsAsking({ ...clean, localCount: 1 })).toBe(true);
  expect(removalNeedsAsking({ ...clean, busyTerminals: 1 })).toBe(true);
});
