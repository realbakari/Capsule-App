import { ellipsis } from "./message-text.js";
import { changeBetween, readToolChanges, type ToolFileChange } from "./tool-changes.js";
import { readToolPictures, type ToolPicture } from "./tool-pictures.js";
import { listedInput } from "./permission-rules.js";
import { isDisplayPath, record } from "./values.js";

/** Bounded display facts, not instructions to execute or permission to open files. */
export interface ToolActivityDetails {
  /** What the agent said this step is for, in its own words. A claim, so never shown in place of the command being approved. */
  purpose?: string;
  input?: string;
  /** The output, or its first lines when it was too long to keep whole. */
  output?: string;
  /** Why the agent's own rules or review stopped this step before it ran. */
  blocked?: string;
  /** The output's last lines, kept when the middle was dropped: errors and summaries print last. */
  outputTail?: string;
  /** Lines dropped between `output` and `outputTail`. */
  omittedLines?: number;
  /** A command's exit status, where the route reports one. */
  exitCode?: number;
  locations?: string[];
  /** What the step did to each file it wrote. */
  changes?: ToolFileChange[];
  /** Pictures the step returned or made. */
  pictures?: ToolPicture[];
  /** Pictures it returned that could not be kept. */
  missedPictures?: number;
  truncated?: boolean;
}

const TEXT_LIMIT = 2048;
/*
 * Output keeps a short head and a longer tail. Each part stays within the
 * 2 KB a saved event keeps of any one string, or saving would cut the tail
 * back to its first 2 KB and lose the end again.
 */
const HEAD_LIMIT = 768;
const HEAD_LINES = 12;
const TAIL_LIMIT = TEXT_LIMIT;
const TAIL_LINES = 40;
/** Text blocks gathered before the split; a runaway log is not held whole. */
const READ_LIMIT = 1024 * 1024;
/* eslint-disable no-control-regex -- Strip untrusted display controls. */
/** Text an agent or a program wrote, without terminal escapes and invisible controls. */
export const sanitizeDisplayText = (text: string) => text.replace(/\u001b\[[0-?]*[ -/]*[@-~]/gu, "")
  .replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/gu, "");
/* eslint-enable no-control-regex */

/**
 * A bare carriage return sends a terminal back to the start of its line, so a
 * progress bar writes over itself. Keep what each line ended as.
 */
function asDrawn(text: string): string {
  if (!text.includes("\r")) return text;
  return text.split("\n").map((line) => {
    const end = line.replace(/\r+$/u, "");
    return end.slice(end.lastIndexOf("\r") + 1);
  }).join("\n");
}

const exitCodeOf = (value: unknown): number | undefined => typeof value === "number" && Number.isInteger(value) && Math.abs(value) < 1_000_000 ? value : undefined;

function countLines(text: string): number {
  let lines = 1;
  for (let index = text.indexOf("\n"); index >= 0; index = text.indexOf("\n", index + 1)) lines++;
  return lines;
}

/**
 * Long output keeps its first and last lines. A failing build prints the
 * error at the end, and keeping only the first 2 KB showed the compiler
 * banner and dropped the line that said what broke.
 */
