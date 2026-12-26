/*
 * Text for a terminal. Everything an agent, a file or a title says is data: an
 * escape sequence in it could move the cursor, rewrite what is above it or set
 * the clipboard, so it is taken out before anything is measured or drawn.
 */

/* eslint-disable no-control-regex -- Taking terminal controls out is the point. */
const ESCAPES = /\u001b(?:\[[0-?]*[ -/]*[@-~]|[\]PX^_][^\u0007\u001b\n]*(?:\u0007|\u001b\\)|[ -/]*[0-~])/gu;
const CONTROLS = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069\u200e\u200f\ufeff]/gu;
const STYLE = /\u001b\[[0-9;]*m/gu;
/* eslint-enable no-control-regex */

export const clean = (value: string): string => value.replace(/\r\n?/gu, "\n").replace(ESCAPES, "").replace(CONTROLS, "").replaceAll("\t", "    ");
/**
 * For what a person is asked to allow: a control character is shown, not taken
 * out. Something hidden there would still run.
 */
export const reveal = (value: string): string => clean(value.replace(/\r\n/gu, "\n").replace(CONTROLS, (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, "0")}`));
export const cleanLine = (value: string): string => clean(value).replace(/\s+/gu, " ").trim();
export const unstyled = (value: string): string => value.replace(STYLE, "");

const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });
export const graphemes = (text: string): string[] => Array.from(segmenter.segment(text), (part) => part.segment);

function wide(code: number): boolean {
  return code >= 0x1100 && (code <= 0x115f || code === 0x2329 || code === 0x232a || (code >= 0x2e80 && code <= 0xa4cf && code !== 0x303f) ||
    (code >= 0xac00 && code <= 0xd7a3) || (code >= 0xf900 && code <= 0xfaff) || (code >= 0xfe30 && code <= 0xfe6f) || (code >= 0xff00 && code <= 0xff60) ||
    (code >= 0xffe0 && code <= 0xffe6) || (code >= 0x1f300 && code <= 0x1f64f) || (code >= 0x1f900 && code <= 0x1f9ff) || (code >= 0x20000 && code <= 0x3fffd));
}
/** How many columns one character takes. */
export function charWidth(char: string): number {
  const code = char.codePointAt(0) ?? 0;
  if (code < 0x7f) return code < 32 ? 0 : 1;
  if (/^[\p{M}\u200b-\u200d]/u.test(char)) return 0;
  return wide(code) || /\p{Emoji_Presentation}|\ufe0f/u.test(char) ? 2 : 1;
}
const PLAIN = /^[\x20-\x7e]*$/u;
export function width(text: string): number {
  const bare = unstyled(text);
  return PLAIN.test(bare) ? bare.length : graphemes(bare).reduce((total, char) => total + charWidth(char), 0);
}

/** One line cut to fit, with an ellipsis. Styles inside it are kept and closed. */
export function truncate(text: string, columns: number): string {
  if (columns <= 0) return "";
  if (width(text) <= columns) return text;
  let used = 0;
  let out = "";
  for (const token of tokens(text)) {
    if (token.style) { out += token.text; continue; }
    if (used + token.width > columns - 1) break;
    out += token.text; used += token.width;
  }
  return `${out}…${out.includes("\u001b[") ? "\u001b[0m" : ""}`;
}

interface Token { text: string; width: number; style: boolean }
function tokens(text: string): Token[] {
  const out: Token[] = [];
  let at = 0;
  for (const match of text.matchAll(STYLE)) {
    for (const char of graphemes(text.slice(at, match.index))) out.push({ text: char, width: charWidth(char), style: false });
    out.push({ text: match[0], width: 0, style: true });
    at = match.index + match[0].length;
  }
  for (const char of graphemes(text.slice(at))) out.push({ text: char, width: charWidth(char), style: false });
  return out;
}

/** Wraps one styled line at spaces, or inside a word too long for the line. An open style carries on to the next line. */
export function wrap(text: string, columns: number, indent = ""): string[] {
  const room = Math.max(4, columns);
  if (width(text) <= room) return [text];
  const lines: string[] = [];
  let line: Token[] = [];
  let used = 0;
  let space = -1;
  const open: string[] = [];
  const track = (token: Token) => {
    if (/\[(?:0|22|23|24|39|49)?m$/u.test(token.text)) { if (/\[0?m$/u.test(token.text)) open.length = 0; else open.pop(); }
    else open.push(token.text);
  };
  const flush = (count: number, drop: number) => {
    const next = line.slice(count + drop);
    const body = line.slice(0, count);
    open.length = 0;
    // What is still open at the end of this line was opened on it or carried into it.
    for (const token of body) if (token.style) track(token);
    const carried = [...open];
    lines.push(body.map((token) => token.text).join("").trimEnd() + (carried.length ? "\u001b[0m" : ""));
    const lead: Token[] = [...(indent ? [{ text: indent, width: width(indent), style: false }] : []), ...carried.map((style) => ({ text: style, width: 0, style: true }))];
    line = [...lead, ...next];
    used = line.reduce((total, token) => total + token.width, 0);
    space = -1;
    for (let index = lead.length; index < line.length; index++) if (line[index]!.text === " ") space = index;
  };
  for (const token of tokens(text)) {
    if (!token.style && used + token.width > room) {
      if (token.text === " ") { flush(line.length, 0); continue; }
      if (space > 0) flush(space, 1); else flush(line.length, 0);
    }
    if (token.text === " ") space = line.length;
    line.push(token);
    used += token.width;
  }
  if (line.some((token) => !token.style && token.text.trim())) lines.push(line.map((token) => token.text).join(""));
  return lines;
}

/** Unstyled text from one column up to another. A wide character counts where it starts. */
export function sliceColumns(text: string, from: number, to: number): string {
  let at = 0;
  let out = "";
  for (const char of graphemes(text)) { if (at >= from && at < to) out += char; at += charWidth(char); }
  return out;
}
/** A styled line with some of its columns shown as selected. */
export function reversed(text: string, from: number, to: number): string {
  let at = 0;
  let on = false;
  let out = "";
  for (const token of tokens(text)) {
    // A reset inside what is selected would end it early.
    if (token.style) { out += token.text + (on ? "\u001b[7m" : ""); continue; }
    const inside = at >= from && at < to;
    if (inside !== on) { out += inside ? "\u001b[7m" : "\u001b[27m"; on = inside; }
    out += token.text;
    at += token.width;
  }
  return on ? `${out}\u001b[27m` : out;
}

export const pad = (text: string, columns: number): string => text + " ".repeat(Math.max(0, columns - width(text)));

export function duration(ms: number): string {
  const seconds = Math.max(0, Math.round(ms / 1000));
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  return minutes < 60 ? `${minutes}m ${seconds % 60}s` : `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

export function ago(iso: string, now = Date.now()): string {
  const minutes = Math.floor((now - Date.parse(iso)) / 60_000);
  if (!Number.isFinite(minutes) || minutes < 1) return "now";
  if (minutes < 60) return `${minutes}m`;
  if (minutes < 60 * 24) return `${Math.floor(minutes / 60)}h`;
  return `${Math.floor(minutes / 1440)}d`;
}
