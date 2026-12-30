/** The rows of a CSV or TSV file. A quoted cell can hold the separator, a line break and a doubled quote. */
export function delimitedRows(text: string, tabs: boolean): string[][] {
  const [heading = ""] = text.split("\n", 1);
  // A spreadsheet in much of Europe writes semicolons, since the comma is its decimal point.
  const separator = tabs ? "\t" : heading.split(";").length > heading.split(",").length ? ";" : ",";
  const rows: string[][] = [[]];
  let cell = "";
  let quoted = false;
  const endCell = () => { rows.at(-1)!.push(cell); cell = ""; };
  for (let at = text.startsWith("\uFEFF") ? 1 : 0; at < text.length; at++) {
    const char = text[at]!;
    if (quoted) {
      if (char !== '"') cell += char;
      else if (text[at + 1] === '"') { cell += '"'; at++; }
      else quoted = false;
    } else if (char === '"' && cell === "") quoted = true;
    else if (char === separator) endCell();
    else if (char === "\n") { endCell(); rows.push([]); }
    else if (char !== "\r") cell += char;
  }
  if (cell || rows.at(-1)!.length) endCell();
  return rows.filter((row) => row.some((value) => value !== ""));
}
