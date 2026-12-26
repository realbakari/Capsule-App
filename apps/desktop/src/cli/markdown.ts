import type { Paint } from "./palette.js";
import { clean, pad, truncate, width, wrap } from "./text.js";

/** `code`, **bold**, *italic*, and links with their address, on one line. Anything else is left as written. */
export function inline(text: string, paint: Paint): string {
  return text.split(/(`+[^`]+?`+)/u).map((part, index) => index % 2 ? paint.code(part.replace(/^`+ ?| ?`+$/gu, ""))
    : part
      .replace(/!?\[([^\]\n]+)\]\(<?([^)\s>]+)>?(?:\s+"[^"]*")?\)/gu, (_all, label: string, target: string) => label === target ? paint.underline(target) : `${label} ${paint.muted(`(${target})`)}`)
      .replace(/\*\*(?=\S)(.+?)(?<=\S)\*\*|__(?=\S)(.+?)(?<=\S)__/gu, (_all, first?: string, second?: string) => paint.bold(first ?? second ?? ""))
      .replace(/(?<![\w*])\*(?=\S)([^*\n]+?)(?<=\S)\*(?![\w*])|(?<!\w)_(?=\S)([^_\n]+?)(?<=\S)_(?!\w)/gu, (_all, first?: string, second?: string) => paint.italic(first ?? second ?? ""))
      .replace(/\\([\\`*_{}[\]()#+.!|>-])/gu, "$1")).join("");
}

const cells = (row: string) => row.trim().replace(/^\||\|$/gu, "").split(/(?<!\\)\|/u).map((cell) => cell.trim().replaceAll("\\|", "|"));

function table(rows: string[][], columns: number, paint: Paint): string[] {
  const styled = rows.map((row, index) => row.map((cell) => index ? inline(cell, paint) : paint.bold(inline(cell, paint))));
  const count = Math.max(...rows.map((row) => row.length));
  const natural = Array.from({ length: count }, (_value, index) => Math.max(3, ...styled.map((row) => width(row[index] ?? ""))));
  const room = columns - (count - 1) * 2;
  // Too narrow for columns: each row as its own short list, so nothing is cut.
  if (natural.reduce((total, size) => total + size, 0) > room) {
    const [head = [], ...body] = styled;
    return body.flatMap((row, index) => [...(index ? [""] : []), ...row.flatMap((cell, at) => wrap(`${head[at] ?? ""}  ${cell}`, columns, "  "))]);
  }
  const line = (row: string[]) => natural.map((size, index) => pad(row[index] ?? "", size)).join("  ").trimEnd();
  return [line(styled[0]!), paint.line(natural.map((size) => "─".repeat(size)).join("  ")), ...styled.slice(1).map(line)];
}

/** Markdown as terminal lines, each no wider than `columns`. */
export function markdown(source: string, columns: number, paint: Paint): string[] {
  const lines = clean(source).split("\n");
  const out: string[] = [];
  let paragraph: string[] = [];
  const flush = () => {
    if (paragraph.length) out.push(...wrap(inline(paragraph.join(" "), paint), columns));
    paragraph = [];
  };
  const gap = () => { flush(); if (out.length && out.at(-1) !== "") out.push(""); };
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index]!;
    const fence = /^\s*(`{3,}|~{3,})\s*([\w+#.-]*)/u.exec(line);
    if (fence) {
      gap();
      const code: string[] = [];
      for (index++; index < lines.length && !new RegExp(`^\\s*${fence[1]![0]}{${fence[1]!.length},}\\s*$`, "u").test(lines[index]!); index++) code.push(lines[index]!);
      const diff = fence[2] === "diff" || fence[2] === "patch";
      for (const text of code) {
        // Code is wrapped, never cut: a cut command would copy as a different one.
        for (const part of wrap(text, columns - 2)) out.push(`${paint.line("│")} ${diff && /^\+(?!\+\+)/u.test(text) ? paint.green(part) : diff && /^-(?!--)/u.test(text) ? paint.red(part) : part}`);
      }
      out.push("");
      continue;
    }
    if (!line.trim()) { gap(); continue; }
    const heading = /^\s{0,3}(#{1,6})\s+(.+?)\s*#*$/u.exec(line);
    if (heading) { gap(); out.push(...wrap(paint.bold(inline(heading[2]!, paint)), columns)); continue; }
    if (/^\s{0,3}(?:[-*_]\s*){3,}$/u.test(line)) { gap(); out.push(paint.line("─".repeat(Math.min(columns, 24))), ""); continue; }
    if (line.includes("|") && /^\s*\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)*\|?\s*$/u.test(lines[index + 1] ?? "") && (lines[index + 1] ?? "").includes("-")) {
      gap();
      const rows = [cells(line)];
      for (index += 2; index < lines.length && lines[index]!.includes("|") && lines[index]!.trim(); index++) rows.push(cells(lines[index]!));
      index--;
      out.push(...table(rows, columns, paint), "");
      continue;
    }
    const item = /^(\s*)([-*+]|\d{1,4}[.)])\s+(.*)$/u.exec(line);
    if (item) {
      flush();
      const depth = Math.min(4, Math.floor(item[1]!.length / 2));
      const task = /^\[([ xX])\]\s+/u.exec(item[3]!);
      const mark = task ? (task[1] === " " ? "☐" : "☑") : /\d/u.test(item[2]!) ? item[2]! : "•";
      const lead = `${"  ".repeat(depth)}${mark} `;
      let body = task ? item[3]!.slice(task[0].length) : item[3]!;
      // A list item's own following lines, up to the next item or blank line.
      while (index + 1 < lines.length && /^\s{2,}\S/u.test(lines[index + 1]!) && !/^\s*(?:[-*+]|\d{1,4}[.)])\s|^\s*(?:`{3,}|~{3,})/u.test(lines[index + 1]!)) body += ` ${lines[++index]!.trim()}`;
      out.push(...wrap(lead + inline(body, paint), columns, " ".repeat(width(lead))));
      continue;
    }
    const quote = /^\s{0,3}>\s?(.*)$/u.exec(line);
    if (quote) { flush(); out.push(...wrap(inline(quote[1]!, paint), columns - 2).map((part) => `${paint.line("│")} ${paint.muted(part)}`)); continue; }
    paragraph.push(line.trim());
    // Two spaces or a backslash at the end ask for a line break.
    if (/(?: {2}|\\)$/u.test(line)) { paragraph.push(paragraph.pop()!.replace(/\\$/u, "")); flush(); }
  }
  flush();
  while (out.at(-1) === "") out.pop();
  return out;
}

export const oneLine = (text: string, columns: number): string => truncate(clean(text).replace(/\s+/gu, " ").trim(), columns);
