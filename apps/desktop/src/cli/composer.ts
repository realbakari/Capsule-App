import type { Editor } from "./editor.js";
import { panel, type Layout } from "./conversation.js";
import type { Paint } from "./palette.js";
import type { Frame } from "./screen.js";
import { cleanLine, truncate, width } from "./text.js";

export interface MenuItem { name: string; hint?: string; argument?: string }
const MENU_ROWS = 7;
const LONGEST = 8;

/** The box a message is written in, with who will answer it on its last row. */
export function composer(editor: Editor, options: { placeholder: string; agent: string; model?: string; badges: readonly string[]; tight?: boolean }, at: Layout, paint: Paint): Frame {
  const view = editor.rows(at.inner);
  const longest = options.tight ? 3 : LONGEST;
  const first = Math.max(0, Math.min(view.row - longest + 1, view.rows.length - longest));
  const rows = view.rows.slice(first, first + longest);
  const right = options.badges.map((badge) => paint.yellow(badge)).join("  ");
  const who = truncate(`${options.agent}${options.model ? `  ${paint.muted(cleanLine(options.model))}` : ""}`, at.inner - width(right) - 2);
  return {
    lines: panel([
      ...(editor.empty ? [paint.muted(truncate(options.placeholder, at.inner))] : rows),
      ...(options.tight ? [] : [""]),
      `${who}${" ".repeat(Math.max(1, at.inner - width(who) - width(right)))}${right}`,
    ], at, paint, !options.tight),
    cursor: { row: (options.tight ? 0 : 1) + view.row - first, column: at.margin + 2 + view.column },
  };
}

/** Two ends of one row; the left gives way when both do not fit, then the right goes. */
export function ends(left: string, right: string, at: Layout): string {
  const lead = " ".repeat(at.margin + 2);
  if (width(right) + 12 > at.inner) return lead + truncate(left, at.inner);
  const start = truncate(left, at.inner - width(right) - 2);
  return `${lead}${start}${" ".repeat(Math.max(2, at.inner - width(start) - width(right)))}${right}`;
}

/** Commands or files that match what is being typed. */
export function menu(items: readonly MenuItem[], chosen: number, sign: string, at: Layout, paint: Paint, room = MENU_ROWS): string[] {
  const count = Math.max(1, Math.min(MENU_ROWS, room));
  const top = Math.max(0, Math.min(chosen - count + 2, items.length - count));
  const shown = items.slice(top, top + count);
  const names = Math.min(Math.floor(at.inner / 2), Math.max(12, ...shown.map((item) => width(item.name) + (item.argument ? width(item.argument) + 1 : 0) + 1)));
  return shown.map((item, index) => {
    const name = `${sign}${cleanLine(item.name)}${item.argument ? ` ${paint.muted(cleanLine(item.argument))}` : ""}`;
    const text = item.hint ? `${truncate(name, names)}${" ".repeat(Math.max(0, names - width(name)))}  ${paint.muted(cleanLine(item.hint))}` : name;
    const row = `  ${truncate(text, at.inner)}`;
    return `${" ".repeat(at.margin)}${top + index === chosen ? paint.row(row, at.width, true) : paint.raised(row, at.width)}`;
  });
}

/** Keys and what they do, as many as fit, the first ones first. */
export function keys(paint: Paint, pairs: ReadonlyArray<readonly [string, string]>, columns = Infinity): string {
  let line = "";
  for (const [key, label] of pairs) {
    const next = `${line}${line ? "   " : ""}${paint.bold(key)} ${paint.muted(label)}`;
    if (width(next) > columns) break;
    line = next;
  }
  return line;
}
