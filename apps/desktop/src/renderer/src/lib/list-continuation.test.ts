import { describe, expect, it } from "vitest";
import { continueList } from "./list-continuation";

const press = (text: string) => {
  const at = text.indexOf("|");
  const value = text.replace("|", "");
  const edit = continueList(value, at);
  return edit && value.slice(0, edit.start) + edit.text + "|" + value.slice(edit.end);
};

describe("continueList", () => {
  it.each([
    ["- one|", "- one\n- |"],
    ["  * one|", "  * one\n  * |"],
    ["9. nine|", "9. nine\n10. |"],
    ["2) two|", "2) two\n3) |"],
    ["- [x] done|", "- [x] done\n- [ ] |"],
    ["- one| two", "- one\n- | two"],
    ["- one\n- |", "- one\n|"],
    ["1. one\n2. |", "1. one\n|"],
  ])("%j becomes %j", (before, after) => expect(press(before)).toBe(after));

  it.each(["plain|", "-|", "-no space|", "```\n- code|", "3.14|"])("leaves %j to an ordinary new line", (text) => expect(press(text)).toBeUndefined());
});
