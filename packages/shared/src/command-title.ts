import { unwrapShell } from "./permission-rules.js";

const WRAPPER = /^(?:\/[\w./-]+\/)?(?:ba|z)?sh\s+-l?c\s+(["'])/u;

/*
 * One character or quoted run of a shell word. A command substitution is not
 * one: it runs something, so a line that starts with it is never skipped.
 */
const WORD = "(?:\"(?:\\\\[\\s\\S]|[^\"\\\\$`]|\\$(?!\\())*\"|'[^']*'|\\\\[\\s\\S]|\\$(?!\\()|[^\\s;&|<>()\"'\\\\$`])";
const ASSIGNMENT = `[A-Za-z_]\\w*=${WORD}*`;
const SETUP = new RegExp(`^(?:cd\\s+${WORD}+|(?:export\\s+)?${ASSIGNMENT}(?:\\s+${ASSIGNMENT})*|set\\s+[-+]\\w+(?:\\s+\\w+)?)\\s*(?:&&|;|\\n)\\s*(?=\\S)`, "u");

/** The script a shell was given. Unlike `unwrapShell` this is only ever read, so it also opens a wrapper whose end was cut off. */
export function insideShell(command: string): string {
  const exact = unwrapShell(command);
  if (exact !== command) return exact;
  const wrapper = WRAPPER.exec(command);
  if (!wrapper) return command;
  const quote = wrapper[1]!;
  const rest = command.slice(wrapper[0].length);
  let script = "";
  for (let index = 0; index < rest.length; index += 1) {
    const at = rest[index]!;
    if (at === "\\" && quote === '"' && /[$`"\\]/u.test(rest[index + 1] ?? "")) script += rest[++index]!;
    else if (at !== quote) script += at;
    // 'it'\''s' and 'it'"'"'s' both hold one quote.
    else if (quote === "'" && (rest.startsWith("'\\''", index) || rest.startsWith("'\"'\"'", index))) {
      script += "'";
      index += rest[index + 1] === "\\" ? 3 : 4;
    // Anything after the script is more than a wrapper, so it stays as it was written.
    } else return index === rest.length - 1 ? script : command;
  }
  return script;
}

/**
 * What a command's row says. Agents run every command through a shell and
 * often start each one with the same folder and variables, so a list of them
 * read as one line repeated. The row starts at what the command does; opening
 * it shows the whole of it. For reading only, never for a permission.
 */
export function commandTitle(command: string): string {
  let script = insideShell(command.trim()).trim();
  for (let next = script.replace(SETUP, ""); next !== script; next = script.replace(SETUP, "")) script = next;
  return script.split("\n").find((line) => line.trim())?.trim() ?? command.trim();
}

/** Whether a command does nothing but search, which ends with 1 when it finds nothing. */
export function isSearch(command: string): boolean {
  const title = commandTitle(command);
  // What is quoted is what it searches for, and can hold any sign.
  return /^(?:rg|[ef]?grep|git grep)\s/u.test(title) && insideShell(command.trim()).trim().endsWith(title) && !/[;&|]/u.test(title.replace(/"[^"]*"|'[^']*'/gu, ""));
}
