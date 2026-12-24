import { describe, expect, it } from "vitest";
import { readChartSpec } from "./chart-spec.js";
import { readMockup, VISUAL_REPLIES_GUIDE } from "./visual-replies.js";

describe("mockups", () => {
  it("draws only HTML that asks for it", () => {
    expect(readMockup("html")).toBeUndefined();
    expect(readMockup("html previewer")).toBeUndefined();
    expect(readMockup("js preview")).toBeUndefined();
    expect(readMockup("html preview")).toEqual({ height: 360 });
  });

  it("keeps the height within what a reply can hold", () => {
    expect(readMockup('html preview height=420 title="Sign in"')).toEqual({ height: 420, title: "Sign in" });
    expect(readMockup("html preview height=9000")?.height).toBe(640);
    expect(readMockup("html preview height=1")?.height).toBe(120);
  });
});

it("tells agents about a chart that can be drawn", () => {
  const example = VISUAL_REPLIES_GUIDE.split("\n").find((line) => line.startsWith("{"))!;
  expect(readChartSpec(example)).toHaveProperty("spec");
});
