import { changedLines, modeChangeText, summarizeToolRun, toolLabel, type ApprovalRequest, type AgentQuestion, type DiffFile, type Run, type RunTask, type ToolObservation } from "@capsule/shared";
import { markdown } from "./markdown.js";
import type { Paint } from "./palette.js";
import { clean, cleanLine, duration, reveal, truncate, width, wrap } from "./text.js";

/*
 * What a conversation looks like as terminal lines. Everything here is a pure
 * function of what it is given, so it is the same live, on resume and in a test.
 *
 * All text starts in one column. Panels reach a little past it on each side,
 * and the marks that say what a line is sit in the gutter to its left.
 */

export interface Layout { margin: number; width: number; inner: number }
/** All the columns there are, but for a narrow margin on each side. */
export function layout(columns: number): Layout {
  const margin = columns < 60 ? 0 : 1;
  const size = Math.max(16, columns - margin * 2);
  return { margin, width: size, inner: size - 4 };
}
const space = (count: number) => " ".repeat(Math.max(0, count));

/**
 * A raised block of rows, or the rows alone between hairlines where the terminal's colors are unknown.
 * Its edges are whole rows: half-blocks leave a seam in terminals that take them from the font.
 */
export function panel(rows: readonly string[], at: Layout, paint: Paint, edges = true): string[] {
  const lead = space(at.margin);
  const edge = !edges ? [] : [lead + (paint.painted ? paint.raised("", at.width) : paint.line("─".repeat(at.width)))];
  return [...edge, ...rows.map((row) => lead + paint.raised(`  ${row}`, at.width)), ...edge];
}

const gutter = (sign: string, at: Layout) => `${space(at.margin)}${sign} `;
const body = (lines: readonly string[], at: Layout) => lines.map((line) => line ? space(at.margin + 2) + line : "");

export function userMessage(content: string, files: readonly string[], at: Layout, paint: Paint): string[] {
  const rows = [...clean(content).trim().split("\n").flatMap((line) => line ? wrap(line, at.inner) : [""]), ...files.map((name) => paint.muted(truncate(`+ ${cleanLine(name)}`, at.inner)))];
  if (paint.painted) return panel(rows, at, paint, false);
  return rows.map((row, index) => (index ? space(at.margin + 2) : gutter(paint.bold("›"), at)) + row);
}

export const reply = (content: string, at: Layout, paint: Paint): string[] => body(markdown(content, at.inner, paint), at);

export function notice(text: string, at: Layout, paint: Paint, tone: "muted" | "red" | "yellow" | "green" = "muted"): string[] {
  const sign = tone === "red" ? paint.red("✕") : tone === "yellow" ? paint.yellow("●") : tone === "green" ? paint.green("✓") : paint.line("·");
  return clean(text).trim().split("\n").flatMap((line) => wrap(tone === "muted" ? paint.muted(line) : line, at.inner)).map((line, index) => (index ? space(at.margin + 2) : gutter(sign, at)) + line);
}

export const lineCount = (added: number, removed: number, paint: Paint) => [added ? paint.green(`+${added}`) : "", removed ? paint.red(`−${removed}`) : ""].filter(Boolean).join(" ");

/** A file by the end of its path when it is long: the name is what tells two apart. */
export function shortPath(file: string, columns: number): string {
  const bare = cleanLine(file);
  if (width(bare) <= columns) return bare;
  const parts = bare.split("/");
  while (parts.length > 1 && width(`…/${parts.join("/")}`) > columns) parts.shift();
  return truncate(`…/${parts.join("/")}`, columns);
}

const under = (file: string, root: string | undefined) => root && file.startsWith(`${root}/`) ? file.slice(root.length + 1) : file;

/**
 * A run of steps, once the agent has moved on: one line for what it did, one
 * for each file it changed, and one for each step that failed. The rest is in the app.
 */
