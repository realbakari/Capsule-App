import { describe, expect, it } from "vitest";
import { readChartSpec, type ChartSpec } from "@capsule/shared";
import { chartHeightOf, chartLayout, chartNearest, textWidth } from "./chart-layout";

function spec(input: object): ChartSpec {
  const read = readChartSpec(JSON.stringify({ title: "Test", ...input }));
  if ("problem" in read) throw new Error(read.problem);
  return read.spec;
}
const names = ["Type checking", "Desktop renderer bundle", "Unit tests", "Native modules"];

describe("a chart's layout", () => {
  it("lays bars on their side when their names do not fit under them", () => {
    const bars = spec({ type: "bar", x: { values: names }, series: [{ name: "A", values: [4, 3, 2, 1] }] });
    const narrow = chartLayout(bars, 360, 12, "en"), wide = chartLayout(bars, 900, 12, "en");
    expect([narrow.sideways, wide.sideways]).toEqual([true, false]);
    // Each bar says its value, so there is no scale to repeat it.
    expect(narrow.tipLabels.map((label) => label.text)).toEqual(["4", "3", "2", "1"]);
    expect(narrow.valueLabels).toEqual([]);
    for (const label of narrow.tipLabels) expect(label.x + textWidth(label.text, 12)).toBeLessThanOrEqual(360);
  });

  it("keeps every x label apart and inside the chart", () => {
    const days = Array.from({ length: 60 }, (_, index) => new Date(Date.UTC(2026, 0, index + 1)).toISOString().slice(0, 10));
    const line = chartLayout(spec({ type: "line", x: { values: days }, series: [{ name: "A", values: days.map((_, index) => index) }] }), 420, 12, "en");
    expect(line.xLabels.length).toBeGreaterThan(2);
    line.xLabels.forEach((label, index) => {
      const half = textWidth(label.text, 12) / 2;
      expect(label.x - half).toBeGreaterThanOrEqual(-0.01);
      expect(label.x + half).toBeLessThanOrEqual(420.01);
      const before = line.xLabels[index - 1];
      if (before) expect(label.x - half).toBeGreaterThan(before.x + textWidth(before.text, 12) / 2);
    });
  });

  it("breaks a line at a missing value and marks a point with no neighbours", () => {
    const line = chartLayout(spec({ type: "line", x: { values: ["a", "b", "c", "d", "e"] }, series: [{ name: "A", values: [1, 2, null, 4, null] }] }), 600, 12);
    expect(line.lines[0]!.match(/M/g)).toHaveLength(2);
    expect(line.dots.map((dot) => dot.index)).toEqual([3]);
  });

  it("hangs a negative bar from zero", () => {
    const bars = chartLayout(spec({ type: "bar", x: { values: ["a", "b"] }, series: [{ name: "A", values: [-4, 2] }, { name: "B", values: [1, 1] }] }), 600, 12);
    const zero = bars.grid.find((line) => line.zero)!.at;
    expect(chartHeightOf(bars, 0)).toBe(zero);
    expect(chartHeightOf(bars, -4)).toBeGreaterThan(zero);
    expect(bars.bars[0]!.path).toContain(` ${zero}V`);
  });

  it("finds the value under the pointer", () => {
    const line = spec({ type: "line", x: { values: [0, 1, 10] }, series: [{ name: "A", values: [1, 2, 3] }] });
    const drawn = chartLayout(line, 600, 12);
    expect(chartNearest(line, drawn, drawn.centers[1]! + 3, 0)).toEqual({ index: 1 });
    const dots = spec({ type: "scatter", x: { values: [0, 10] }, series: [{ name: "A", values: [1, 9] }] });
    const scatter = chartLayout(dots, 600, 12);
    expect(chartNearest(dots, scatter, scatter.dots[1]!.x - 5, scatter.dots[1]!.y)).toEqual({ index: 1, series: 0 });
    expect(chartNearest(dots, scatter, 300, 100)).toBeUndefined();
  });
});
