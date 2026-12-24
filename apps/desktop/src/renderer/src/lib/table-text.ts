/** A rendered table's cells as text, for the two forms people paste: a spreadsheet and Markdown. */
export type TableCells = readonly (readonly string[])[];

export function tableCells(table: HTMLTableElement): string[][] {
  return Array.from(table.rows, (row) => Array.from(row.cells, (cell) => (cell.textContent ?? "").replace(/\s+/g, " ").trim()));
}

/** A bare table, so what is pasted takes the styling of where it lands. */
export function cellsToHtml(cells: TableCells): string {
  const text = (cell: string) => cell.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return `<table>${cells.map((row, index) => `<tr>${row.map((cell) => index ? `<td>${text(cell)}</td>` : `<th>${text(cell)}</th>`).join("")}</tr>`).join("")}</table>`;
}

export function cellsToMarkdown(cells: TableCells): string {
  const [head, ...rows] = cells;
  if (!head) return "";
  const line = (row: readonly string[]) => `| ${head.map((_, index) => (row[index] ?? "").replace(/\|/g, "\\|")).join(" | ")} |`;
  return [line(head), `| ${head.map(() => "---").join(" | ")} |`, ...rows.map(line)].join("\n");
}
