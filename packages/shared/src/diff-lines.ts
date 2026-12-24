import type { DiffFile } from "./diff.js";

/** A line of a diff, as a note names it: its number drifts with every edit, so it keeps its text too. */
export interface DiffPlace {
  path: string;
  line: number;
  /** "left" counts in the old file, "right" in the new one. */
  side: "left" | "right";
  lineText: string;
}

const PLACES = new WeakMap<DiffFile, Map<string, DiffPlace>>();
const key = (line: number, side: "left" | "right") => `${side}${line}`;

/**
 * The line a note can be left on, by number and side. An unchanged line has a
 * number in both columns but is one line, named by its place in the new file.
 */
export function diffPlace(file: DiffFile, line: number, side: "left" | "right"): DiffPlace | undefined {
  let places = PLACES.get(file);
  if (!places) {
    places = new Map();
    for (const hunk of file.hunks) for (const { kind, text, oldLine, newLine } of hunk.lines) {
      const own = kind === "del" ? "left" : "right";
      const number = own === "left" ? oldLine : newLine;
      if (!number) continue;
      const place: DiffPlace = { path: file.path, line: number, side: own, lineText: text };
      places.set(key(number, own), place);
      if (own === "right" && oldLine) places.set(key(oldLine, "left"), place);
    }
    PLACES.set(file, places);
  }
  return places.get(key(line, side));
}

/** Whether a diff still shows this line, reading as it did. A file can appear twice when its type changed. */
export function inDiff(files: readonly DiffFile[], place: DiffPlace): boolean {
  return files.some((file) => {
    if (file.path !== place.path) return false;
    const found = diffPlace(file, place.line, place.side);
    return found?.side === place.side && found.lineText === place.lineText;
  });
}
