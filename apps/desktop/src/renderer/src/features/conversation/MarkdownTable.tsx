import { useEffect, useRef, useState, type ReactNode } from "react";
import { cellsToHtml, cellsToMarkdown, tableCells } from "../../lib/table-text";
import { CheckIcon, CopyIcon } from "../shell/icons";
import "./message-tools.css";

/** A reply's table, copied once as both forms: a spreadsheet takes the cells, a text field takes Markdown. */
export function MarkdownTable({ children }: { children: ReactNode }) {
  const table = useRef<HTMLTableElement>(null);
  const [result, setResult] = useState<"copied" | "failed">();
  useEffect(() => {
    if (!result) return;
    const timer = window.setTimeout(() => setResult(undefined), 1800);
    return () => window.clearTimeout(timer);
  }, [result]);
  const copy = () => {
    if (!table.current) return;
    const item = new ClipboardItem({
      "text/plain": new Blob([cellsToMarkdown(tableCells(table.current, "markdown"))], { type: "text/plain" }),
      "text/html": new Blob([cellsToHtml(tableCells(table.current))], { type: "text/html" }),
    });
    navigator.clipboard.write([item]).then(() => setResult("copied"), () => setResult("failed"));
  };
  const label = result === "copied" ? "Table copied" : result === "failed" ? "Couldn’t copy the table" : "Copy table";
  return <div className="md-table-block">
    <div className="md-table-wrap" tabIndex={0} role="region" aria-label="Table"><table className="md-table" ref={table}>{children}</table></div>
    <button type="button" className="icon-btn md-table-copy" data-result={result} aria-label={label} title={label} onClick={copy}>
      {result === "copied" ? <CheckIcon size={13} /> : <CopyIcon size={13} />}
    </button>
    <span className="sr-only" role="status">{result ? label : ""}</span>
  </div>;
}
