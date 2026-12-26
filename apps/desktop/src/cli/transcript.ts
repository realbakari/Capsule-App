import type { Layout } from "./conversation.js";
import { reversed, sliceColumns, unstyled, width } from "./text.js";

/** How many blocks are kept. More than this is in the app. */
const KEPT = 2_000;

interface Block { gap: boolean; user?: string; make: (at: Layout) => readonly string[]; made?: { for: string; lines: readonly string[] } }
interface Spot { line: number; column: number }

/**
 * The conversation as lines, and which of them are in the window.
 *
 * It follows the newest line until someone scrolls up. The place is kept as a
 * block and a line in it, so it holds when more arrives or the width changes.
 */
export class Transcript {
  private blocks: Block[] = [];
  private place?: { block: number; line: number };
  private selected?: { from: Spot; to: Spot };
  private lines: readonly string[] = [];
  private starts: number[] = [];
  private top = 0;
  private room = 0;

  add(make: Block["make"], options: { gap: boolean; user?: string }): void {
    this.blocks.push({ gap: options.gap && this.blocks.length > 0, user: options.user, make });
    if (this.blocks.length <= KEPT) return;
    this.blocks.splice(0, KEPT / 10);
    if (this.place) this.place.block = Math.max(0, this.place.block - KEPT / 10);
    this.selected = undefined;
  }
  clear(): void { this.blocks = []; this.place = undefined; this.selected = undefined; }
  get empty(): boolean { return this.blocks.length === 0; }

  /** The rows for a window `room` high, with `live` after everything that is finished. */
  view(at: Layout, live: readonly string[], room: number): string[] {
    const lines: string[] = [];
    this.starts = [];
    const size = `${at.margin}:${at.width}`;
    for (const block of this.blocks) {
      this.starts.push(lines.length);
      if (block.made?.for !== size) block.made = { for: size, lines: block.make(at) };
      if (block.gap && block.made.lines.length) lines.push("");
      for (const line of block.made.lines) lines.push(line);
    }
    this.starts.push(lines.length);
    for (const line of live) lines.push(line);
    this.lines = lines;
    this.room = Math.max(0, room);
    const last = Math.max(0, lines.length - this.room);
    this.top = this.place ? Math.min(last, (this.starts[this.place.block] ?? last) + this.place.line) : last;
    if (this.top >= last) this.place = undefined;
    const shown = lines.slice(this.top, this.top + this.room);
    while (shown.length < this.room) shown.push("");
    if (!this.selected) return shown;
    const [first, end] = this.ordered();
    return shown.map((line, index) => {
      const row = this.top + index;
      if (row < first.line || row > end.line) return line;
      // The margin is not part of what is copied, so it is not shown as if it were.
      const margin = /^ */u.exec(unstyled(line))![0].length;
      return reversed(line, Math.max(margin, row === first.line ? first.column : 0), row === end.line ? end.column + 1 : width(line));
    });
  }

  /** How many lines are under the window. */
  get below(): number { return Math.max(0, this.lines.length - this.top - this.room); }
  get page(): number { return Math.max(1, this.room - 2); }

  scroll(by: number): void {
    const last = Math.max(0, this.lines.length - this.room);
    const top = Math.max(0, Math.min(last, this.top + by));
    this.top = top;
    this.hold(last);
  }
  private hold(last: number): void {
    const { top } = this;
    if (top >= last) { this.place = undefined; return; }
    let block = this.starts.length - 1;
    while (block > 0 && this.starts[block]! > top) block--;
    this.place = { block, line: top - this.starts[block]! };
  }
  /** To the message before the one at the top of the window, or the next. */
  jump(direction: -1 | 1): void {
    const starts = this.blocks.flatMap((block, index) => block.user === undefined ? [] : [this.starts[index]! + (block.gap ? 1 : 0)]);
    const last = Math.max(0, this.lines.length - this.room);
    const to = direction < 0 ? [...starts].reverse().find((start) => start < this.top) ?? 0 : starts.find((start) => start > this.top) ?? last;
    this.top = Math.min(last, to);
    this.hold(last);
  }
  /** The message whose answer is at the top of the window, once the message itself has left it. */
  get reading(): string | undefined {
    for (let index = this.blocks.length - 1; index >= 0; index--) {
      const { user } = this.blocks[index]!;
      if (user !== undefined && this.starts[index]! < this.top) return this.starts[index + 1]! <= this.top ? user : undefined;
    }
    return undefined;
  }
  toEnd(): void { this.place = undefined; }
  get scrolled(): boolean { return this.place !== undefined; }

  // Selecting. The terminal hands over the mouse for the wheel, so this is ours to do.

  /** A press on row `row` of the window. */
  press(row: number, column: number): void {
    this.selected = undefined;
    this.pressed = this.spot(row, column);
  }
  private pressed?: Spot;
  /** Past the top or foot of the window it scrolls on. */
  drag(row: number, column: number): void {
    if (!this.pressed) return;
    if (row < 0) this.scroll(-1); else if (row >= this.room) this.scroll(1);
    this.selected = { from: this.pressed, to: this.spot(Math.max(0, Math.min(this.room - 1, row)), column) };
  }
  /** What was selected, as text to copy, or nothing after a plain click. */
  release(): string {
    this.pressed = undefined;
    if (!this.selected) return "";
    const [first, end] = this.ordered();
    const taken = this.lines.slice(first.line, end.line + 1).map((line, index, all) => {
      const text = unstyled(line);
      // The edge of a panel is drawing, not something anyone wrote.
      if (/^[\s▀▄─]*$/u.test(text)) return "";
      return sliceColumns(text, index ? 0 : first.column, index === all.length - 1 ? end.column + 1 : Infinity).trimEnd();
    });
    // The margin every line shares is not part of what they say. The first may start in the middle of its line.
    const margin = Math.min(...taken.slice(1).filter(Boolean).map((line) => /^ */u.exec(line)![0].length), Infinity);
    return taken.map((line, index) => index ? line.slice(Number.isFinite(margin) ? margin : 0) : line.trimStart()).join("\n").trim();
  }
  unselect(): boolean { const had = Boolean(this.selected); this.selected = undefined; return had; }

  private spot(row: number, column: number): Spot { return { line: Math.max(0, Math.min(this.lines.length - 1, this.top + row)), column: Math.max(0, column) }; }
  private ordered(): [Spot, Spot] {
    const { from, to } = this.selected!;
    return from.line < to.line || (from.line === to.line && from.column <= to.column) ? [from, to] : [to, from];
  }

  /** The last message and what came of it, for the shell's screen once this is gone. */
  lastTurn(at: Layout, most: number): string[] {
    const start = this.blocks.reduce((found, block, index) => block.user === undefined ? found : index, -1);
    if (start < 0) return [];
    const lines = this.blocks.slice(start).flatMap((block) => { const made = block.make(at); return [...(block.gap && made.length ? [""] : []), ...made]; });
    return lines.length > most ? ["", ...lines.slice(-most)] : lines;
  }
}
