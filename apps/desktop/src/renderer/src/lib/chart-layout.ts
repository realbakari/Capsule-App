import { chartNumber, chartPositions, chartRange, chartTicks, chartXText, type ChartSpec } from "@capsule/shared";

/*
 * Where everything in a chart goes, in pixels, for one width and text size.
 * No DOM and no React, so the arithmetic can be checked on its own.
 */

export interface ChartBox { left: number; top: number; right: number; bottom: number }
export interface ChartText { x: number; y: number; text: string; full?: string; anchor: "start" | "middle" | "end" }
export interface ChartBar { series: number; index: number; path: string }
export interface ChartDot { series: number; index: number; x: number; y: number }
export interface ChartLayout {
  width: number;
  height: number;
  plot: ChartBox;
  /** Bars run sideways when their names are too long to stand under them. */
  sideways: boolean;
  grid: Array<{ at: number; zero: boolean }>;
  valueLabels: ChartText[];
  xLabels: ChartText[];
  tipLabels: ChartText[];
  bars: ChartBar[];
  /** One path a series, broken where a value is missing. */
  lines: string[];
  areas: string[];
  dots: ChartDot[];
  /** The middle of each x value along the x axis (or down it when sideways). */
  centers: number[];
  /** The first and last values the axis shows. */
  domain: { low: number; high: number };
  /** Room each bar group owns, for the highlight behind it. */
  band: number;
}

const GAP = 2;
const RADIUS = 4;
const THICKEST = 24;
const round = (value: number) => Math.round(value * 100) / 100;

