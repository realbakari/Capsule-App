import { keys } from "./composer.js";
import type { Reading } from "./conversation.js";
import { Editor } from "./editor.js";
import type { Key } from "./keys.js";
import type { Paint } from "./palette.js";
import type { Frame } from "./screen.js";
import { cleanLine, truncate, width } from "./text.js";

/** Something that takes the whole window and gives an answer. */
export interface Overlay { render(columns: number, rows: number, paint: Paint): Frame; key(key: Key): void }

export interface Item<T> { value: T; label: string; detail?: string; note?: string; tone?: "yellow" | "red" | "green"; disabled?: boolean; search?: string }

/** The items that match every word typed, best first: a match at the start of the label leads. */
export function matching<T>(items: readonly Item<T>[], query: string): Item<T>[] {
  const words = query.toLowerCase().split(/\s+/u).filter(Boolean);
  if (!words.length) return [...items];
  const score = (item: Item<T>) => item.label.toLowerCase().startsWith(words[0]!) ? 0 : item.label.toLowerCase().includes(words[0]!) ? 1 : 2;
  return items.filter((item) => { const text = `${item.label} ${item.detail ?? ""} ${item.note ?? ""} ${item.search ?? ""}`.toLowerCase(); return words.every((word) => text.includes(word)); })
    .map((item, index) => ({ item, index })).sort((a, b) => score(a.item) - score(b.item) || a.index - b.index).map(({ item }) => item);
}

export class Picker<T> implements Overlay {
  private readonly editor = new Editor();
  private at = 0;
  private top = 0;
  constructor(private readonly options: { title: string; items: readonly Item<T>[]; empty: string; current?: T; done: (value: T | undefined) => void }) {
    this.at = Math.max(0, options.items.findIndex((item) => item.value === options.current));
  }

  private get shown(): Item<T>[] { return matching(this.options.items, this.editor.text); }

  render(columns: number, rows: number, paint: Paint): Frame {
    const size = Math.min(88, columns - (columns < 60 ? 2 : 8));
    const left = " ".repeat(Math.max(0, Math.floor((columns - size) / 2)));
    const items = this.shown;
    this.at = Math.max(0, Math.min(this.at, items.length - 1));
    const room = Math.max(1, rows - 9);
    this.top = Math.max(0, Math.min(this.top, items.length - room));
    if (this.at < this.top) this.top = this.at;
    if (this.at >= this.top + room) this.top = this.at - room + 1;
    const query = this.editor.text;
    const lines = ["", `${left}${paint.bold(this.options.title)}`, "", `${left}${paint.muted("›")} ${query || paint.muted("Type to filter")}`, `${left}${paint.line("─".repeat(size))}`, ""];
    for (const [index, item] of items.slice(this.top, this.top + room).entries()) {
      const chosen = this.top + index === this.at;
      const note = item.note ? (item.tone ? paint[item.tone] : paint.muted)(cleanLine(item.note)) : "";
      const space = size - 4 - width(note) - 2;
      const label = item.disabled ? paint.muted(cleanLine(item.label)) : chosen ? paint.bold(cleanLine(item.label)) : cleanLine(item.label);
      const detail = item.detail ? `  ${paint.muted(cleanLine(item.detail))}` : "";
      const text = truncate(`${label}${detail}`, space);
      lines.push(left + paint.row(`  ${text}${" ".repeat(Math.max(2, size - 4 - width(text) - width(note)))}${note}  `, size, chosen));
    }
    if (!items.length) lines.push(`${left}  ${paint.muted(query ? `Nothing matches ${cleanLine(query)}.` : this.options.empty)}`);
    while (lines.length < rows - 2) lines.push("");
    const count = items.length > room ? `${this.at + 1} of ${items.length}` : "";
    const hint = keys(paint, [["↑↓", "move"], ["enter", "choose"], ["esc", "back"]], size - count.length - 2);
    lines.push(`${left}${hint}${" ".repeat(Math.max(1, size - width(hint) - count.length))}${paint.muted(count)}`);
    return { lines, cursor: { row: 3, column: left.length + 2 + width(this.editor.before()) } };
  }