export function steps(tools: readonly ToolObservation[], at: Layout, paint: Paint, root?: string): string[] {
  if (!tools.length) return [];
  const settled = tools.map((tool) => tool.status === "running" || tool.status === "waiting" ? { ...tool, status: "completed" } : tool);
  const only = tools.length === 1 ? tools[0]! : undefined;
  const said = only ? toolLabel({ ...only, status: only.status === "running" ? "completed" : only.status }) : summarizeToolRun(settled);
  const changes = new Map<string, { added: number; removed: number }>();
  for (const change of tools.filter((tool) => tool.status !== "failed" && tool.status !== "denied").flatMap((tool) => tool.details?.changes ?? [])) {
    const before = changes.get(change.path) ?? { added: 0, removed: 0 };
    changes.set(change.path, { added: before.added + change.added, removed: before.removed + change.removed });
  }
  const failed = tools.filter((tool) => tool.status === "failed" || tool.status === "denied");
  const lines = only && (failed.length || (changes.size === 1 && only.details?.changes)) ? [] : [`${gutter(paint.line("⠒"), at)}${paint.muted(truncate(cleanLine(said), at.inner))}`];
  for (const [file, { added, removed }] of changes) {
    const count = lineCount(added, removed, paint);
    lines.push(`${gutter(paint.line("±"), at)}${shortPath(under(file, root), at.inner - width(count) - 2)}${count ? `  ${count}` : ""}`);
  }
  for (const tool of failed) {
    const why = tool.status === "denied" ? "not allowed" : tool.details?.exitCode !== undefined ? `exit ${tool.details.exitCode}` : "failed";
    lines.push(`${gutter(paint.red("✕"), at)}${truncate(cleanLine(toolLabel(tool)), at.inner - why.length - 2)}  ${paint.muted(why)}`);
  }
  return lines;
}

/** The line that closes a turn. */
export function turnEnd(run: Run, tools: readonly ToolObservation[], at: Layout, paint: Paint, plan: readonly RunTask[] = []): string[] {
  const took = duration(Date.parse(run.completedAt ?? run.updatedAt) - Date.parse(run.createdAt));
  if (run.status === "failed" || run.status === "blocked") return notice(`${(cleanLine(run.error ?? "") || "The turn did not finish").replace(/\.$/u, "")} ${paint.muted(`· ${took}`)}`, at, paint, "red");
  const files = new Set(tools.flatMap((tool) => tool.details?.changes?.map((change) => change.path) ?? [])).size;
  const lines = changedLines(tools);
  const left = plan.filter((task) => task.status !== "completed").length;
  const parts = [run.status === "cancelled" ? `Stopped after ${took}` : took, files ? `${files} ${files === 1 ? "file" : "files"} changed` : "", left ? `${left} of ${plan.length} tasks not done` : ""].filter(Boolean).join(" · ");
  return [`${gutter(run.status === "cancelled" ? paint.line("⠿") : paint.green("⠿"), at)}${paint.muted(parts)}${lines ? `  ${lineCount(lines.added, lines.removed, paint)}` : ""}`];
}

/** A turn's steps to read: the agent's own list, then each step with what it was given, what it changed and what came back. */
export function stepText(tools: readonly ToolObservation[], plan: readonly RunTask[], columns: number, paint: Paint, root?: string): string[] {
  const inner = columns - 2;
  const block = (text: string, tone: (part: string) => string) => clean(text).trimEnd().split("\n").flatMap((line) => line ? wrap(line, inner) : [""]).map((line) => line ? `  ${tone(line)}` : "");
  const tasks = plan.map((task) => {
    const sign = task.status === "completed" ? paint.green("⠿") : task.status === "inProgress" ? paint.bold("⠶") : paint.line("⠒");
    const text = truncate(cleanLine(task.content), inner);
    return `${sign} ${task.status === "completed" ? paint.muted(text) : task.status === "inProgress" ? paint.bold(text) : text}`;
  });
  let tall = tasks.length > 0;
  return [...tasks, ...tools.flatMap((tool, index) => {
    const { details } = tool;
    const failed = tool.status === "failed" || tool.status === "denied";
    const label = cleanLine(toolLabel(tool));
    const state = tool.status === "running" ? "running" : tool.status === "waiting" ? "waits for you" : tool.status === "denied" ? "not allowed" : failed ? details?.exitCode !== undefined ? `exit ${details.exitCode}` : "failed" : "";
    const given = details?.input?.trim();
    const omitted = details?.omittedLines ? [`  ${paint.line(`┈ ${details.omittedLines} more ${details.omittedLines === 1 ? "line" : "lines"}`)}`] : [];
    const more = [
      ...(given && cleanLine(given) !== label ? block(given, (part) => part) : []),
      ...(details?.changes ?? []).map((change) => { const count = lineCount(change.added, change.removed, paint); return `  ${shortPath(under(change.path, root), inner - width(count) - 2)}  ${count}`; }),
      ...(details?.output ? block(details.output, paint.muted) : []), ...omitted,
      ...(details?.outputTail ? block(details.outputTail, paint.muted) : []),
    ];
    // Steps with nothing under them stand together; one with something has room around it.
    const apart = tall || (index > 0 && more.length > 0);
    tall = more.length > 0;
    return [
      ...(apart ? [""] : []),
      `${failed ? paint.red("✕") : paint.line("⠒")} ${paint.bold(truncate(label, inner - state.length - 2))}${state ? `  ${(failed ? paint.red : paint.muted)(state)}` : ""}`,
      ...more,
    ];
  })];
}

