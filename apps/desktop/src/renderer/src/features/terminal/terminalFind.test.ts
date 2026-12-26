import { expect, it } from "vitest";
import { findInTerminal } from "./terminalFind";

/** Rows of cells as the emulator keeps them; "" is the second half of a wide character. */
function buffer(rows: Array<{ cells: string[]; wrapped?: boolean }>) {
  return { length: rows.length, getLine: (index: number) => rows[index] && {
    isWrapped: Boolean(rows[index]!.wrapped), length: rows[index]!.cells.length,
    translateToString: () => rows[index]!.cells.join(""),
    getCell: (column: number) => ({ getWidth: () => rows[index]!.cells[column] === "" ? 0 : 1, getChars: () => rows[index]!.cells[column]! }),
  } } as unknown as Parameters<typeof findInTerminal>[0];
}
const cells = (text: string) => [...text.padEnd(8)];

it("finds text in any case, in order", () => {
  expect(findInTerminal(buffer([{ cells: cells("Error a") }, { cells: cells("b error") }]), 8, "error")).toEqual([
    { row: 0, column: 0, length: 5 }, { row: 1, column: 2, length: 5 },
  ]);
  expect(findInTerminal(buffer([{ cells: cells("Error a") }]), 8, " ")).toEqual([]);
});

it("finds text that wrapped onto the next row, and not across separate lines", () => {
  expect(findInTerminal(buffer([{ cells: cells("see fail") }, { cells: cells("ure now"), wrapped: true }]), 8, "failure")).toEqual([{ row: 0, column: 4, length: 7 }]);
  expect(findInTerminal(buffer([{ cells: cells("see fail") }, { cells: cells("ure now") }]), 8, "failure")).toEqual([]);
});

it("counts cells, not letters, after a wide character", () => {
  expect(findInTerminal(buffer([{ cells: ["漢", "", "o", "k", " ", " ", " ", " "] }]), 8, "ok")).toEqual([{ row: 0, column: 2, length: 2 }]);
});
