import type { Paint } from "./palette.js";
import { graphemes } from "./text.js";

/** Capsule's mark, drawn in the finest dots a terminal has. */
const LARGE = [
  "  ⠒⠒⠲⠶⣶⣒⠒⠒⠒⠒⠒⠒⠒⠒⣒⣶⠶⠖⠒⠒  ",
  "  ⠲⣶⠦⢤⣀⠈⠓⢄    ⡠⠚⠁⣀⡤⠴⣶⠖  ",
  "   ⠈⠓⢤⡈⠓⢄⠈⢳  ⡞⠁⡠⠚⢁⡤⠚⠁   ",
  "      ⠙⠦⣈⠳⡈⣧⣼⢁⠞⣁⠴⠋      ",
  "        ⠈⢧⣹⣸⣇⣏⡼⠁        ",
  "         ⢾⣛⣛⣛⣛⡷         ",
  "        ⢀⡼⣹⢹⡏⣏⢧⡀        ",
  "      ⢀⡴⠋⡴⠃⡟⢻⠘⢦⠙⢦⡀      ",
  "    ⣀⠴⠋⢠⠞⠁⢸⠃⠘⡇⠈⠳⡄⠙⠦⣀    ",
  "  ⣠⠞⠁ ⣰⠋  ⡏  ⢹  ⠙⣆ ⠈⠳⣄  ",
  "⠠⠾⠥⠤⠤⠴⠥⠤⠤⠼⠧⠤⠤⠼⠧⠤⠤⠬⠦⠤⠤⠬⠷⠄",
];
const SMALL = [
  " ⣈⡛⠛⠭⡉⠉⠉⢉⠭⠛⢛⣁ ",
  " ⠈⠢⢍⠢⡘⡄⢠⢃⠔⡩⠔⠁ ",
  "    ⠑⢜⣼⣧⡣⠊    ",
  "     ⢸⣿⣿⡇     ",
  "    ⡠⢪⢻⡟⡕⢄    ",
  "  ⡠⠊⡰⠁⡆⢰⠈⢆⠑⢄  ",
  "⢠⣎⣀⣜⣀⣰⣀⣀⣆⣀⣣⣀⣱⡄",
];
export type MarkSize = "large" | "small";
export const markSize = (size: MarkSize) => ({ columns: size === "large" ? 24 : 14, rows: size === "large" ? LARGE.length : SMALL.length });

/** How long the lines take to run out from the binding. */
export const MARK_MS = 700;

/**
 * The mark at one moment. Its lines run outward from the binding in the
 * middle with a light at their tips, then settle.
 */
export function mark(size: MarkSize, paint: Paint, elapsed = MARK_MS): string[] {
  const rows = size === "large" ? LARGE : SMALL;
  const middle = (rows.length - 1) / 2;
  const progress = Math.min(1, elapsed / MARK_MS);
  const reach = 1 - (1 - progress) ** 3;
  return rows.map((row, y) => {
    const chars = graphemes(row);
    const center = (chars.length - 1) / 2;
    return chars.map((char, x) => {
      if (char === " ") return char;
      const distance = Math.hypot((y - middle) / middle, ((x - center) / center) * 0.7) / 1.22;
      const behind = reach * 1.3 - distance;
      if (progress < 1 && behind < 0) return " ";
      const tip = progress < 1 ? Math.max(0, 1 - behind / 0.3) : 0;
      return paint.glow(char, Math.max(0.62 + (1 - distance) * 0.38, tip));
    }).join("");
  });
}

/*
 * What moves while an agent works: lines drawing in to the binding and
 * running out again, the mark turned on its side and one row high.
 */
const FLOW = ["⠒⠒⠒⠒⠒", "⠢⠒⠒⠒⠔", "⠑⠢⠒⠔⠊", "⠒⠑⠶⠊⠒", "⠒⠒⠿⠒⠒", "⠒⠊⠶⠑⠒", "⠊⠔⠒⠢⠑", "⠔⠒⠒⠒⠢"];
export const FLOW_MS = 110;
export function flow(paint: Paint, elapsed: number, still = false): string {
  if (still) return paint.glow("⠒⠒⠿⠒⠒", 0.8);
  const frame = FLOW[Math.floor(elapsed / FLOW_MS) % FLOW.length]!;
  const at = (elapsed / FLOW_MS) % FLOW.length;
  return graphemes(frame).map((char, index) => paint.glow(char, 1 - Math.min(1, Math.abs(Math.abs(index - 2) - Math.abs(at - 4) / 2) / 2.4))).join("");
}
