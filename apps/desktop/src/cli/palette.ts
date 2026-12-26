import { pad, truncate } from "./text.js";

/*
 * The colors are mixed from the terminal's own background and text, so
 * Capsule sits in whatever theme a person chose, light or dark, rather than
 * painting its own over it. A terminal that will not say what they are gets
 * its own sixteen colors and no painted surfaces.
 */

export type Rgb = readonly [number, number, number];
export type Depth = "none" | "basic" | "256" | "full";
export interface Theme { background: Rgb; text: Rgb }

export interface Paint {
  bold(text: string): string; italic(text: string): string; underline(text: string): string;
  /** Secondary text, still comfortable to read. */
  muted(text: string): string;
  /** Hairlines and marks beside text, never words. */
  line(text: string): string;
  code(text: string): string;
  green(text: string): string; red(text: string): string; yellow(text: string): string;
  /** Between the hairline and the full text color, for a moving light. 0 to 1. */
  glow(text: string, level: number): string;
  /** A row on a raised surface, exactly `columns` wide. */
  raised(text: string, columns: number): string;
  /** The rounded half-rows above and below a raised surface. Undefined where nothing is painted. */
  cap(columns: number, edge: "top" | "bottom"): string | undefined;
  /** One row of a list, the chosen one lifted. */
  row(text: string, columns: number, chosen: boolean): string;
}

const mix = (from: Rgb, to: Rgb, amount: number): Rgb => [0, 1, 2].map((index) => Math.round(from[index]! + (to[index]! - from[index]!) * amount)) as unknown as Rgb;
const channel = (value: number) => { const part = value / 255; return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4; };
const luminance = ([red, green, blue]: Rgb) => 0.2126 * channel(red) + 0.7152 * channel(green) + 0.0722 * channel(blue);
export function contrast(first: Rgb, second: Rgb): number {
  const [high, low] = [luminance(first), luminance(second)].sort((a, b) => b - a) as [number, number];
  return (high + 0.05) / (low + 0.05);
}
/** The first step from `color` towards the text color that is readable on the background. */
function readable(color: Rgb, theme: Theme, on: Rgb, ratio: number): Rgb {
  for (let step = 0; step <= 10; step++) {
    const next = mix(color, theme.text, step / 10);
    if (contrast(next, on) >= ratio) return next;
  }
  return theme.text;
}

/** The nearest of the 256 colors every terminal shares: the color cube or the gray ramp. */
export function indexed([red, green, blue]: Rgb): number {
  const levels = [0, 95, 135, 175, 215, 255];
  const near = (value: number) => levels.reduce((best, level, index) => Math.abs(level - value) < Math.abs(levels[best]! - value) ? index : best, 0);
  const cube = [near(red), near(green), near(blue)] as const;
  const gray = Math.max(0, Math.min(23, Math.round(((red + green + blue) / 3 - 8) / 10)));
  const distance = (color: Rgb) => (color[0] - red) ** 2 + (color[1] - green) ** 2 + (color[2] - blue) ** 2;
  const grayLevel = 8 + gray * 10;
  return distance([grayLevel, grayLevel, grayLevel]) <= distance([levels[cube[0]]!, levels[cube[1]]!, levels[cube[2]]!])
    ? 232 + gray : 16 + cube[0] * 36 + cube[1] * 6 + cube[2];
}

