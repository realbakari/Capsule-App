import { describe, expect, it } from "vitest";
import { Screen, wrappedRows } from "./screen.js";
import { unstyled } from "./text.js";

/** Enough of a terminal to see what is left on it: a grid, a caret, and rows that leave at the top. */
class Terminal {
  written = "";
  grid: string[][] = [];
  scrolled: string[] = [];
  y = 0; x = 0;
  private main?: { grid: string[][]; y: number; x: number };
  constructor(public columns: number, public height: number) { this.grid = Array.from({ length: height }, () => []); }
  write(text: string): boolean {
    this.written += text;
    // eslint-disable-next-line no-control-regex -- Reading what the screen wrote.
    for (const [part, escape, args, letter] of text.matchAll(/\u001b(\[([?\d;]*)([A-Za-z])|\][^\u0007]*\u0007)|[^\u001b]/gu)) {
      if (!escape) {
        if (part === "\r") this.x = 0;
        else if (part === "\n") { if (this.y === this.height - 1) { this.scrolled.push(this.line(0)); this.grid.shift(); this.grid.push([]); } else this.y++; }
        else if (part !== "\u0007") { this.grid[this.y]![this.x] = part; this.x = Math.min(this.x + 1, this.columns); }
        continue;
      }
      const [first = 0, second = 0] = (args ?? "").replace("?", "").split(";").map(Number);
      if (letter === "A") this.y = Math.max(0, this.y - (first || 1));
      else if (letter === "C") this.x += first || 1;
      else if (letter === "H") { this.y = (first || 1) - 1; this.x = (second || 1) - 1; }
      else if (letter === "K") this.grid[this.y]!.length = Math.min(this.grid[this.y]!.length, this.x);
      else if (letter === "J") { this.grid[this.y]!.length = first === 2 ? 0 : Math.min(this.grid[this.y]!.length, this.x); for (let row = first === 2 ? 0 : this.y + 1; row < this.height; row++) this.grid[row] = []; }
      else if (args === "?1049" && letter === "h") { this.main = { grid: this.grid, y: this.y, x: this.x }; this.grid = Array.from({ length: this.height }, () => []); }
      else if (args === "?1049" && letter === "l" && this.main) { Object.assign(this, this.main); this.main = undefined; }
    }
    return true;
  }
  get rows(): number { return this.height; }
  line(row: number): string { return Array.from(this.grid[row] ?? [], (char) => char ?? " ").join("").trimEnd(); }
  get text(): string[] { const lines = this.grid.map((_row, index) => this.line(index)); while (lines.at(-1) === "") lines.pop(); return lines; }
}
const sized = (columns = 40, height = 8) => { const terminal = new Terminal(columns, height); return { terminal, screen: new Screen(terminal as unknown as NodeJS.WriteStream) }; };

describe("the screen", () => {
  it("redraws its live rows in place and leaves finished ones above", () => {
    const { terminal, screen } = sized();
    screen.start();
    screen.draw({ lines: ["working", "> box"], cursor: { row: 1, column: 2 } });
    screen.draw({ lines: ["> box"], cursor: { row: 0, column: 2 } }, ["answer one"]);
    expect(terminal.text).toEqual(["answer one", "> box"]);
    expect([terminal.y, terminal.x]).toEqual([1, 2]);
  });
  it("writes nothing when nothing changed", () => {
    const { terminal, screen } = sized();
    screen.start();
    screen.draw({ lines: ["same"] });
    const before = terminal.written.length;
    screen.draw({ lines: ["same"] });
    expect(terminal.written.length).toBe(before);
  });
  it("gives the terminal back as it was", () => {
    const { terminal, screen } = sized();
    terminal.write("$ capsule\r\n");
    screen.start();
    screen.enterFull();
    screen.paint({ lines: ["home"] });
    screen.stop();
    screen.stop();
    expect(terminal.text).toEqual(["$ capsule"]);
    for (const mode of ["?2004", "?1004"]) expect(terminal.written.lastIndexOf(`\u001b[${mode}l`)).toBeGreaterThan(terminal.written.lastIndexOf(`\u001b[${mode}h`));
    expect(terminal.written.lastIndexOf("\u001b[?25h")).toBeGreaterThan(terminal.written.lastIndexOf("\u001b[?25l"));
  });
  it("moves what the shell had printed into the scrollback before drawing again in a narrower window", () => {
    const { terminal, screen } = sized(40, 8);
    terminal.write("$ make\r\nbuilt\r\n$ capsule\r\n");
    screen.start();
    screen.draw({ lines: ["x".repeat(30)] }, ["hello"]);
    expect(screen.narrowed).toBe(false);
    terminal.columns = 20;
    screen.resized();
    expect(screen.narrowed).toBe(true);
    expect(screen.restart()).toBe(false);
    screen.draw({ lines: ["x".repeat(16)] }, ["hello"]);
    expect(terminal.scrolled.slice(0, 3)).toEqual(["$ make", "built", "$ capsule"]);
    expect(terminal.text).toEqual(["hello", "x".repeat(16)]);
    expect(screen.narrowed).toBe(false);
  });
  it("counts rows a narrower window has wrapped", () => {
    expect(wrappedRows([0, 10, 25], 10)).toBe(5);
  });
  it("cuts a row at the window's edge", () => {
    const { terminal, screen } = sized(10, 4);
    screen.start();
    screen.draw({ lines: ["abcdefghijklmno"] });
    expect(unstyled(terminal.text[0]!)).toBe("abcdefghi…");
  });
});
