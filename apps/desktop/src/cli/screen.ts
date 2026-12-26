import { copy } from "./clipboard.js";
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
/** Whole pastes, and focus. */
const MODES = ["?2004", "?1004"] as const;
/** Its wheel scrolls the conversation, and a drag selects in it. */
const MOUSE = ["?1002", "?1006"] as const;
const set = (modes: readonly string[], on: boolean) => modes.map((mode) => `\u001b[${mode}${on ? "h" : "l"}`).join("");

/**
 * The whole window, on the terminal's alternate screen, so what the shell had
 * printed is untouched and comes back when Capsule leaves.
 *
 * Only rows that changed are written, so a terminal without synchronized
 * output does not flash, and a large window costs no more than a small one.
 */
export class Screen {
  private rowsShown: string[] = [];
  private cursorShown = "";
  private open = false;
  private mouseOn = false;

  constructor(private readonly output: NodeJS.WriteStream) {}

  get columns(): number { return this.output.columns || 80; }
  get rows(): number { return this.output.rows || 24; }

  start(): void {
    if (this.open) return;
    this.open = true;
    this.redraw();
    // The window's own title is kept to put back.
    this.output.write(`\u001b[22;2t\u001b[?1049h${set(MODES, true)}${HIDE}\u001b[2J\u001b[H`);
  }

  /** Puts the terminal back as it was. Safe to call twice, and from an exit handler. */
  stop(): void {
    if (!this.open) return;
    this.open = false;
    this.mouseOn = false;
    this.output.write(`${set([...MOUSE, ...MODES], false)}\u001b[?7h\u001b[0m\u001b[?1049l\u001b[23;2t${SHOW}`);
  }

  /** Only where Capsule scrolls and selects itself. Elsewhere the terminal does both. */
  mouse(on: boolean): void {
    if (!this.open || on === this.mouseOn) return;
    this.mouseOn = on;
    this.output.write(set(MOUSE, on));
  }

  paint(frame: Frame): void {
    if (!this.open) return;
    const { rows, columns } = this;
    let changed = "";
    for (let index = 0; index < rows; index++) {
      const line = truncate(frame.lines[index] ?? "", columns);
      if (line === this.rowsShown[index]) continue;
      this.rowsShown[index] = line;
      changed += `\u001b[${index + 1};1H${rest(line, columns)}`;
    }
    const cursor = frame.cursor && frame.cursor.row >= 0 && frame.cursor.row < rows ? `\u001b[${frame.cursor.row + 1};${Math.min(frame.cursor.column, columns - 1) + 1}H${SHOW}` : "";
    if (!changed && cursor === this.cursorShown) return;
    this.cursorShown = cursor;
    this.output.write(`${SYNC[0]}${HIDE}\u001b[?7l${changed}\u001b[?7h${cursor}${SYNC[1]}`);
  }

  /** The window changed size, or something else wrote on it: the next paint writes every row, without clearing first. */
  redraw(): void {
    this.rowsShown = [];
    this.cursorShown = "";
  }

  /** Lines for the shell's own screen, once this has given it back. */
  leave(lines: readonly string[]): void {
    this.stop();
    if (lines.length) this.output.write(`${lines.map((line) => `${truncate(line, this.columns)}\u001b[0m`).join("\r\n")}\r\n`);
  }

  copy(text: string): void { copy(text, this.output); }
  bell(): void { this.output.write("\u0007"); }
  /** The window or tab title. The caller has cleaned it. */
  title(text: string): void { this.output.write(`\u001b]2;${text}\u0007`); }
}
