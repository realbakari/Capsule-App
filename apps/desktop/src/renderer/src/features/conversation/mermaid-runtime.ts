import mermaid from "mermaid";
import type { SurfaceTheme } from "../../lib/surface-theme";

/** A style sheet colour as Mermaid can read it: it knows no variables and only the older ways to write one, so a pixel is painted and read back. */
function colour(css: string): string {
  const probe = document.body.appendChild(document.createElement("i"));
  probe.style.color = css;
  const pen = document.createElement("canvas").getContext("2d")!;
  pen.fillStyle = getComputedStyle(probe).color;
  probe.remove();
  pen.fillRect(0, 0, 1, 1);
  const [red, green, blue] = pen.getImageData(0, 0, 1, 1).data;
  return `rgb(${red}, ${green}, ${blue})`;
}

/** The diagram's colours are the reply's own: one grey for boxes, and the chart colours where parts must be told apart. */
function themeVariables(): Record<string, string | boolean> {
  const all = (css: string, ...names: string[]) => Object.fromEntries(names.map((name) => [name, colour(css)]));
  const ink = (share: number) => `color-mix(in srgb, var(--code-text) ${share}%, var(--code-bg))`;
  const parts = Array.from({ length: 12 }, (_, index) => {
    const series = `var(--chart-${index % 6 + 1})`;
    const tint = `color-mix(in srgb, ${series} ${index < 6 ? 50 : 25}%, var(--code-bg))`;
    return { ...all(tint, `pie${index + 1}`, `cScale${index}`, `cScaleInv${index}`), ...all("var(--code-text)", `cScaleLabel${index}`, `gitBranchLabel${index}`), ...all(series, `git${index}`) };
  });
  return Object.assign({
    // Its own outline runs from light to nothing, so half of every box is missing.
    useGradient: false,
    fontSize: "14px",
    pieTitleTextSize: "16px", pieSectionTextSize: "13px", pieLegendTextSize: "14px",
    pieOpacity: "1", pieOuterStrokeWidth: "0px",
  },
  all("var(--code-text)", "textColor", "nodeTextColor", "titleColor", "labelColor", "noteTextColor", "pieTitleTextColor", "pieLegendTextColor", "pieSectionTextColor", "commitLabelColor",
    "taskTextColor", "taskTextLightColor", "taskTextDarkColor", "taskTextOutsideColor"),
  all("var(--code-muted)", "lineColor", "arrowheadColor", "transitionColor"),
  all("var(--code-bg)", "edgeLabelBackground", "labelBackgroundColor", "commitLabelBackground", "pieStrokeColor", "sectionBkgColor2", "altSectionBkgColor"),
  all(ink(3), "clusterBkg", "sectionBkgColor"),
  all(ink(7), "mainBkg", "noteBkgColor", "activationBkgColor", "taskBkgColor", "doneTaskBkgColor"),
  all(ink(20), "gridColor", "doneTaskBorderColor"),
  all(ink(40), "border1", "border2", "clusterBorder", "actorBorder", "noteBorderColor", "activationBorderColor", "taskBorderColor"),
  all("color-mix(in srgb, var(--chart-1) 50%, var(--code-bg))", "activeTaskBkgColor"),
  all("var(--chart-1)", "activeTaskBorderColor"),
  ...parts);
}

let serial = 0;
let queue: Promise<unknown> = Promise.resolve();

/*
 * Mermaid keeps one global configuration, so renders take turns: a theme
 * switch must not land between another diagram's initialize and render.
 * "strict" escapes labels and drops click handlers; SVG text labels keep the
 * diagram drawable as a plain image in the zoom view.
 */
export function renderMermaid(code: string, theme: SurfaceTheme): Promise<string> {
  const run = queue.then(async () => {
    mermaid.initialize({
      startOnLoad: false,
      securityLevel: "strict",
      theme: theme === "dark" ? "dark" : "neutral",
      themeVariables: themeVariables(),
      htmlLabels: false,
      suppressErrorRendering: true,
      fontFamily: getComputedStyle(document.body).fontFamily,
    });
    const { svg } = await mermaid.render(`capsule-mermaid-${++serial}`, code);
    return svg;
  });
  queue = run.catch(() => undefined);
  return run;
}
