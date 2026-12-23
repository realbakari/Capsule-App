import { expect, it } from "vitest";
import { OpenedRows } from "./opened";

it("remembers what was opened until another conversation opens", () => {
  const rows = new OpenedRows();
  rows.enter("a");
  rows.set("turn:1", true); rows.set("turn:2", false);
  rows.enter("a");
  expect([rows.get("turn:1"), rows.get("turn:2"), rows.get("turn:3")]).toEqual([true, false, undefined]);
  rows.enter("b");
  expect(rows.get("turn:1")).toBeUndefined();
});

it("forgets the oldest once it is full", () => {
  const rows = new OpenedRows();
  for (let index = 0; index <= 500; index++) rows.set(String(index), true);
  expect(rows.get("0")).toBeUndefined();
  expect(rows.get("500")).toBe(true);
});