export function palette(depth: Depth, theme?: Theme): Paint {
  const style = (open: string, close: string) => (text: string) => text ? `\u001b[${open}m${text}\u001b[${close}m` : text;
  const plain = (text: string) => text;
  const shape = depth === "none" ? { bold: plain, italic: plain, underline: plain } : { bold: style("1", "22"), italic: style("3", "23"), underline: style("4", "24") };
  if (depth === "none" || depth === "basic" || !theme) {
    const color = (code: string) => depth === "none" ? plain : style(code, "39");
    const dim = depth === "none" ? plain : style("2", "22");
    return {
      ...shape, muted: dim, line: dim, code: color("36"), green: color("32"), red: color("31"), yellow: color("33"),
      glow: (text, level) => level > 0.6 ? text : dim(text),
      raised: (text, columns) => truncate(text, columns),
      cap: () => undefined,
      row: (text, columns, chosen) => chosen && depth !== "none" ? `\u001b[7m${pad(truncate(text, columns), columns)}\u001b[27m` : truncate(text, columns),
    };
  }
  const { background, text: ink } = theme;
  const dark = luminance(background) < luminance(ink);
  const surface = mix(background, ink, dark ? 0.075 : 0.055);
  const lifted = mix(background, ink, dark ? 0.17 : 0.13);
  const code = (color: Rgb) => depth === "full" ? `2;${color.join(";")}` : `5;${indexed(color)}`;
  const front = (color: Rgb) => style(`38;${code(color)}`, "39");
  const on = (color: Rgb) => {
    const open = `\u001b[48;${code(color)}m`;
    // A reset inside the row would also drop the surface under what follows.
    return (text: string) => `${open}${text.replaceAll("\u001b[0m", `\u001b[0m${open}`).replaceAll("\u001b[49m", open)}\u001b[0m`;
  };
  const tone = (darkTone: Rgb, lightTone: Rgb) => front(readable(dark ? darkTone : lightTone, theme, surface, 4.5));
  const hairline = mix(background, ink, 0.34);
  return {
    ...shape,
    muted: front(readable(mix(background, ink, 0.58), theme, surface, 4.5)),
    line: front(hairline),
    code: (text) => text ? `\u001b[48;${code(mix(background, ink, dark ? 0.13 : 0.09))}m${text}\u001b[49m` : text,
    green: tone([143, 191, 136], [61, 107, 58]), red: tone([217, 137, 137], [153, 67, 67]), yellow: tone([214, 195, 122], [115, 92, 16]),
    glow: (text, level) => front(mix(hairline, ink, Math.max(0, Math.min(1, level))))(text),
    raised: (text, columns) => on(surface)(pad(truncate(text, columns), columns)),
    // Both edges use the lower half-block, which every font draws to the foot of its row. The upper one often leaves a seam.
    cap: (columns, edge) => edge === "top" ? front(surface)("▄".repeat(columns)) : on(surface)(front(background)("▄".repeat(columns))),
    row: (text, columns, chosen) => chosen ? on(lifted)(pad(truncate(text, columns), columns)) : truncate(text, columns),
  };
}

export function colorDepth(env: NodeJS.ProcessEnv): Depth {
  if (env.NO_COLOR || env.TERM === "dumb") return "none";
  if (/truecolor|24bit/iu.test(env.COLORTERM ?? "") || /kitty|ghostty|direct/iu.test(env.TERM ?? "") || /iTerm|WezTerm|ghostty|vscode/iu.test(env.TERM_PROGRAM ?? "")) return "full";
  return /256/u.test(env.TERM ?? "") ? "256" : "basic";
}

/* eslint-disable no-control-regex -- The terminal's own replies. */
const COLOR_REPLY = /\u001b\](1[01]);(?:rgba?:([0-9a-f]+)\/([0-9a-f]+)\/([0-9a-f]+)[^\u0007\u001b]*)(?:\u0007|\u001b\\)/giu;
const REPLIES = /\u001b\]1[01];[^\u0007\u001b]*(?:\u0007|\u001b\\)|\u001b\[\?[\d;]*c/gu;
/* eslint-enable no-control-regex */

/** The colors in a terminal's reply. Each channel comes in one to four hex digits. */
export function readTheme(reply: string): Theme | undefined {
  const found: Partial<Record<string, Rgb>> = {};
  for (const [, kind, ...parts] of reply.matchAll(COLOR_REPLY)) found[kind!] = parts.map((part) => Math.round(parseInt(part!, 16) / (16 ** part!.length - 1) * 255)) as unknown as Rgb;
  const background = found["11"];
  if (!background) return undefined;
  const text = found["10"];
  // A theme whose two colors are alike is not one to mix from.
  return { background, text: text && contrast(text, background) >= 3 ? text : luminance(background) < 0.3 ? [241, 238, 231] : [31, 30, 28] };
}

/** Asks the terminal for its colors. Anything a person typed meanwhile is handed back. */
export function askTheme(input: NodeJS.ReadStream, output: NodeJS.WriteStream, waitMs = 250): Promise<{ theme?: Theme; typed: string }> {
  return new Promise((resolve) => {
    let reply = "";
    const finish = () => {
      clearTimeout(timer);
      input.off("data", read);
      resolve({ theme: readTheme(reply), typed: reply.replace(REPLIES, "") });
    };
    const read = (chunk: string | Buffer) => {
      reply += chunk.toString();
      // Every terminal answers the last question, so its answer says the others are in or never coming.
      // eslint-disable-next-line no-control-regex -- The terminal's own reply.
      if (/\u001b\[\?[\d;]*c/u.test(reply)) finish();
    };
    const timer = setTimeout(finish, waitMs);
    input.on("data", read);
    output.write("\u001b]11;?\u0007\u001b]10;?\u0007\u001b[c");
  });
}
