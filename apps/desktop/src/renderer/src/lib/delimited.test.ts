import { expect, it } from "vitest";
import { delimitedRows } from "./delimited";

it("reads quoted cells, line breaks inside them, and Windows line endings", () => {
  expect(delimitedRows('\uFEFFname,note\r\n"Lee, A","said ""hi""\nthen left"\r\n,\r\nb,', false)).toEqual([["name", "note"], ["Lee, A", 'said "hi"\nthen left'], ["b", ""]]);
});
it("reads tabs, and semicolons where the heading uses them", () => {
  expect(delimitedRows("a\tb,c\n1\t2", true)).toEqual([["a", "b,c"], ["1", "2"]]);
  expect(delimitedRows("a;b\n1,5;2", false)).toEqual([["a", "b"], ["1,5", "2"]]);
});
