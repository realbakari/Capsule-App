import { memo, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { chartDescription, chartNumber, chartRows, chartXText, readChartSpec, type ChartSpec } from "@capsule/shared";
import { chartHeightOf, chartLayout, chartNearest } from "../../lib/chart-layout";
import { CodeBlock } from "./CodeBlock";
import { CopyButton } from "./CopyButton";
import "./markdown-media.css";
import "./chart.css";

type Spot = { index: number; series?: number; keyboard?: boolean };

/* A series named for an outcome takes that outcome's color, so what failed is never drawn green. */
const OUTCOMES = [[/^(pass(ed|es|ing)?|succe(eded|ss))$/i, "good"], [/^(fail(ed|s|ures?|ing)?|errors?)$/i, "bad"], [/^(skipped|pending|cancell?ed)$/i, "idle"]] as const;
const hue = (spec: ChartSpec, series: number) => OUTCOMES.find(([name]) => name.test(spec.series[series]?.name ?? ""))?.[1] ?? series + 1;

/** The text size the plot is laid out for, and the room it has. Both follow the window and the reader's text size. */
function usePlotSize() {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 640, text: 12 });
  useLayoutEffect(() => {
    const node = ref.current;
    if (!node) return;
    const measure = () => {
      const width = Math.floor(node.clientWidth);
      const text = Number.parseFloat(getComputedStyle(node).fontSize) || 12;
      if (width > 0) setSize((current) => current.width === width && current.text === text ? current : { width, text });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  return { ref, ...size };
}

function Readout({ spec, spot }: { spec: ChartSpec; spot: Spot }) {
  const shown = spec.series.map((entry, series) => ({ ...entry, series })).filter((entry) => spot.series === undefined || entry.series === spot.series);
  return <>
    <span className="md-chart-tip-x">{chartXText(spec.x.values[spot.index]!, spec.x.scale)}</span>
    {shown.map((entry) => {
      const value = entry.values[spot.index];
      return <span className="md-chart-tip-row" key={entry.series}>
        {spec.series.length > 1 && <i className="md-chart-key" data-series={hue(spec, entry.series)} aria-hidden />}
        <strong>{value === null || value === undefined ? "No value" : chartNumber(value, spec.y.unit)}</strong>
        {spec.series.length > 1 && <span>{entry.name}</span>}
      </span>;
    })}
  </>;
}

function spoken(spec: ChartSpec, spot: Spot): string {
  const parts = spec.series.flatMap((entry, series) => {
    if (spot.series !== undefined && spot.series !== series) return [];
    const value = entry.values[spot.index];
    return [`${spec.series.length > 1 ? `${entry.name} ` : ""}${value === null || value === undefined ? "no value" : chartNumber(value, spec.y.unit)}`];
  });
  return `${chartXText(spec.x.values[spot.index]!, spec.x.scale)}: ${parts.join(", ")}`;
}

function Plot({ spec }: { spec: ChartSpec }) {
  const { ref, width, text } = usePlotSize();
  const layout = useMemo(() => chartLayout(spec, width, text), [spec, width, text]);
  const [spot, setSpot] = useState<Spot>();
  const hint = useId();
  const { plot, sideways } = layout;
  /* Reading order for the arrow keys: along the x values, and dot by dot in a scatter. */
  const stops = useMemo<Spot[]>(() => spec.type === "scatter"
    ? [...layout.dots].sort((a, b) => a.x - b.x || a.series - b.series).map(({ index, series }) => ({ index, series }))
    : spec.x.values.map((_, index) => ({ index })), [layout, spec]);

  const point = (event: PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    setSpot(chartNearest(spec, layout, event.clientX - box.left, event.clientY - box.top));
  };
  const key = (event: KeyboardEvent) => {
    const now = spot ? stops.findIndex((stop) => stop.index === spot.index && stop.series === spot.series) : -1;
    const next = event.key === "ArrowRight" || (sideways && event.key === "ArrowDown") ? Math.min(stops.length - 1, now + 1)
      : event.key === "ArrowLeft" || (sideways && event.key === "ArrowUp") ? Math.max(0, now < 0 ? stops.length - 1 : now - 1)
        : event.key === "Home" ? 0 : event.key === "End" ? stops.length - 1 : undefined;
    if (event.key === "Escape" && spot) { event.preventDefault(); event.stopPropagation(); setSpot(undefined); return; }
    if (next === undefined || event.metaKey || event.ctrlKey || event.altKey) return;
    event.preventDefault();
    setSpot({ ...stops[next]!, keyboard: true });
  };

  const center = spot ? layout.centers[spot.index]! : 0;
  const marks = spot && spec.type !== "bar"
    ? spec.series.flatMap((entry, series) => {
      const value = entry.values[spot.index];
      if (value === null || value === undefined || (spot.series !== undefined && spot.series !== series)) return [];
      return [{ series, x: center, y: chartHeightOf(layout, value) }];
    })
    : [];
  // Bars that print their name and value have nothing left to say.
  const tells = !layout.tipLabels.length || layout.xLabels.length < spec.x.values.length || layout.xLabels.some((label) => label.full && label.full !== label.text);
  const tipX = sideways ? plot.left + (plot.right - plot.left) / 2 : center;
  /* Bars on their side swap the axes, so the captions swap with them. */
  const above = sideways ? spec.x.label : spec.y.label;
  const below = sideways ? spec.y.label : spec.x.label;
  return <>
  {(spec.series.length > 1 || above) && <div className="md-chart-legend">
    {above && <span className="md-chart-axis">{above}</span>}
    {spec.series.length > 1 && <ul aria-label="Series">{spec.series.map((entry, index) => <li key={index}>
      <i className="md-chart-key" data-shape={spec.type === "bar" || spec.type === "area" ? "block" : spec.type === "scatter" ? "dot" : undefined} data-series={hue(spec, index)} aria-hidden />{entry.name}
    </li>)}</ul>}
  </div>}
  <div className="md-chart-plot" ref={ref} tabIndex={0} role="group" aria-label={chartDescription(spec)} aria-describedby={hint}
    onPointerMove={point} onPointerLeave={() => setSpot((current) => current?.keyboard ? current : undefined)} onKeyDown={key} onBlur={() => setSpot(undefined)}>
    <span className="sr-only" id={hint}>Use the arrow keys to read each value, or open the table.</span>
    <span className="sr-only" aria-live="polite">{spot?.keyboard ? spoken(spec, spot) : ""}</span>
    <svg width={layout.width} height={layout.height} viewBox={`0 0 ${layout.width} ${layout.height}`} aria-hidden="true">
      {spot && spec.type === "bar" && <rect className="md-chart-band"
        {...(sideways ? { x: plot.left, y: center - layout.band / 2, width: plot.right - plot.left, height: layout.band } : { x: center - layout.band / 2, y: plot.top, width: layout.band, height: plot.bottom - plot.top })} />}
      {layout.grid.map((line) => <line key={line.at} className="md-chart-grid" data-zero={line.zero || undefined}
        {...(sideways ? { x1: line.at, x2: line.at, y1: plot.top, y2: plot.bottom } : { x1: plot.left, x2: plot.right, y1: line.at, y2: line.at })} />)}
      {spot && spec.type !== "bar" && spec.type !== "scatter" && <line className="md-chart-cross" x1={center} x2={center} y1={plot.top} y2={plot.bottom} />}
      {layout.areas.map((path, series) => path && <path key={`area-${series}`} className="md-chart-area" data-series={hue(spec, series)} d={path} />)}
      {layout.bars.map((bar) => <path key={`${bar.series}-${bar.index}`} className="md-chart-bar" data-series={hue(spec, bar.series)} d={bar.path} />)}
      {layout.lines.map((path, series) => path && <path key={`line-${series}`} className="md-chart-line" data-series={hue(spec, series)} d={path} />)}
      {layout.dots.map((dot) => <circle key={`dot-${dot.series}-${dot.index}`} className="md-chart-dot" data-series={hue(spec, dot.series)} cx={dot.x} cy={dot.y} r={4} />)}
      {marks.map((mark) => <circle key={`mark-${mark.series}`} className="md-chart-dot" data-series={hue(spec, mark.series)} cx={mark.x} cy={mark.y} r={5} />)}
      {[...layout.valueLabels, ...layout.xLabels].map((label, index) => <text key={index} className="md-chart-label" x={label.x} y={label.y} textAnchor={label.anchor}>{label.text}</text>)}
      {layout.tipLabels.map((label, index) => <text key={index} className="md-chart-value" x={label.x} y={label.y} textAnchor={label.anchor}>{label.text}</text>)}
    </svg>
    {spot && tells && <div className="md-chart-tip" aria-hidden="true" data-side={tipX > layout.width / 2 ? "left" : "right"}
      style={{ left: tipX, top: sideways ? Math.max(0, center + layout.band / 2) : plot.top }}>
      <Readout spec={spec} spot={spot} />
    </div>}
  </div>
  {below && <span className="md-chart-axis md-chart-axis--x">{below}</span>}
  </>;
}

function Table({ spec }: { spec: ChartSpec }) {
  return <div className="md-chart-table" tabIndex={0} role="group" aria-label={`${spec.title} as a table`}>
    <table>
      <thead><tr><th scope="col">{spec.x.label ?? ""}</th>{spec.series.map((entry, index) => <th scope="col" key={index}>{entry.name}</th>)}</tr></thead>
      <tbody>{spec.x.values.map((value, index) => <tr key={index}>
        <th scope="row">{chartXText(value, spec.x.scale)}</th>
        {spec.series.map((entry, series) => {
          const cell = entry.values[index];
          return <td key={series}>{cell === null || cell === undefined ? "–" : chartNumber(cell, spec.y.unit)}</td>;
        })}
      </tr>)}</tbody>
    </table>
  </div>;
}

/** A `chart` block, drawn from its data once the fence is closed. What can't be drawn stays readable, with the reason. */
export const ChartBlock = memo(function ChartBlock({ code, closed }: { code: string; closed: boolean }) {
  const read = useMemo(() => closed ? readChartSpec(code) : undefined, [closed, code]);
  const [table, setTable] = useState(false);
  if (!read) return <CodeBlock code={code} language="chart" closed={closed} />;
  if ("problem" in read) return <div className="md-diagram-failed">
    <p className="md-media-note" role="note">This chart could not be drawn: {read.problem}</p>
    <CodeBlock code={code} language="json" />
  </div>;
  const { spec } = read;
  return <figure className="md-chart" aria-label={spec.title}>
    <div className="md-chart-head">
      <figcaption>
        <div className="md-chart-title">{spec.title}</div>
        {spec.summary && <div className="md-chart-summary">{spec.summary}</div>}
      </figcaption>
      <span className="md-diagram-tools">
        <button type="button" className="md-media-button" onClick={() => setTable((value) => !value)}>{table ? "Chart" : "Table"}</button>
        <CopyButton text={chartRows(spec).map((row) => row.join("\t")).join("\n")} label="Copy the numbers" />
      </span>
    </div>
    {table ? <Table spec={spec} /> : <Plot spec={spec} />}
  </figure>;
});
