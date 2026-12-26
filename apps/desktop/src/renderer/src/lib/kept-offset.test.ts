import { expect, it } from "vitest";
import { keptOffset } from "./kept-offset";

it("keeps a cursor on its text when the text around it changes", () => {
  const at = (before: string, after: string, mark: string) => after.slice(keptOffset(before, after, before.indexOf(mark)));
  expect(at("one\ntwo\n", "zero\none\ntwo\n", "two")).toBe("two\n");
  expect(at("one\ntwo\n", "one\ntwo\nthree\n", "one")).toBe("one\ntwo\nthree\n");
  expect(keptOffset("one\ntwo\nthree\n", "one\nthree\n", 6)).toBe(5);
  expect(keptOffset("abc", "", 2)).toBe(0);
  expect(keptOffset("", "abc", 0)).toBe(0);
});