/** Text so far, cut where a finished block ends, so what is above can be printed for good. Never inside a code fence. */
export function finishedPart(source: string): number {
  let fence = "";
  let at = 0;
  let end = 0;
  for (const line of source.split("\n")) {
    const mark = /^\s*(`{3,}|~{3,})/u.exec(line)?.[1];
    if (mark && !fence) fence = mark;
    else if (mark && mark.startsWith(fence)) fence = "";
    at += line.length + 1;
    if (!fence && !line.trim() && at <= source.length) end = at;
  }
  return end;
}

/** What of a whole message is not on screen yet, when its start was printed as it arrived. */
export function unseen(message: string, shown: string): string {
  let index = 0;
  for (const char of shown) {
    if (/\s/u.test(char)) continue;
    while (index < message.length && /\s/u.test(message[index]!)) index++;
    if (!message.startsWith(char, index)) return message;
    index += char.length;
  }
  return message.slice(index).replace(/^\s*\n/u, "");
}

export interface Choice { key: string; label: string }

/** What the agent asks to do, in full where it fits in `rows`: nobody should allow what they were not shown. */
export function permission(approval: ApprovalRequest, options: { title?: string; choices: readonly Choice[]; rows: number; root?: string }, at: Layout, paint: Paint): string[] {
  const { details } = approval;
  const who = cleanLine(approval.agentName) || "The agent";
  const exact = details?.command ?? details?.url;
  const paths = (details?.locations ?? []).map((file) => under(cleanLine(reveal(file)), options.root));
  const kind = details?.subject?.kind;
  const asks = details?.command ? "wants to run a command" : details?.url ? "wants to open an address"
    : kind === "edit" || details?.kind === "edit" ? `wants to edit ${paths.length > 1 ? `${paths.length} files` : "a file"}`
      : details?.kind === "delete" ? "wants to delete" : details?.kind === "read" ? "wants to read outside the project" : `wants to use ${cleanLine(approval.action)}`;
  const what = exact ? reveal(exact).trimEnd().split("\n").flatMap((line) => wrap(line, at.inner - 2))
    : paths.length ? paths.map((file) => shortPath(file, at.inner)) : wrap(cleanLine(reveal(approval.target)), at.inner);
  const preview = !exact && details?.preview ? reveal(details.preview).trimEnd().split("\n").map((line) => truncate(/^\+/u.test(line) ? paint.green(line) : /^-/u.test(line) ? paint.red(line) : paint.muted(line), at.inner)) : [];
  const all = [...what, ...(preview.length ? ["", ...preview] : [])];
  const head = [`${paint.yellow("●")} ${paint.bold(truncate(`${who} ${asks}`, at.inner - 2))}`, ...(options.title ? [paint.muted(truncate(`In ${cleanLine(options.title)}`, at.inner))] : [])];
  const answers = choices(options.choices, at, paint);
  // A short window gives up the space around it, then the agent's reason, before any of what is asked.
  const airy = options.rows >= head.length + answers.length + 8;
  const gap = airy ? [""] : [];
  const left = options.rows - head.length - answers.length - (airy ? 4 : 0);
  const partly = details?.truncated && !exact ? [paint.muted("The agent sent only part of this.")] : [];
  const said = cleanLine(approval.reason);
  const reason = said && said !== cleanLine(approval.target) ? ["", ...wrap(paint.muted(said), at.inner).slice(0, 3)] : [];
  const why = left - reason.length >= all.length + partly.length ? reason : [];
  const fits = all.length + partly.length <= left;
  const shown = fits ? all : all.slice(0, Math.max(1, left - 1));
  const hidden = all.length - shown.length;
  return panel([
    ...head, ...gap, ...shown,
    ...(hidden ? [paint.yellow(truncate(`${hidden} more ${hidden === 1 ? "line" : "lines"}. Press v to read all of it.`, at.inner))] : partly),
    ...why, ...gap, ...answers,
  ], at, paint, airy);
}

/** Every line of a request, for reading in full. */
export const permissionText = (approval: ApprovalRequest): string => [approval.details?.command ?? approval.details?.url ?? approval.target, approval.details?.preview ?? ""].filter(Boolean).map(reveal).join("\n\n");

/** Keys and what they do, on one line where they fit. */
export function choices(items: readonly Choice[], at: Layout, paint: Paint): string[] {
  const parts = items.map(({ key, label }) => `${paint.bold(key)} ${paint.muted(label)}`);
  const line = parts.join("   ");
  return width(line) <= at.inner ? [line] : parts.map((part) => truncate(part, at.inner));
}

/** A question's heading, and its answers with the row the arrows are on. */
export function question(asked: AgentQuestion, options: { who: string; title?: string; index: number; count: number; chosen: ReadonlySet<number>; at: number; typing: boolean }, at: Layout, paint: Paint): { head: string[]; rows: string[]; here: number } {
  const answers = asked.options.map((option, index) => {
    const here = index === options.at && !options.typing;
    const box = asked.multiSelect ? (options.chosen.has(index) ? `${paint.green("■")} ` : `${paint.line("□")} `) : "";
    const label = `${here ? paint.bold("›") : " "} ${box}${paint.muted(String(index + 1))} ${here ? paint.bold(cleanLine(option.label)) : cleanLine(option.label)}`;
    return [truncate(label, at.inner), ...(option.description ? wrap(paint.muted(cleanLine(option.description)), at.inner - (asked.multiSelect ? 6 : 4)).slice(0, 2).map((line) => `${asked.multiSelect ? "      " : "    "}${line}`) : [])];
  });
  return { head: [
    `${paint.yellow("●")} ${paint.muted(truncate([`${cleanLine(options.who)} asks`, options.title ? `in ${cleanLine(options.title)}` : "", options.count > 1 ? `${options.index + 1} of ${options.count}` : ""].filter(Boolean).join(" · "), at.inner - 2))}`,
    ...wrap(paint.bold(cleanLine(asked.question)), at.inner),
  ], rows: answers.flat(), here: answers.slice(0, options.at).flat().length };
}

/** As many of a list's rows as fit, with the one at `here` among them, and a word where some are left out. */
export function part(rows: readonly string[], here: number, room: number, paint: Paint): { rows: string[]; from: number } {
  if (rows.length <= room) return { rows: [...rows], from: 0 };
  const most = Math.max(1, room);
  const from = Math.max(0, Math.min(rows.length - most, here - Math.floor(most / 2)));
  const shown = rows.slice(from, from + most);
  if (most >= 4) {
    if (from) shown[0] = `  ${paint.muted(`↑ ${from + 1} more`)}`;
    if (from + most < rows.length) shown[most - 1] = `  ${paint.muted(`↓ ${rows.length - from - most + 1} more`)}`;
  }
  return { rows: shown, from };
}

/** Text to read, and the places in it worth jumping to. */
export interface Reading { lines: readonly string[]; stops?: ReadonlyArray<{ at: number; name: string }> }

/** A diff as whole lines, with the new file's numbers. Long lines wrap: this is where a change is read. */
export function diffText(files: readonly DiffFile[], columns: number, paint: Paint): Reading {
  const lines: string[] = [];
  const stops: Array<{ at: number; name: string }> = [];
  const heading = (file: DiffFile, strong: boolean) => {
    const note = file.status === "added" ? " new" : file.status === "deleted" ? " deleted" : file.oldPath && file.oldPath !== file.path ? ` from ${cleanLine(file.oldPath)}` : "";
    const name = shortPath(file.path, columns - 24);
    return `${strong ? paint.bold(name) : name}${paint.muted(truncate(note, 40))}  ${lineCount(file.additions, file.deletions, paint)}`;
  };
  // What changed at a glance, before any of it is read.
  if (files.length > 1) lines.push(...files.map((file) => `${paint.line("±")} ${heading(file, false)}`));
  for (const file of files) {
    if (lines.length) lines.push("", "");
    stops.push({ at: lines.length, name: cleanLine(file.path) });
    lines.push(heading(file, true));
    if (file.modeChange) lines.push(paint.muted(modeChangeText(file.modeChange)));
    if (file.binary) { lines.push(paint.muted("A binary file")); continue; }
    const size = String(Math.max(1, ...file.hunks.map((hunk) => hunk.lines.reduce((most, line) => Math.max(most, line.newLine ?? line.oldLine ?? 0), 0)))).length;
    for (const [at, hunk] of file.hunks.entries()) {
      lines.push(at ? paint.line("┈".repeat(Math.min(columns, size + 12))) : "");
      for (const line of hunk.lines) {
        const tone = line.kind === "add" ? paint.green : line.kind === "del" ? paint.red : (text: string) => text;
        const sign = line.kind === "add" ? "+" : line.kind === "del" ? "−" : " ";
        const number = String(line.newLine ?? line.oldLine ?? "").padStart(size);
        for (const [part, text] of wrap(clean(line.text), columns - size - 4).entries()) lines.push(`${paint.muted(part ? " ".repeat(size) : number)} ${tone(`${part ? " " : sign} ${text}`)}`);
        if (line.noNewline) lines.push(`${" ".repeat(size)}   ${paint.muted("No newline at end of file")}`);
      }
    }
  }
  return { lines, stops };
}