export function splitToolOutput(raw: string): Pick<ToolActivityDetails, "output" | "outputTail" | "omittedLines" | "truncated"> {
  const text = asDrawn(raw);
  const body = text.endsWith("\n") ? text.slice(0, -1) : text;
  const total = countLines(body);
  if (body.length <= TEXT_LIMIT && total <= HEAD_LINES + TAIL_LINES) return { output: sanitizeDisplayText(text) };
  const head: string[] = [];
  let size = 0;
  let start = 0;
  while (head.length < HEAD_LINES && start <= body.length) {
    const end = body.indexOf("\n", start);
    const stop = end < 0 ? body.length : end;
    let line = body.slice(start, stop);
    if (head.length && size + line.length > HEAD_LIMIT) break;
    if (line.length > HEAD_LIMIT) line = line.slice(0, HEAD_LIMIT);
    head.push(line);
    size += line.length + 1;
    start = stop + 1;
  }
  const tail: string[] = [];
  size = 0;
  let finish = body.length;
  // `start` is always the beginning of a line, so the tail never splits one the head kept.
  while (tail.length < TAIL_LINES && finish >= start) {
    const begin = Math.max(body.lastIndexOf("\n", finish - 1) + 1, start);
    let line = body.slice(begin, finish);
    if (tail.length && size + line.length > TAIL_LIMIT) break;
    if (line.length > TAIL_LIMIT) line = line.slice(-TAIL_LIMIT);
    tail.unshift(line);
    size += line.length + 1;
    finish = begin - 1;
  }
  const omitted = total - head.length - tail.length;
  // One huge line, such as a minified file: keep its start.
  if (!tail.length) return { output: sanitizeDisplayText(body.slice(0, TEXT_LIMIT)), truncated: true };
  // No whole line to drop, so it stays one text, cut in the middle.
  if (omitted <= 0) {
    const first = head.join("\n"), last = tail.join("\n"), room = TEXT_LIMIT - first.length - 2;
    return { output: sanitizeDisplayText(`${first}\n${last.length > room ? `…${last.slice(-room)}` : last}`), truncated: true };
  }
  return { output: sanitizeDisplayText(head.join("\n")), outputTail: sanitizeDisplayText(tail.join("\n")), omittedLines: omitted, truncated: true };
}

