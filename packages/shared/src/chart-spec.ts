/*
 * A chart an agent writes in a reply: a fenced `chart` block holding JSON.
 * Everything here is data. Nothing in a block is run, fetched or styled, so
 * a block that is wrong is refused with a reason and shown as it was written.
 */

export type ChartType = "bar" | "line" | "area" | "scatter";
/** How the x values are spaced: evenly, or by their own number or date. */
export type ChartScale = "category" | "number" | "time";

export interface ChartSeries { name: string; values: Array<number | null> }

export interface ChartSpec {
  type: ChartType;
  title: string;
  /** One sentence saying what the chart shows. */
  summary?: string;
  /** Bars of one x value on top of each other instead of side by side. */
  stacked: boolean;
  x: { label?: string; values: Array<string | number>; scale: ChartScale };
  y: { label?: string; unit?: string };
  series: ChartSeries[];
}

/** Colours are only told apart up to these counts, and more bars than this are thinner than a line. */
export const CHART_LIMITS = { characters: 64 * 1024, series: 6, scatterSeries: 3, points: 500, bars: 60, label: 120, summary: 400 } as const;

const TYPES: readonly ChartType[] = ["bar", "line", "area", "scatter"];
const DATE = /^\d{4}-\d{2}(?:-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?)?$/;

const record = (value: unknown): Record<string, unknown> => value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};

function words(value: unknown, limit: number): string | undefined {
  if (typeof value !== "string") return undefined;
  const text = value.replace(/\s+/g, " ").trim();
  if (!text) return undefined;
  return text.length > limit ? `${text.slice(0, limit - 1).trimEnd()}…` : text;
}

const at = (value: string | number): number => typeof value === "number" ? value : Date.parse(value.replace(" ", "T"));

function scaleOf(values: Array<string | number>): ChartScale {
  if (values.every((value) => typeof value === "number")) return "number";
  return values.every((value) => typeof value === "string" && DATE.test(value) && Number.isFinite(at(value))) ? "time" : "category";
}

export function readChartSpec(text: string): { spec: ChartSpec } | { problem: string } {
  if (text.length > CHART_LIMITS.characters) return { problem: "it holds too much data." };
  let input: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(text);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return { problem: "it is not a JSON object." };
    input = parsed as Record<string, unknown>;
  } catch {
    return { problem: "its JSON has a mistake in it." };
  }
  const type = TYPES.find((entry) => entry === input.type);
  if (!type) return { problem: "its type has to be bar, line, area or scatter." };

  const xInput = Array.isArray(input.x) ? { values: input.x } : record(input.x);
  const rawX = xInput.values;
  if (!Array.isArray(rawX) || !rawX.length) return { problem: "it has no x values." };
  if (rawX.length > CHART_LIMITS.points) return { problem: `it has ${rawX.length} points, and ${CHART_LIMITS.points} is the most that can be drawn.` };
  if (type === "bar" && rawX.length > CHART_LIMITS.bars) return { problem: `it has ${rawX.length} bars, and ${CHART_LIMITS.bars} is the most that can be told apart.` };
  if (!rawX.every((value) => typeof value === "string" || (typeof value === "number" && Number.isFinite(value)))) return { problem: "an x value is neither text nor a number." };
  let xValues = (rawX as Array<string | number>).map((value) => typeof value === "string" ? words(value, CHART_LIMITS.label) ?? "" : value);
  const measured = scaleOf(xValues);
  if (type === "scatter" && measured === "category") return { problem: "a scatter chart needs numbers or dates as x values." };
  // Bars stand side by side whatever their labels are.
  const scale = type === "bar" && measured === "number" ? "category" : measured;

  if (!Array.isArray(input.series) || !input.series.length) return { problem: "it has no series." };
  const most = type === "scatter" ? CHART_LIMITS.scatterSeries : CHART_LIMITS.series;
  if (input.series.length > most) return { problem: `it has ${input.series.length} series, and ${most} is the most that can be told apart.` };
  let series: ChartSeries[] = [];
  for (const [index, raw] of input.series.entries()) {
    const entry = record(raw);
    const name = words(entry.name, CHART_LIMITS.label) ?? (input.series.length > 1 ? `Series ${index + 1}` : "Value");
    if (!Array.isArray(entry.values)) return { problem: `${name} has no values.` };
    if (entry.values.length !== xValues.length) return { problem: `${name} has ${entry.values.length} values for ${xValues.length} x values.` };
    if (!entry.values.every((value) => value === null || (typeof value === "number" && Number.isFinite(value)))) return { problem: `${name} has a value that is not a number.` };
    series.push({ name, values: entry.values as Array<number | null> });
  }
  if (!series.some((entry) => entry.values.some((value) => value !== null))) return { problem: "every value in it is empty." };
  const stacked = type === "bar" && input.stacked === true && series.length > 1;
  if (stacked && series.some((entry) => entry.values.some((value) => value !== null && value < 0))) return { problem: "stacked bars cannot hold values below zero." };

  // A line between numbers or dates runs forward, whatever order they came in.
  if (scale !== "category" && type !== "bar") {
    const order = xValues.map((_, index) => index).sort((a, b) => at(xValues[a]!) - at(xValues[b]!));
    if (order.some((from, to) => from !== to)) {
      const sorted = xValues;
      xValues = order.map((index) => sorted[index]!);
      series = series.map((entry) => ({ ...entry, values: order.map((index) => entry.values[index]!) }));
    }
  }
  const yInput = record(input.y);
  const summary = words(input.summary, CHART_LIMITS.summary);
  const xLabel = words(xInput.label, CHART_LIMITS.label);
  const yLabel = words(yInput.label, CHART_LIMITS.label);
  const unit = words(yInput.unit, 12);
  return { spec: {
    type, title: words(input.title, CHART_LIMITS.label) ?? "Chart", ...(summary ? { summary } : {}), stacked,
    x: { ...(xLabel ? { label: xLabel } : {}), values: xValues, scale },
    y: { ...(yLabel ? { label: yLabel } : {}), ...(unit ? { unit } : {}) },
    series,
  } };
}

