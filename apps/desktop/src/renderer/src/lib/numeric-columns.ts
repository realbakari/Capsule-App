import type { MarkdownIt, StateCore } from "markdown-it";

/** 1,204 · -3.5 · $12 · 48% · 1.2 MB. A date or a version is not a quantity. */
const QUANTITY = /^[-+−(]?\s*[$€£¥]?\s*\d[\d,  ]*(?:\.\d+)?\)?\s*(?:%|[a-zA-Zµ]{1,3})?$/;
const BLANK = /^(?:|[-–—]|n\/a)$/i;

/** Which columns hold only amounts, which are compared by their right edge. Two are needed to tell. */
export function numericColumns(rows: readonly (readonly string[])[]): ReadonlySet<number> {
  const columns = new Set<number>();
  for (let column = 0; column < (rows[0]?.length ?? 0); column++) {
    const values = rows.map((row) => (row[column] ?? "").trim()).filter((value) => !BLANK.test(value));
    if (values.length > 1 && values.every((value) => QUANTITY.test(value))) columns.add(column);
  }
  return columns;
}

/** Aligns those columns of a Markdown table, where its author chose no side. */
export function alignNumbers(md: MarkdownIt): void {
  md.core.ruler.push("numeric_columns", ({ tokens }: StateCore) => {
    for (let start = 0; start < tokens.length; start++) {
      if (tokens[start]!.type !== "table_open") continue;
      const rows: number[][] = [];
      for (; tokens[start]!.type !== "table_close"; start++) {
        if (tokens[start]!.type === "tr_open") rows.push([]);
        else if (/^t[hd]_open$/.test(tokens[start]!.type)) rows.at(-1)!.push(start);
      }
      const numeric = numericColumns(rows.slice(1).map((row) => row.map((cell) => tokens[cell + 1]!.content)));
      for (const row of rows) for (const column of numeric) {
        const cell = tokens[row[column] ?? -1];
        if (cell && !cell.attrGet("style")) cell.attrSet("style", "text-align:right");
      }
    }
  });
}
