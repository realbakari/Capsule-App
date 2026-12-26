import { describe, expect, it } from "vitest";
import { bulkRemovalDetail, extendThreads, keepThreads, NO_THREADS, toggleThread } from "./thread-selection";

const order = ["a", "b", "c", "d"];

describe("picking conversations", () => {
  it("adds and takes out one at a time", () => {
    const two = toggleThread(toggleThread(NO_THREADS, "a"), "c");
    expect(two).toEqual({ ids: ["a", "c"], anchor: "c" });
    expect(toggleThread(two, "a").ids).toEqual(["c"]);
    expect(toggleThread(NO_THREADS, "c", "a").ids).toEqual(["a", "c"]);
    expect(toggleThread(two, "d", "b").ids).toEqual(["a", "c", "d"]);
    expect(toggleThread(NO_THREADS, "a", "a").ids).toEqual(["a"]);
  });

  it("covers the rows between, in either direction, from where it started", () => {
    const from = toggleThread(NO_THREADS, "c");
    expect(extendThreads(from, order, "a")).toEqual({ ids: ["a", "b", "c"], anchor: "c" });
    expect(extendThreads(extendThreads(from, order, "a"), order, "d")).toEqual({ ids: ["c", "d"], anchor: "c" });
    expect(extendThreads(NO_THREADS, order, "c", "b")).toEqual({ ids: ["b", "c"], anchor: "b" });
    expect(extendThreads(NO_THREADS, order, "c", "hidden").ids).toEqual(["c"]);
  });

  it("lets go of rows that left the list", () => {
    const picked = { ids: ["a", "b"], anchor: "a" };
    expect(keepThreads(picked, () => true)).toBe(picked);
    expect(keepThreads(picked, (id) => id === "b").ids).toEqual(["b"]);
    expect(keepThreads(picked, () => false)).toBe(NO_THREADS);
  });
});

it("names each conversation whose folder needs a second look, and counts the rest", () => {
  const clean = { path: "/w/a", uncommitted: [], uncommittedCount: 0, localFiles: [], localCount: 0, rebuilt: [] };
  const secret = { ...clean, localFiles: [".env"], localCount: 1 };
  const detail = bulkRemovalDetail([
    { title: "Plain", worktree: false }, { title: "Clean", worktree: true, removal: clean },
    ...["One", "Two", "Three", "Four"].map((title) => ({ title, worktree: true, removal: secret })),
  ]);
  expect(detail).toContain("1 worktree folder is removed. Commits stay on its branch.");
  expect(detail).toContain("“One”: Its worktree folder is removed. Commits stay on its branch. .env is not in Git and moves to the Trash.");
  expect(detail).toContain("1 more has a folder that stays");
  expect(detail).not.toContain("Four");
  expect(bulkRemovalDetail([{ title: "Lost", worktree: true, unread: "The folder is gone." }])).toContain("“Lost”: its folder could not be checked. The folder is gone.");
  expect(bulkRemovalDetail([{ title: "Plain", worktree: false }])).toBe("Their messages and runs are removed. This cannot be undone.");
});
