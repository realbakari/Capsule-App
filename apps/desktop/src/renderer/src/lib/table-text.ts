/** A rendered table's cells as text, for the two forms people paste: a spreadsheet and Markdown. */
export type TableCells = readonly (readonly string[])[];

/** As much of a rendered node as reading a cell needs. */
export interface CellNode {
  readonly nodeName: string;
  readonly nodeValue: string | null;
  readonly childNodes: ArrayLike<CellNode>;
  getAttribute?(name: string): string | null;
}

type CellForm = "text" | "markdown";

function read(node: CellNode, form: CellForm): string {
  if (node.nodeName === "#text") return (node.nodeValue ?? "").replace(/\s+/g, " ");
  if (node.nodeName === "BR") return form === "markdown" ? "<br>" : " ";
  const attribute = (name: string) => node.getAttribute?.(name) ?? "";
  if (attribute("aria-hidden") === "true") return "";
  const kind = ` ${attribute("class")} `;
  // A chip can show the name alone; the path it stands for is in its title.
  if (kind.includes(" file-chip ")) return attribute("title");
  const inside = Array.from(node.childNodes, (child) => read(child, form)).join("");
  // Typeset math carries its source for readers beside the drawn symbols.
  if (node.nodeName.toLowerCase() === "math") return source(node) ?? inside;
  const href = form === "markdown" && node.nodeName === "A" ? attribute("href") : "";
  return href && href !== inside.trim() ? `[${inside.trim()}](${href})` : inside;
}

function source(node: CellNode): string | undefined {
  if (node.nodeName.toLowerCase() === "annotation") return Array.from(node.childNodes, (child) => child.nodeValue ?? "").join("");
  for (const child of Array.from(node.childNodes)) {
    const found = source(child);
    if (found !== undefined) return found;
  }
  return undefined;
}

/** A cell as someone would type it: no drawn badges, file paths whole, lines kept apart. */
export function cellText(cell: CellNode, form: CellForm = "text"): string {
  return read(cell, form).replace(/\s+/g, " ").trim().replace(/(?:\s*<br>)+$/, "");
}

export function tableCells(table: HTMLTableElement, form: CellForm = "text"): string[][] {
  return Array.from(table.rows, (row) => Array.from(row.cells, (cell) => cellText(cell, form)));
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
