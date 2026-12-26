import type { GitChange, RunTask } from "@capsule/shared";
import { lineCount, shortPath } from "./conversation.js";
import type { Paint } from "./palette.js";
import { cleanLine, pad, truncate, width, wrap } from "./text.js";

/** Below this the conversation needs the whole width. */
const FROM = 132;
const COLUMNS = 40;
export const sideColumns = (columns: number): number => columns < FROM ? 0 : Math.min(52, Math.max(COLUMNS, Math.floor(columns * 0.24)));

export interface About { project: string; folder: string; branch?: string; tasks: readonly RunTask[]; changes: readonly GitChange[] }

/** What the work is up to, beside the conversation: where it is, the agent's tasks, and what has changed on disk. */
export function side(about: About, columns: number, rows: number, paint: Paint): string[] {
  const inner = columns - 4;
  const lines = [paint.bold(truncate(cleanLine(about.project), inner)), paint.muted(shortPath(about.folder, inner)), ...(about.branch ? [paint.muted(truncate(about.branch, inner))] : [])];
  const heading = (name: string, note: string) => ["", `${paint.bold(name)}${" ".repeat(Math.max(2, inner - width(name) - width(note)))}${note}`];
  const { tasks, changes } = about;
  if (tasks.length) {
    lines.push(...heading("Tasks", paint.muted(`${tasks.filter((task) => task.status === "completed").length} of ${tasks.length}`)));
    for (const task of tasks) {
      const sign = task.status === "completed" ? paint.green("⠿") : task.status === "inProgress" ? paint.bold("⠶") : paint.line("⠒");
      const tone = task.status === "completed" ? paint.muted : task.status === "inProgress" ? paint.bold : (text: string) => text;
      lines.push(...wrap(cleanLine(task.content), inner - 2).slice(0, 2).map((line, index) => `${index ? " " : sign} ${tone(line)}`));
    }
  }
  if (changes.length) {
    const sum = (of: "added" | "removed") => changes.reduce((total, change) => total + (change[of] ?? 0), 0);
    lines.push(...heading("Changes", lineCount(sum("added"), sum("removed"), paint)));
    // The last row says how many are left out, so one more is never cut without a word.
    const room = Math.max(1, rows - lines.length - 1);
    for (const change of changes.length > room ? changes.slice(0, room - 1) : changes) {
      const count = lineCount(change.added ?? 0, change.removed ?? 0, paint) || paint.muted(change.code.includes("?") || change.code.includes("A") ? "new" : change.code.includes("D") ? "deleted" : "");
      const name = shortPath(change.path, inner - width(count) - 2);
      lines.push(`${name}${" ".repeat(Math.max(2, inner - width(name) - width(count)))}${count}`);
    }
    if (changes.length > room) lines.push(paint.muted(`${changes.length - room + 1} more  /diff`));
  }
  return Array.from({ length: rows }, (_value, index) => `${paint.line("│")} ${pad(truncate(lines[index] ?? "", inner), inner)}`);
}