/** Close enough to lay text out with: system text averages a little over half its size. */
export function textWidth(text: string, size: number): number {
  let width = 0;
  for (const character of text) width += /[\u1100-\uffdc]/u.test(character) ? 1 : /[mwMW@%]/.test(character) ? 0.86 : /[iljtf.,:;'|! ]/.test(character) ? 0.32 : /[A-Z]/.test(character) ? 0.68 : 0.57;
  return width * size;
}

function shorten(text: string, size: number, room: number): string {
  if (textWidth(text, size) <= room) return text;
  let cut = text;
  while (cut.length > 1 && textWidth(`${cut}…`, size) > room) cut = cut.slice(0, -1);
  return `${cut.trimEnd()}…`;
}

/** A bar with its far end rounded and its foot square on the baseline. */
function barPath(from: number, to: number, side: number, thickness: number, sideways: boolean, rounded: boolean): string {
  const length = Math.abs(to - from);
  const r = rounded ? Math.min(RADIUS, length, thickness / 2) : 0;
  const way = to >= from ? 1 : -1;
  const a = round(side), b = round(side + thickness), foot = round(from), end = round(to), bend = round(to - way * r);
  return sideways
    ? `M${foot} ${a}H${bend}Q${end} ${a} ${end} ${round(a + r)}V${round(b - r)}Q${end} ${b} ${bend} ${b}H${foot}Z`
    : `M${a} ${foot}V${bend}Q${a} ${end} ${round(a + r)} ${end}H${round(b - r)}Q${b} ${end} ${b} ${bend}V${foot}Z`;
}

/** Labels in reading order, leaving out any that would touch the one before. */
function spaced(labels: ChartText[], size: number, room: number): ChartText[] {
  const kept: ChartText[] = [];
  let edge = -Infinity;
  for (const label of labels) {
    const half = textWidth(label.text, size) / 2;
    const x = Math.min(room - half, Math.max(half, label.x));
    if (x - half < edge + size) continue;
    kept.push({ ...label, x: round(x) });
    edge = x + half;
  }
  return kept;
}

export function chartLayout(spec: ChartSpec, width: number, size: number, locale?: string): ChartLayout {
  const count = spec.x.values.length;
  const texts = spec.x.values.map((value) => chartXText(value, spec.x.scale, locale));
  const [low, high] = chartRange(spec);
  const ticks = chartTicks(low, high);
  const bottomTick = ticks[0]!, topTick = ticks.at(-1)!;
  const tickTexts = ticks.map((tick) => chartNumber(tick, spec.y.unit, true, locale));
  const widestTick = Math.max(...tickTexts.map((text) => textWidth(text, size)));
  const longest = Math.max(...texts.map((text) => textWidth(text, size)));
  const upright = { left: Math.ceil(widestTick) + 10, right: width - 6 };
  const sideways = spec.type === "bar" && count <= 24 && longest + 8 > (upright.right - upright.left) / count;
  const perBand = spec.type === "bar" && !spec.stacked ? spec.series.length : 1;
  const single = spec.series.length === 1;
  const empty = { domain: { low: bottomTick, high: topTick }, bars: [], lines: [], areas: [], dots: [], tipLabels: [] };

  if (sideways) {
    const thickness = Math.min(THICKEST, perBand === 1 ? 16 : 12);
    const band = perBand * thickness + (perBand - 1) * GAP + 12;
    const names = Math.min(longest, width * 0.36);
    const room = single ? Math.max(...spec.series[0]!.values.map((value) => value === null ? 0 : textWidth(chartNumber(value, spec.y.unit, false, locale), size))) + 8 : 6;
    const plot = { left: Math.ceil(names) + 10, top: 4, right: width - Math.ceil(room), bottom: 4 + band * count };
    const across = (value: number) => plot.left + (value - bottomTick) / (topTick - bottomTick) * (plot.right - plot.left);
    const layout: ChartLayout = {
      width, height: plot.bottom + Math.ceil(size * 1.9), plot, sideways, band, ...empty,
      grid: ticks.map((tick) => ({ at: round(across(tick)), zero: tick === 0 })),
      valueLabels: spaced(ticks.map((tick, index) => ({ x: across(tick), y: round(plot.bottom + size * 1.35), text: tickTexts[index]!, anchor: "middle" })), size, width),
      centers: texts.map((_, index) => plot.top + band * (index + 0.5)),
      xLabels: texts.map((text, index) => ({ x: plot.left - 8, y: round(plot.top + band * (index + 0.5) + size * 0.35), text: shorten(text, size, names + 2), full: text, anchor: "end" })),
    };
    placeBars(spec, layout, across, thickness);
    if (single) layout.tipLabels = spec.series[0]!.values.flatMap((value, index) => value === null ? [] : [{
      x: round(across(Math.max(0, value)) + 6), y: layout.xLabels[index]!.y, text: chartNumber(value, spec.y.unit, false, locale), anchor: "start" as const,
    }]);
    if (single) withoutScale(layout, layout.plot.bottom + 4);
    return layout;
  }

  const plot = { left: upright.left, top: Math.ceil(size * 1.3), right: upright.right, bottom: Math.ceil(size * 1.3) + 184 };
  const inner = plot.right - plot.left;
  const up = (value: number) => plot.bottom - (value - bottomTick) / (topTick - bottomTick) * (plot.bottom - plot.top);
  const band = inner / count;
  const positions = chartPositions(spec);
  const first = positions[0]!, last = positions.at(-1)!;
  const spread = last - first;
  // Dots need room for half of themselves; a lone point stands in the middle.
  const inset = spec.type === "scatter" ? 8 : 5;
  const across = (position: number) => spread === 0 ? plot.left + inner / 2 : plot.left + inset + (position - first) / spread * (inner - inset * 2);
  const centers = spec.type === "bar" ? texts.map((_, index) => plot.left + band * (index + 0.5)) : positions.map(across);
  const labelY = round(plot.bottom + size * 1.45);
  const numeric = spec.x.scale === "number" && spec.type !== "bar" && spread > 0;
  const layout: ChartLayout = {
    width, height: plot.bottom + Math.ceil(size * 2), plot, sideways, band, ...empty, centers,
    grid: ticks.map((tick) => ({ at: round(up(tick)), zero: tick === 0 })),
    valueLabels: ticks.map((tick, index) => ({ x: plot.left - 8, y: round(up(tick) + size * 0.35), text: tickTexts[index]!, anchor: "end" })),
    xLabels: spaced(numeric
      ? chartTicks(first, last, Math.max(2, Math.floor(inner / 60))).filter((tick) => tick >= first && tick <= last).map((tick) => ({ x: across(tick), y: labelY, text: chartXText(tick, "number", locale), anchor: "middle" as const }))
      : texts.map((text, index) => ({ x: centers[index]!, y: labelY, text, anchor: "middle" as const })), size, width),
  };
  if (spec.type === "bar") {
    const thickness = Math.max(1, Math.min(THICKEST, (band * 0.72 - GAP * (perBand - 1)) / perBand));
    placeBars(spec, layout, up, thickness);
    if (single) {
      const labels = spec.series[0]!.values.map((value, index) => value === null ? undefined : { x: centers[index]!, y: round(value < 0 ? up(value) + size * 1.1 : up(value) - 5), text: chartNumber(value, spec.y.unit, false, locale), anchor: "middle" as const });
      if (labels.every((label) => !label || textWidth(label.text, size) + 6 <= band)) {
        layout.tipLabels = labels.filter((label) => label !== undefined);
        withoutScale(layout, layout.height);
      }
    }
    return layout;
  }
  const foot = up(Math.min(topTick, Math.max(bottomTick, 0)));
  for (const [series, entry] of spec.series.entries()) {
    let line = "", area = "", run: Array<[number, number]> = [];
    const flush = () => {
      if (!run.length) return;
      const path = run.map(([x, y], index) => `${index ? "L" : "M"}${round(x)} ${round(y)}`).join("");
      line += path;
      area += `${path}L${round(run.at(-1)![0])} ${round(foot)}L${round(run[0]![0])} ${round(foot)}Z`;
      run = [];
    };
    for (const [index, value] of entry.values.entries()) {
      if (value === null) { flush(); continue; }
      const point: [number, number] = [centers[index]!, up(value)];
      run.push(point);
      const alone = (entry.values[index - 1] ?? null) === null && (entry.values[index + 1] ?? null) === null;
      // Every point of a scatter is a mark; on a line only one with no neighbours would vanish without a dot.
      if (spec.type === "scatter" || alone) layout.dots.push({ series, index, x: round(point[0]), y: round(point[1]) });
    }
    flush();
    layout.lines.push(spec.type === "scatter" ? "" : line);
    layout.areas.push(spec.type === "area" ? area : "");
  }
  return layout;
}

/** Every bar already carries its value, so the scale and its lines would only repeat them. */
function withoutScale(layout: ChartLayout, height: number) {
  layout.grid = layout.grid.filter((line) => line.zero);
  layout.valueLabels = [];
  layout.height = height;
}

function placeBars(spec: ChartSpec, layout: ChartLayout, along: (value: number) => number, thickness: number) {
  const { sideways, centers } = layout;
  for (const [index, center] of centers.entries()) {
    if (spec.stacked) {
      let sum = 0;
      const top = spec.series.reduce((found, entry, series) => entry.values[index] ? series : found, -1);
      for (const [series, entry] of spec.series.entries()) {
        const value = entry.values[index];
        if (!value) continue;
        const from = along(sum) + (sum === 0 ? 0 : sideways ? GAP : -GAP);
        sum += value;
        const to = along(sum);
        // A slice thinner than the gap keeps a sliver, so it isn't lost.
        const end = sideways ? Math.max(to, from + 1) : Math.min(to, from - 1);
        layout.bars.push({ series, index, path: barPath(from, end, center - thickness / 2, thickness, sideways, series === top) });
      }
      continue;
    }
    const group = spec.series.length * thickness + (spec.series.length - 1) * GAP;
    for (const [series, entry] of spec.series.entries()) {
      const value = entry.values[index];
      if (value === null || value === undefined) continue;
      layout.bars.push({ series, index, path: barPath(along(0), along(value), center - group / 2 + series * (thickness + GAP), thickness, sideways, true) });
    }
  }
}

/** How high a value stands in an upright chart. */
export function chartHeightOf(layout: Pick<ChartLayout, "domain" | "plot">, value: number): number {
  const { domain: { low, high }, plot } = layout;
  return round(plot.bottom - (value - low) / (high - low) * (plot.bottom - plot.top));
}

/** The x value nearest a point in the chart, or the nearest dot of a scatter. */
export function chartNearest(spec: ChartSpec, layout: ChartLayout, x: number, y: number): { index: number; series?: number } | undefined {
  if (spec.type === "scatter") {
    let best: { index: number; series: number; far: number } | undefined;
    for (const dot of layout.dots) {
      const far = Math.hypot(dot.x - x, dot.y - y);
      if (far <= 36 && (!best || far < best.far)) best = { index: dot.index, series: dot.series, far };
    }
    return best && { index: best.index, series: best.series };
  }
  const at = layout.sideways ? y : x;
  let index = 0;
  for (const [entry, center] of layout.centers.entries()) if (Math.abs(center - at) < Math.abs(layout.centers[index]! - at)) index = entry;
  return { index };
}