/** Select readable tool fields; never dump opaque objects, images or binary data into chat. */
export function readToolActivityDetails(value: unknown): ToolActivityDetails {
  const tool = record(value);
  const saved = record(tool.details);
  const details: ToolActivityDetails = {};
  // Display as literal text. Remove terminal escapes and invisible controls,
  // but do not rewrite code or interpret it as markdown/HTML.
  const clip = (text: string) => {
    if (text.length > TEXT_LIMIT) details.truncated = true;
    return sanitizeDisplayText(text.slice(0, TEXT_LIMIT));
  };
  const setOutput = (text: string) => Object.assign(details, splitToolOutput(text));
  const rawInput = tool.rawInput;
  const given = record(rawInput);
  const input = [saved.input, rawInput, given.command, listedInput(given.commands, "command")?.join("\n"), given.url, listedInput(given.requests, "url")?.join("\n"), given.query, given.pattern, given.skill, given.subject].find((item) => typeof item === "string");
  if (typeof input === "string") details.input = clip(input);
  // Only beside a command or a subagent's brief: elsewhere a field of this name is part of the work itself.
  const purpose = saved.purpose ?? (typeof given.command === "string" || typeof given.subagent_type === "string" ? given.description : undefined);
  if (typeof purpose === "string") {
    const line = sanitizeDisplayText(purpose.slice(0, 400)).replace(/\s+/gu, " ").trim();
    if (line) details.purpose = ellipsis(line, 160);
  }

  if (typeof saved.blocked === "string" && saved.blocked.trim()) details.blocked = clip(saved.blocked.trim());

  if (typeof saved.output === "string") {
    // Already split once; a saved head and tail are kept as they are.
    details.output = sanitizeDisplayText(saved.output.slice(0, TEXT_LIMIT));
    if (typeof saved.outputTail === "string") details.outputTail = sanitizeDisplayText(saved.outputTail.slice(-TAIL_LIMIT));
    if (typeof saved.omittedLines === "number" && saved.omittedLines > 0) details.omittedLines = Math.floor(saved.omittedLines);
  } else if (Array.isArray(tool.content)) {
    const blocks: string[] = [];
    let length = 0;
    if (tool.content.length > 32) details.truncated = true;
    for (const item of tool.content.slice(0, 32)) {
      const block = record(item);
      const content = record(block.content);
      if (block.type !== "content" || content.type !== "text" || typeof content.text !== "string") continue;
      blocks.push(content.text.slice(-READ_LIMIT));
      length += content.text.length + 1;
      if (length > READ_LIMIT) { details.truncated = true; break; }
    }
    // Content is a replacement snapshot, even when it contains only types we
    // cannot preview. Only omission preserves the previous displayed text.
    setOutput(blocks.join("\n"));
  }
  const raw = record(tool.rawOutput);
  if (details.output === undefined && tool.rawOutput != null) {
    const output = tool.rawOutput;
    if (typeof output === "string") setOutput(output);
    else {
      const parts = [raw.stdout, raw.stderr].filter((part): part is string => typeof part === "string");
      if (parts.length) setOutput(parts.join("\n"));
      else if (typeof raw.text === "string") setOutput(raw.text);
    }
  }
  // One agent writes the code over the output and nowhere else, and the command only as its title.
  const written = /^Command exited with code (\d+)\.\s*(?:Command output:\n)?/u.exec(details.output ?? "");
  if (written) {
    details.output = details.output!.slice(written[0].length);
    if (details.input === undefined && typeof tool.title === "string") details.input = clip(tool.title);
  }
  const exitCode = exitCodeOf(saved.exitCode) ?? exitCodeOf(tool.exitCode) ?? exitCodeOf(written ? Number(written[1]) : undefined) ?? exitCodeOf(raw.exitCode) ?? exitCodeOf(raw.exit_code) ?? exitCodeOf(record(raw.metadata).exit);
  if (exitCode !== undefined) details.exitCode = exitCode;
  const locations = Array.isArray(saved.locations) ? saved.locations : tool.locations;
  if (Array.isArray(locations)) {
    if (locations.length > 8) details.truncated = true;
    details.locations = locations.slice(0, 8).flatMap((location) => {
      const path = typeof location === "string" ? location : record(location).path;
      // Paths are identities. Never clip or sanitizeDisplayText one into a different file.
      return isDisplayPath(path) ? [path] : [];
    });
  }
  // An agent on the protocol sends a file's text before and after, as content.
  const diffs = !Array.isArray(tool.content) ? [] : tool.content.slice(0, 32).map(record)
    .filter((block) => block.type === "diff" && typeof block.path === "string" && typeof block.newText === "string")
    .map((block) => changeBetween(block.path as string, typeof block.oldText === "string" ? block.oldText : "", block.newText as string));
  const read = readToolChanges(saved.changes ?? tool.changes ?? diffs, sanitizeDisplayText);
  if (read) {
    details.changes = read.changes;
    if (read.more) details.truncated = true;
  }
  const pictures = readToolPictures(saved.pictures);
  if (pictures.length) details.pictures = pictures;
  if (typeof saved.missedPictures === "number" && saved.missedPictures > 0) details.missedPictures = Math.floor(saved.missedPictures);
  if (saved.truncated === true || tool.payloadTruncated === true) details.truncated = true;
  return details;
}

/** What a step shows where its output was. */
export const CLEARED_TOOL_OUTPUT = "Output removed to free up space.";
/** Shorter output is kept: it takes no space worth having back. */
const SHORT_OUTPUT = 500;

/**
 * A saved step without the long text its tool printed. What it was, what it
 * was given, how it ended and the files it changed all stay. Undefined when
 * there is nothing long to remove.
 */
export function clearToolOutput(data: Record<string, unknown>): Record<string, unknown> | undefined {
  const size = (value: unknown) => value === undefined ? 0 : (JSON.stringify(value) ?? "").length;
  const details = record(data.details);
  const { output, outputTail, omittedLines: _omitted, pictures, missedPictures: _missed, ...rest } = details;
  const content = Array.isArray(data.content) ? data.content : [];
  const printed = content.filter((item) => record(item).type === "content");
  if (!readToolPictures(pictures).length && size(output) + size(outputTail) + size(data.rawOutput) + size(printed) <= SHORT_OUTPUT) return undefined;
  const { rawOutput: _raw, ...left } = data;
  return {
    ...left,
    ...(Array.isArray(data.content) ? { content: content.filter((item) => record(item).type !== "content") } : {}),
    details: { ...rest, output: CLEARED_TOOL_OUTPUT },
  };
}
