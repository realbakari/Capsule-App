import { describe, expect, it } from "vitest";
import { Screen } from "./screen.js";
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
  it("takes the whole window, and gives the terminal back as it was", () => {
    const { terminal, screen } = sized();
    terminal.write("$ capsule\r\n");
    screen.start();
    screen.mouse(true);
    screen.paint({ lines: ["home", "", "> box"], cursor: { row: 2, column: 2 } });
    expect(terminal.text).toEqual(["home", "", "> box"]);
    expect([terminal.y, terminal.x]).toEqual([2, 2]);
    screen.stop();
    screen.stop();
    expect(terminal.text).toEqual(["$ capsule"]);
    for (const mode of ["?2004", "?1004", "?1002", "?1006"]) expect(terminal.written.lastIndexOf(`\u001b[${mode}l`)).toBeGreaterThan(terminal.written.lastIndexOf(`\u001b[${mode}h`));
    expect(terminal.written.lastIndexOf("\u001b[?25h")).toBeGreaterThan(terminal.written.lastIndexOf("\u001b[?25l"));
  });
  it("writes only the rows that changed, and nothing when none did", () => {
    const { terminal, screen } = sized();
    screen.start();
    screen.paint({ lines: ["same", "one"] });
    const before = terminal.written.length;
    screen.paint({ lines: ["same", "one"] });
    expect(terminal.written.length).toBe(before);
    screen.paint({ lines: ["same", "two"] });
    expect(terminal.written.slice(before)).not.toContain("same");
    expect(terminal.text).toEqual(["same", "two"]);
  });
  it("covers every row again after the window changes size, without clearing it first", () => {
    const { terminal, screen } = sized(40, 6);
    screen.start();
    screen.paint({ lines: Array.from({ length: 6 }, (_value, index) => `row ${index} ${"x".repeat(30)}`) });
    const before = terminal.written.length;
    terminal.columns = 20;
    terminal.height = 4;
    terminal.grid = terminal.grid.slice(0, 4);
    screen.redraw();
    screen.paint({ lines: ["a", "b"] });
    expect(terminal.text).toEqual(["a", "b"]);
    expect(terminal.written.slice(before)).not.toContain("\u001b[2J");
  });
  it("leaves a few lines under what the shell had", () => {
    const { terminal, screen } = sized();
    terminal.write("$ capsule\r\n");
    screen.start();
    screen.paint({ lines: ["whole"] });
    screen.leave(["the answer"]);
    expect(terminal.text).toEqual(["$ capsule", "the answer"]);
  });
  it("cuts a row at the window's edge", () => {
    const { terminal, screen } = sized(10, 4);
    screen.start();
    screen.paint({ lines: ["abcdefghijklmno"] });
    expect(unstyled(terminal.text[0]!)).toBe("abcdefghi…");
  });
});
