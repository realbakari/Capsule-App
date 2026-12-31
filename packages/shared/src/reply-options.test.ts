import { expect, it } from "vitest";
import { readOptions } from "./reply-options.js";
import { VISUAL_REPLIES_GUIDE } from "./visual-replies.js";

const TWO = "# Local file (recommended)\nWorks with no account.\nOpens at once.\n+ Nothing to set up\n- Stays on one computer\n\n# Sync service\n- Needs a server";

it("reads each option with what it gains and costs", () => {
  expect(readOptions(TWO)).toEqual([
    { name: "Local file", recommended: true, about: "Works with no account. Opens at once.", gains: ["Nothing to set up"], costs: ["Stays on one computer"] },
    { name: "Sync service", about: "", gains: [], costs: ["Needs a server"] },
  ]);
});

it("reads what has arrived so far, at every character", () => {
  for (let end = 3; end <= TWO.length; end += 1) expect(readOptions(TWO.slice(0, end))?.[0]?.name).toMatch(/^L/);
});

it("leaves other lines to be shown as they are", () => {
  expect(readOptions("verbose = true\n# colors")).toBeUndefined();
  expect(readOptions("")).toBeUndefined();
  expect(readOptions("# a\n# b\n# c\n# d\n# e")).toBeUndefined();
});

it("tells agents about options that can be drawn", () => {
  const example = VISUAL_REPLIES_GUIDE.split("\n");
  const start = example.findIndex((line) => line.startsWith("# "));
  expect(readOptions(example.slice(start, start + 6).join("\n"))).toHaveLength(2);
});