/** Where each x value stands: its number, its time, or its place in the row. */
export function chartPositions(spec: Pick<ChartSpec, "x" | "type">): number[] {
  return spec.x.values.map((value, index) => spec.x.scale === "category" || spec.type === "bar" ? index : at(value));
}

/** Round steps that cover the range, so an axis reads 0, 25, 50 and not 0, 23, 46. */
export function chartTicks(low: number, high: number, about = 4): number[] {
  if (low === high) {
    const room = Math.abs(low) || 1;
    low = low < 0 ? low - room / 2 : Math.max(0, low - room / 2);
    high += room / 2;
  }
  const rough = (high - low) / Math.max(1, about);
  const size = 10 ** Math.floor(Math.log10(rough));
  const step = size * ([1, 2, 2.5, 5, 10].find((factor) => rough <= size * factor * 1.0001) ?? 10);
  const first = Math.floor(low / step + 1e-9);
  const last = Math.ceil(high / step - 1e-9);
  return Array.from({ length: last - first + 1 }, (_, index) => Number(((first + index) * step).toPrecision(12)));
}

/** The values the y axis has to cover. Bars and areas are read from zero, so they always reach it. */
export function chartRange(spec: ChartSpec): [number, number] {
  const values = spec.stacked
    ? spec.x.values.map((_, index) => spec.series.reduce((sum, entry) => sum + (entry.values[index] ?? 0), 0))
    : spec.series.flatMap((entry) => entry.values.filter((value): value is number => value !== null));
  const low = Math.min(...values);
  const high = Math.max(...values);
  if (spec.type === "bar" || spec.type === "area") return [Math.min(0, low), Math.max(0, high)];
  // A line far above zero keeps its own range; one near it starts there.
  return low > 0 && low < high * 0.4 ? [0, high] : [low, high];
}

const CURRENCY = /^\p{Sc}$/u;

/** A value with its unit: $1,200, 42%, 180 ms. `short` is for an axis: 12K. */
export function chartNumber(value: number, unit?: string, short = false, locale?: string): string {
  const size = Math.abs(value);
  const text = new Intl.NumberFormat(locale, short && size >= 10_000
    ? { notation: "compact", maximumFractionDigits: 1 }
    : { maximumFractionDigits: size >= 100 ? 1 : size >= 1 || size === 0 ? 2 : 4 }).format(size);
  const sign = value < 0 ? "−" : "";
  if (!unit) return `${sign}${text}`;
  if (CURRENCY.test(unit)) return `${sign}${unit}${text}`;
  return `${sign}${text}${/^[%°]/.test(unit) ? "" : " "}${unit}`;
}

/** An x value as people read it. A date without a time is that date everywhere. */
export function chartXText(value: string | number, scale: ChartScale, locale?: string): string {
  if (scale === "number" && typeof value === "number") return chartNumber(value, undefined, false, locale);
  if (scale !== "time" || typeof value !== "string") return String(value);
  const dayOnly = value.length <= 10;
  return new Intl.DateTimeFormat(locale, value.length === 7
    ? { month: "short", year: "numeric", timeZone: "UTC" }
    : dayOnly ? { day: "numeric", month: "short", timeZone: "UTC" }
      : { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }).format(at(value));
}

/** The chart in a sentence, for a reader who does not see it. */
export function chartDescription(spec: ChartSpec): string {
  const count = spec.x.values.length;
  const kind = `${spec.stacked ? "Stacked bar" : `${spec.type[0]!.toUpperCase()}${spec.type.slice(1)}`} chart`;
  const parts = spec.series.length > 1 ? `${spec.series.length} series, ` : "";
  return `${spec.title}. ${kind}, ${parts}${count} ${count === 1 ? "point" : "points"}.${spec.summary ? ` ${spec.summary}` : ""}`;
}

/** The numbers as rows a spreadsheet takes when pasted. */
export function chartRows(spec: ChartSpec): string[][] {
  return [
    [spec.x.label ?? "", ...spec.series.map((entry) => spec.y.unit ? `${entry.name} (${spec.y.unit})` : entry.name)],
    ...spec.x.values.map((value, index) => [String(value), ...spec.series.map((entry) => entry.values[index] === null ? "" : String(entry.values[index]))]),
  ];
}