  key(key: Key): void {
    const count = this.shown.length;
    switch (key.name) {
      case "escape": if (this.editor.empty) this.options.done(undefined); else this.editor.set(""); return;
      case "interrupt": case "end-of-input": this.options.done(undefined); return;
      case "enter": { const item = this.shown[this.at]; if (item && !item.disabled) this.options.done(item.value); return; }
      case "up": this.at = count ? (this.at + count - 1) % count : 0; return;
      case "down": case "tab": this.at = count ? (this.at + 1) % count : 0; return;
      case "page-up": this.at = Math.max(0, this.at - 10); return;
      case "page-down": this.at = Math.min(Math.max(0, count - 1), this.at + 10); return;
      case "text": case "paste": this.editor.insert(cleanLine(key.text) || " "); this.at = 0; return;
      case "backspace": this.editor.backspace(); this.at = 0; return;
      case "delete-word": this.editor.deleteWord(); this.at = 0; return;
      case "delete-to-start": this.editor.deleteToStart(); this.at = 0; return;
      default:
    }
  }
}

/** Text to read: a diff, a long command, the help. */
export class Reader implements Overlay {
  private top = 0;
  private page = 10;
  private count = 0;
  private made?: { columns: number; reading: Reading };
  constructor(private options: { title: string; note?: string; text: (columns: number) => Reading; done: () => void }) {}

  /** The same thing, read again: the place in it is kept. */
  update(next: { title: string; note?: string; text: (columns: number) => Reading }): void {
    this.options = { ...this.options, ...next };
    this.made = undefined;
  }

  render(columns: number, rows: number, paint: Paint): Frame {
    const size = Math.min(140, columns - (columns < 60 ? 0 : 4));
    const left = columns < 60 ? "" : "  ";
    if (this.made?.columns !== size) this.made = { columns: size, reading: this.options.text(size) };
    const { lines: all, stops = [] } = this.made.reading;
    this.page = Math.max(1, rows - 5);
    this.count = all.length;
    this.top = Math.max(0, Math.min(this.top, all.length - this.page));
    const title = `${paint.bold(cleanLine(this.options.title))}${this.options.note ? `  ${this.options.note}` : ""}`;
    // Past its heading, a file's name stays in sight.
    const last = [...stops].reverse().find((stop) => stop.at <= this.top);
    const here = last && last.at < this.top ? last.name : "";
    const name = here && width(title) + 6 < size ? truncate(here, size - width(title) - 3) : "";
    const lines = ["", `${left}${title}${name ? `${" ".repeat(size - width(title) - width(name))}${paint.muted(name)}` : ""}`, "", ...all.slice(this.top, this.top + this.page).map((line) => left + line)];
    while (lines.length < rows - 1) lines.push("");
    const place = all.length > this.page ? `${Math.round((Math.min(all.length, this.top + this.page) / all.length) * 100)}%` : "";
    const hint = keys(paint, [["esc", "back"], ...(place ? [["↑↓", "scroll"], ["space", "next page"]] as const : []), ...(place && stops.length > 1 ? [["tab", "next file"]] as const : [])], size - place.length - 2);
    lines.push(`${left}${hint}${" ".repeat(Math.max(1, size - width(hint) - place.length))}${paint.muted(place)}`);
    return { lines };
  }

  key(key: Key): void {
    const to = (value: number) => { this.top = Math.max(0, Math.min(value, this.count - this.page)); };
    const stops = this.made?.reading.stops ?? [];
    if (key.name === "tab") to(stops.find((stop) => stop.at > this.top)?.at ?? this.count);
    else if (key.name === "back-tab") to([...stops].reverse().find((stop) => stop.at < this.top)?.at ?? 0);
    else if (key.name === "escape" || key.name === "interrupt" || key.name === "end-of-input" || key.name === "enter" || (key.name === "text" && key.text === "q")) this.options.done();
    else if (key.name === "up" || (key.name === "text" && key.text === "k")) to(this.top - 1);
    else if (key.name === "down" || (key.name === "text" && key.text === "j")) to(this.top + 1);
    else if (key.name === "page-up" || (key.name === "text" && key.text === "b")) to(this.top - this.page + 1);
    else if (key.name === "page-down" || (key.name === "text" && key.text === " ")) to(this.top + this.page - 1);
    else if (key.name === "home" || (key.name === "text" && key.text === "g")) to(0);
    else if (key.name === "end" || (key.name === "text" && key.text === "G")) to(this.count);
  }
}
