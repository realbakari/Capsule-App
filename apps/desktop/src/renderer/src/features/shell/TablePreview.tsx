import { useMemo } from "react";
import { delimitedRows } from "../../lib/delimited";
import { numericColumns } from "../../lib/numeric-columns";
import { MarkdownTable } from "../conversation/MarkdownTable";

/** Past this many rows a window of plain cells is slow to scroll; the source has them all. */
const ROWS = 1000;

/** A CSV or TSV file as a table, with its first row as the heading. */
export function TablePreview({ text, tabs }: { text: string; tabs: boolean }) {
  const { heading, rows, total, numeric } = useMemo(() => {
    const [first = [], ...rest] = delimitedRows(text, tabs);
    return { heading: first, rows: rest.slice(0, ROWS), total: rest.length, numeric: numericColumns(rest) };
  }, [text, tabs]);
  const side = (column: number) => numeric.has(column) ? { textAlign: "right" as const } : undefined;
  return <div className="file-table">
    {total > ROWS ? <p className="faint">The first {ROWS.toLocaleString()} of {total.toLocaleString()} rows. The source shows them all.</p> : null}
    <MarkdownTable>
      <thead><tr>{heading.map((cell, column) => <th key={column} style={side(column)}>{cell}</th>)}</tr></thead>
      <tbody>{rows.map((row, at) => <tr key={at}>{heading.map((_, column) => <td key={column} style={side(column)}>{row[column]}</td>)}</tr>)}</tbody>
    </MarkdownTable>
  </div>;
}
