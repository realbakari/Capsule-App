import { charWidth, clean, graphemes } from "./text.js";

/** The message being written: characters and a cursor between them. */
export class Editor {
  private chars: string[] = [];
  cursor = 0;

  get text(): string { return this.chars.join(""); }
  get empty(): boolean { return this.chars.length === 0; }
  set(text: string): void { this.chars = graphemes(clean(text)); this.cursor = this.chars.length; }
  insert(text: string): void {
    const added = graphemes(clean(text));
    this.chars.splice(this.cursor, 0, ...added);
    this.cursor += added.length;
  }
  /** Swaps the `count` characters before the cursor. */
  replaceBefore(count: number, text: string): void {
    this.chars.splice(this.cursor - count, count);
    this.cursor -= count;
    this.insert(text);
  }
  before(): string { return this.chars.slice(0, this.cursor).join(""); }
  backspace(): void { if (this.cursor) this.chars.splice(--this.cursor, 1); }
  delete(): void { this.chars.splice(this.cursor, 1); }
  left(): void { this.cursor = Math.max(0, this.cursor - 1); }
  right(): void { this.cursor = Math.min(this.chars.length, this.cursor + 1); }
  private lineStart(from = this.cursor): number { return from > 0 ? this.chars.lastIndexOf("\n", from - 1) + 1 : 0; }
  private lineEnd(from = this.cursor): number { const end = this.chars.indexOf("\n", from); return end < 0 ? this.chars.length : end; }
  home(): void { this.cursor = this.cursor === 0 ? 0 : this.lineStart(); }
  end(): void { this.cursor = this.lineEnd(); }
  wordLeft(): void {
    while (this.cursor && !/[\p{L}\p{N}_]/u.test(this.chars[this.cursor - 1]!)) this.cursor--;
    while (this.cursor && /[\p{L}\p{N}_]/u.test(this.chars[this.cursor - 1]!)) this.cursor--;
  }
  wordRight(): void {
    while (this.cursor < this.chars.length && !/[\p{L}\p{N}_]/u.test(this.chars[this.cursor]!)) this.cursor++;
    while (this.cursor < this.chars.length && /[\p{L}\p{N}_]/u.test(this.chars[this.cursor]!)) this.cursor++;
  }
  deleteWord(): void { const end = this.cursor; this.wordLeft(); this.chars.splice(this.cursor, end - this.cursor); }
  deleteToStart(): void { const start = this.lineStart(); this.chars.splice(start, this.cursor - start); this.cursor = start; }
  deleteToEnd(): void { this.chars.splice(this.cursor, this.lineEnd() - this.cursor || 1); }
  /** Moves a line; says whether there was one, so the caller can go to the history instead. */
  up(): boolean {
    const start = this.lineStart();
    if (!start) return false;
    const column = this.cursor - start;
    const above = this.lineStart(start - 1);
    this.cursor = Math.min(above + column, start - 1);
    return true;
  }
  down(): boolean {
    const end = this.lineEnd();
    if (end === this.chars.length) return false;
    const column = this.cursor - this.lineStart();
    this.cursor = Math.min(end + 1 + column, this.lineEnd(end + 1));
    return true;
  }

  /** The text as rows no wider than `columns`, and where the cursor is among them. */
  rows(columns: number): { rows: string[]; row: number; column: number } {
    const rows = [""];
    let used = 0;
    let at = { row: 0, column: 0 };
    this.chars.forEach((char, index) => {
      const size = char === "\n" ? 0 : charWidth(char);
      if (char !== "\n" && used + size > columns) { rows.push(""); used = 0; }
      if (index === this.cursor) at = { row: rows.length - 1, column: used };
      if (char === "\n") { rows.push(""); used = 0; return; }
      rows[rows.length - 1] += char;
      used += size;
    });
    if (this.cursor === this.chars.length) {
      if (used >= columns) { rows.push(""); used = 0; }
      at = { row: rows.length - 1, column: used };
    }
    return { rows, ...at };
  }
}
