import type { IBuffer } from "@xterm/xterm";
import { findOffsets } from "../../lib/pane-find";

/** A match as the emulator selects it: a cell, and how many cells from there. */
export interface TerminalMatch { row: number; column: number; length: number }

type Buffer = Pick<IBuffer, "length" | "getLine">;

/** Everywhere `query` appears in the shell's output, in order. A line that wrapped is read as one. */
export function findInTerminal(buffer: Buffer, columns: number, query: string): TerminalMatch[] {
  const matches: TerminalMatch[] = [];
  if (!query.trim()) return matches;
  for (let row = 0; row < buffer.length;) {
    let text = "", end = row;
    do { text += buffer.getLine(end)?.translateToString(false) ?? ""; end += 1; } while (buffer.getLine(end)?.isWrapped);
    const offsets = findOffsets(text, query);
    const cells = offsets.length ? cellsOf(buffer, columns, row, end) : [];
    for (const offset of offsets) {
      const start = cells[offset], last = cells[offset + query.length - 1];
      if (start === undefined || last === undefined) continue;
      matches.push({ row: row + Math.floor(start / columns), column: start % columns, length: last - start + 1 });
    }
    row = end;
  }
  return matches;
}

/** The cell of each character: a wide one takes two, and an accent shares its letter's. */
function cellsOf(buffer: Buffer, columns: number, row: number, end: number): number[] {
  const cells: number[] = [];
  for (let line = row; line < end; line += 1) {
    for (let column = 0; column < columns; column += 1) {
      const cell = buffer.getLine(line)?.getCell(column);
      if (!cell?.getWidth()) continue;
      for (let part = 0; part < (cell.getChars() || " ").length; part += 1) cells.push((line - row) * columns + column);
    }
  }
  return cells;
}
