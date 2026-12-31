import { describe, expect, it } from "vitest";
import { CHART_LIMITS, chartDescription, chartNumber, chartPositions, chartRange, chartRows, chartTicks, chartXText, readChartSpec, type ChartSpec } from "./chart-spec.js";

const base = { type: "bar", title: "Tests", x: { values: ["Mon", "Tue"] }, series: [{ name: "Passed", values: [4, 6] }] };
const read = (change: object = {}): ChartSpec => {
  const result = readChartSpec(JSON.stringify({ ...base, ...change }));
  if ("problem" in result) throw new Error(result.problem);
  return result.spec;
};
const problem = (change: object | string) => {
  const result = readChartSpec(typeof change === "string" ? change : JSON.stringify({ ...base, ...change }));
  return "problem" in result ? result.problem : undefined;
};

describe("reading a chart", () => {
  it("reads the parts it knows and ignores the rest", () => {
    expect(read({ onclick: "alert(1)", y: { label: "Count", unit: "tests", max: 9 } })).toEqual({
      type: "bar", title: "Tests", stacked: false, x: { values: ["Mon", "Tue"], scale: "category" },
      y: { label: "Count", unit: "tests" }, series: [{ name: "Passed", values: [4, 6] }],
    });
  });

  it("says what is wrong with one it cannot draw", () => {
    expect(problem("{")).toContain("JSON");
    expect(problem("[]")).toContain("JSON object");
    expect(problem({ type: "pie" })).toContain("bar, line, area or scatter");
    expect(problem({ x: { values: [] } })).toContain("no x values");
    expect(problem({ series: [] })).toContain("no series");
    expect(problem({ series: [{ name: "Passed", values: [4] }] })).toBe("Passed has 1 value for 2 on the x axis.");
    expect(problem({ series: [{ name: "Passed", values: [4, "6"] }] })).toContain("not a number");
    expect(problem({ series: [{ name: "Passed", values: [null, null] }] })).toContain("empty");
    expect(problem({ type: "scatter" })).toContain("numbers or dates");
    expect(problem({ stacked: true, series: [{ name: "A", values: [1, -1] }, { name: "B", values: [1, 1] }] })).toContain("below zero");
  });

  it("refuses more than can be told apart", () => {
    const many = Array.from({ length: 7 }, (_, index) => ({ name: `S${index}`, values: [1, 2] }));
    expect(problem({ series: many })).toContain("7 series");
    expect(problem({ type: "scatter", x: { values: [1, 2] }, series: many.slice(0, 4) })).toContain("4 series");
    const wide = Array.from({ length: 61 }, (_, index) => index);
    expect(problem({ x: { values: wide }, series: [{ name: "A", values: wide }] })).toContain("61 bars");
    expect(problem(" ".repeat(CHART_LIMITS.characters + 1))).toContain("too much");
  });

  it("spaces numbers and dates by what they are, in order", () => {
    const dates = read({ type: "line", x: { values: ["2026-03-10", "2026-03-01"] } });
    expect(dates.x).toEqual({ values: ["2026-03-01", "2026-03-10"], scale: "time" });
    expect(dates.series[0]!.values).toEqual([6, 4]);
    const [first, second] = chartPositions(dates);
    expect(second! - first!).toBe(9 * 86_400_000);
    expect(chartPositions(read({ x: { values: [10, 500] } }))).toEqual([0, 1]);
  });
});

describe("drawing numbers", () => {
  it("steps in round numbers that cover the values", () => {
    expect(chartTicks(0, 93)).toEqual([0, 25, 50, 75, 100]);
    expect(chartTicks(-3, 7)).toEqual([-5, -2.5, 0, 2.5, 5, 7.5]);
    expect(chartTicks(0, 0.3)).toEqual([0, 0.1, 0.2, 0.3]);
    expect(chartTicks(5, 5).at(0)).toBeLessThan(5);
    expect(chartTicks(0, 0).length).toBeGreaterThan(1);
  });

  it("reads bars from zero and lets a high line keep its range", () => {
    const values = (type: string) => read({ type, series: [{ name: "A", values: [90, 95] }] });
    expect(chartRange(values("bar"))).toEqual([0, 95]);
    expect(chartRange(values("line"))).toEqual([90, 95]);
    expect(chartRange(read({ stacked: true, series: [{ name: "A", values: [1, 2] }, { name: "B", values: [3, null] }] }))).toEqual([0, 4]);
  });

  it("writes units the way they are read", () => {
    expect(chartNumber(1200, "$", false, "en")).toBe("$1,200");
    expect(chartNumber(-3.456, "%", false, "en")).toBe("−3.46%");
    expect(chartNumber(180, "ms", false, "en")).toBe("180 ms");
    expect(chartNumber(20_000, undefined, true, "en")).toBe("20K");
    expect(chartXText("2026-03-01", "time", "en")).toBe("Mar 1");
    expect(chartXText("2026-03", "time", "en")).toBe("Mar 2026");
  });

  it("describes itself and gives its numbers as rows", () => {
    const spec = read({ summary: "More pass each day.", x: { label: "Day", values: ["Mon", "Tue"] }, series: [{ name: "Passed", values: [4, null] }] });
    expect(chartDescription(spec)).toBe("Tests. Bar chart, 2 points. More pass each day.");
    expect(chartRows(spec)).toEqual([["Day", "Passed"], ["Mon", "4"], ["Tue", ""]]);
  });
});
