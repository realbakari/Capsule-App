import { expect, it } from "vitest";
import { changedFiles, discardWording } from "./discard";
import { clampSidebarWidth } from "./panel-resize";
import { SingleFlight } from "./single-flight";
import { applyTagEdit } from "./tag-edits";

it("joins a second press while the first is running, and starts again after a failure", async () => {
  const flights = new SingleFlight();
  let runs = 0;
  let finish!: () => void;
  const work = () => { runs += 1; return new Promise<void>((resolve) => { finish = resolve; }); };
  const first = flights.run("create", work);
  const second = flights.run("create", work);
  expect(second).toBe(first);
  expect(runs).toBe(1);
  finish();
  await first;
  expect(flights.has("create")).toBe(false);
  await expect(flights.run("create", () => { throw new Error("no"); })).rejects.toThrow("no");
  expect(flights.has("create")).toBe(false);
});

it("says a file Git has no copy of goes to the Trash, and that staged edits go too", () => {
  expect(discardWording("notes.md", "??")).toMatchObject({ title: "Delete “notes.md”?", detail: expect.stringContaining("Trash") });
  expect(discardWording("new.ts", "AM")).toMatchObject({ title: "Delete “new.ts”?", detail: expect.stringContaining("staged copy") });
  expect(discardWording("app.ts", "MM").detail).toContain("Staged edits are removed too");
  expect(discardWording("app.ts", undefined).detail).toMatch(/staged edits.*Trash/);
});

it.each(["AA", "AU"])("does not promise the Trash for a conflicted file the last commit holds (%s)", (code) => {
  expect(discardWording("notes.md", code)).toMatchObject({ title: "Discard changes to “notes.md”?", confirmLabel: "Discard", detail: expect.stringContaining("cannot be undone") });
  expect(discardWording("notes.md", code).detail).not.toContain("Trash");
});

it("matches a turn's path to Git's without guessing between two files", () => {
  const files = [{ path: "app/README.md" }, { path: "app/src/a.ts" }, { path: "README.md" }];
  expect(changedFiles(files, "src/a.ts")).toEqual(["app/src/a.ts"]);
  expect(changedFiles(files, "README.md")).toEqual(["app/README.md", "README.md"]);
  expect(changedFiles(files, "ADME.md")).toEqual([]);
});

it("applies a tag edit to the tags a thread has now", () => {
  expect(applyTagEdit(["one", "two"], { add: ["three"] })).toEqual(["one", "three", "two"]);
  expect(applyTagEdit(["one", "two", "three"], { remove: ["one"] })).toEqual(["three", "two"]);
});

it("keeps the sidebar within its width limits", () => {
  expect([clampSidebarWidth(10), clampSidebarWidth(280.4), clampSidebarWidth(900)]).toEqual([220, 280, 352]);
});
