import { truncate, width } from "./text.js";

export interface Frame {
  lines: string[];
  /** Where the caret goes, counted from the first line. Hidden when missing. */
  cursor?: { row: number; column: number };
}

const SYNC = ["\u001b[?2026h", "\u001b[?2026l"] as const;
/** Clears to the end of the row, except on a full one, where the caret still rests on its last character. */
const rest = (line: string, columns: number) => `${line}\u001b[0m${width(line) < columns ? "\u001b[K" : ""}`;
const HIDE = "\u001b[?25l";
const SHOW = "\u001b[?25h";

/** How many rows lines of these widths take once the terminal has wrapped them to `columns`. */
export function wrappedRows(widths: readonly number[], columns: number): number {
  return widths.reduce((total, size) => total + Math.max(1, Math.ceil(size / Math.max(1, columns))), 0);
}

/**
 * Two ways to draw, never at once. The conversation goes into the terminal's
 * own scrollback with a few live rows under it, so scrolling, selecting and
 * searching stay the terminal's. The home screen, lists and diffs take the
 * whole window on the alternate screen and give it back untouched.
 *
 * A frame is written over the last one row by row, so a terminal without
 * synchronized output does not flash.
 */
export class Screen {
  private live: number[] = [];
  /** Rows from the first live one to the caret, as the terminal shows them, and the frame's own count. */
  private liveCursor = 0;
  private liveRow = 0;
  /** The width of the last drawing in the scrollback, and how many rows of it are ours. */
  private drawnAt = 0;
  private own = 0;
  private full = false;
  private last = "";
  private open = false;

  constructor(private readonly output: NodeJS.WriteStream) {}

  get columns(): number { return this.output.columns || 80; }
  get rows(): number { return this.output.rows || 24; }
  get fullscreen(): boolean { return this.full; }

  /** Bracketed paste on, and line wrapping left to us. */
  start(): void {
    if (this.open) return;
    this.open = true;
    // Pastes arrive whole, focus is reported, and the window's own title is kept to put back.
    this.output.write(`\u001b[22;2t\u001b[?2004h\u001b[?1004h${HIDE}`);
  }

  /** Puts the terminal back as it was. Safe to call twice, and from an exit handler. */
  stop(): void {
    if (!this.open) return;
    this.leaveFull();
    this.clearLive();
    this.open = false;
    this.output.write(`\u001b[?1004l\u001b[?2004l\u001b[?7h\u001b[23;2t${SHOW}\u001b[0m`);
  }

  enterFull(): void {
    if (this.full) return;
    this.full = true;
    this.last = "";
    this.output.write("\u001b[?1049h\u001b[2J\u001b[H");
  }
  leaveFull(): void {
    if (!this.full) return;
    this.full = false;
    this.last = "";
    this.output.write("\u001b[?1049l");
  }

  /** The whole window. */
  paint(frame: Frame): void {
    const lines = frame.lines.slice(0, this.rows);
    const body = Array.from({ length: this.rows }, (_value, index) => `\u001b[${index + 1};1H${rest(truncate(lines[index] ?? "", this.columns), this.columns)}`).join("");
    const cursor = frame.cursor ? `\u001b[${frame.cursor.row + 1};${frame.cursor.column + 1}H${SHOW}` : "";
    const next = body + cursor;
    if (next === this.last) return;
    this.last = next;
    this.output.write(`${SYNC[0]}${HIDE}\u001b[?7l${next}\u001b[?7h${SYNC[1]}`);
  }

  /** Adds finished lines to the scrollback and redraws the live rows under them. */
  draw(frame: Frame, finished: readonly string[] = []): void {
    // Live rows past the window's height could not be taken back again.
    const extra = Math.max(0, frame.lines.length - (this.rows - 1));
    const lines = frame.lines.slice(extra).map((line) => truncate(line, this.columns));
    const row = frame.cursor ? Math.max(0, frame.cursor.row - extra) : lines.length - 1;
    const key = JSON.stringify([lines, frame.cursor, this.columns]);
    if (!finished.length && key === this.last) return;
    this.last = key;
    const all = [...finished, ...lines];
    const up = this.liveCursor ? `\u001b[${this.liveCursor}A` : "";
    const down = lines.length - 1 - row;
    this.output.write(`${SYNC[0]}${HIDE}\u001b[?7l\r${up}${all.map((line) => rest(line, this.columns)).join("\r\n")}\u001b[J\u001b[?7h${down > 0 ? `\u001b[${down}A` : ""}\r${frame.cursor ? `${frame.cursor.column ? `\u001b[${frame.cursor.column}C` : ""}${SHOW}` : ""}${SYNC[1]}`);
    this.live = lines.map(width);
    this.liveCursor = this.liveRow = Math.max(0, row);
    this.drawnAt = this.columns;
    this.own += finished.length;
  }

  /** Rows wider than the window are now wrapped, each terminal in its own way, so what is on screen has to be drawn again. */
  get narrowed(): boolean { return !this.full && this.live.length > 0 && this.columns < this.drawnAt; }

  /**
   * An empty window to draw the conversation in again. Says whether all of the
   * window was ours. When it was not, what the shell had printed there is moved
   * up into the scrollback first, never erased.
   */
  restart(): boolean {
    const ours = this.own + this.live.length >= this.rows;
    this.output.write(`${ours ? "" : `\u001b[${this.rows};1H${"\r\n".repeat(this.rows)}`}\u001b[H\u001b[J`);
    this.live = [];
    this.liveCursor = this.liveRow = this.own = 0;
    this.last = "";
    return ours;
  }

  /** The window changed size. Rows wider than it are now several, so the way back up is longer. */
  resized(): void {
    this.last = "";
    if (this.full) this.output.write("\u001b[2J");
    // The live rows wait behind a full screen and are wrapped there too.
    if (this.live.length) this.liveCursor = wrappedRows(this.live.slice(0, this.liveRow), this.columns);
  }

  clearLive(): void {
    if (!this.live.length) return;
    this.output.write(`\r${this.liveCursor ? `\u001b[${this.liveCursor}A` : ""}\u001b[J`);
    this.live = [];
    this.liveCursor = this.liveRow = 0;
    this.last = "";
  }

  bell(): void { this.output.write("\u0007"); }
  /** The window or tab title. The caller has cleaned it. */
  title(text: string): void { this.output.write(`\u001b]2;${text}\u0007`); }
}
