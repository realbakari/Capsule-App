/*
 * Reads shell text without running it: the simple commands in a line, the words
 * of one, and the command that a wrapper such as `env` or `timeout` runs.
 */

export function collapseSpaces(text: string): string {
  return text.trim().replace(/\s+/g, " ");
}

export interface SplitCommand {
  /** Simple commands, split at unquoted `;`, `&`, `|`, `&&`, `||` and newlines, with `$(…)` and backtick bodies added. */
  segments: string[];
  /** The commands inside those segments, without the brackets or shell keywords around them, for deny and ask rules. */
  grouped: string[];
  /** Which segments read what the segment before them prints, through a plain `|`. */
  piped: Set<number>;
  /** True when a segment substitutes a command or redirects to a file, which an allow rule's `*` must never cover. */
  opaque: boolean;
}

const HARMLESS_REDIRECT = /(?:\d*>&\d+|\d*>\s*\/dev\/null|<\s*\/dev\/null)(?=[\s)]|$)/g;
const SHELL_KEYWORD = /^(?:(?:if|then|elif|else|while|until|do|time|!)\s+)+/u;

export function splitCommand(command: string): SplitCommand {
  const segments: string[] = [];
  const grouped: string[] = [];
  const piped = new Set<number>();
  let opaque = false;
  let current = "";
  /** `current` with every quoted or escaped character replaced by `_`, so what is left is what the shell acts on. */
  let bare = "";
  let quote: "'" | '"' | "$'" | undefined;
  let comment = false;
  let joined = "";
  const add = (text: string, plain = "_".repeat(text.length)) => { current += text; bare += plain; };
  const flush = () => {
    const segment = collapseSpaces(current);
    if (segment) {
      if (/[<>]/.test(bare.replace(HARMLESS_REDIRECT, ""))) opaque = true;
      if (joined === "|") piped.add(segments.length);
      joined = "";
      segments.push(segment);
      let from = 0;
      for (const cut of [...bare.matchAll(/[()}]|(?<!\$)\{/g), { index: bare.length }]) {
        const inner = collapseSpaces(current.slice(from, cut.index)).replace(SHELL_KEYWORD, "");
        if (inner && inner !== segment) grouped.push(inner);
        from = cut.index + 1;
      }
    }
    current = "";
    bare = "";
  };
  for (let i = 0; i < command.length; i++) {
    const ch = command[i]!;
    if (quote === "'") {
      add(ch);
      if (ch === "'") quote = undefined;
      continue;
    }
    // In a comment a quote or a backslash is only text, so neither can hide the next line.
    if (ch === "\\" && i + 1 < command.length && !comment) {
      const next = command[++i]!;
      add(ch + next, !quote && "<>".includes(next) ? `_${next}` : "__");
      continue;
    }
    if (quote === "$'") {
      add(ch);
      if (ch === "'") quote = undefined;
      continue;
    }
    if (ch === "`" || (ch === "$" && command[i + 1] === "(") || ((ch === "<" || ch === ">") && command[i + 1] === "(")) {
      const start = ch === "`" ? i + 1 : i + 2;
      const end = ch === "`" ? command.indexOf("`", start) : matchingParen(command, start);
      const inner = command.slice(start, end === -1 ? command.length : end);
      const nested = splitCommand(inner);
      segments.push(...nested.segments);
      grouped.push(...nested.grouped);
      opaque = true;
      add(command.slice(i, end === -1 ? command.length : end + 1));
      i = end === -1 ? command.length : end;
      continue;
    }
    if (quote === '"') {
      add(ch);
      if (ch === '"') quote = undefined;
      continue;
    }
    if (ch === "$" && command[i + 1] === "'" && !comment) {
      // Not every shell lets a backslash escape the closing quote here, so where it ends is a guess.
      quote = "$'";
      opaque = true;
      add("$'");
      i++;
      continue;
    }
    if ((ch === "'" || ch === '"') && !comment) {
      quote = ch;
      add(ch);
      continue;
    }
    if (ch === ";" || ch === "\n" || ch === "|" || (ch === "&" && command[i - 1] !== ">" && command[i + 1] !== ">")) {
      flush();
      joined += ch;
      if (ch === "\n") comment = false;
      continue;
    }
    if (ch === "#" && /(?:^|[\s()<>])$/u.test(bare)) comment = true;
    add(ch, ch);
  }
  flush();
  // A quote that never closes was not read the way a shell would.
  if (quote) opaque = true;
  return { segments, grouped, piped, opaque };
}

function matchingParen(text: string, start: number): number {
  let depth = 1;
  for (let i = start; i < text.length; i++) {
    if (text[i] === "(") depth++;
    else if (text[i] === ")" && --depth === 0) return i;
  }
  return -1;
}

/** A word of a command: its text without quotes, and whether a variable in it could change it. */
export interface Word { text: string; variables: string[]; quoted: boolean }

/** The words of one simple command, or nothing when they cannot be read with certainty. */
export function words(segment: string): Word[] | undefined {
  const found: Word[] = [];
  let word: Word | undefined;
  let quote: "'" | '"' | undefined;
  for (let index = 0; index < segment.length; index++) {
    const ch = segment[index]!;
    if (quote === "'") { if (ch === "'") quote = undefined; else word!.text += ch; continue; }
    if (ch === "$") {
      const name = /^\$(?:([A-Za-z_]\w*)|\{([A-Za-z_]\w*)\})/u.exec(segment.slice(index));
      if (!name) return undefined;
      word ??= { text: "", variables: [], quoted: false };
      word.variables.push(name[1] ?? name[2]!);
      word.text += name[0];
      index += name[0].length - 1;
      continue;
    }
    if (ch === "`") return undefined;
    if (ch === "\\") {
      const next = segment[++index];
      if (next === undefined) return undefined;
      word ??= { text: "", variables: [], quoted: false };
      word.text += quote && !'"\\$`'.includes(next) ? `\\${next}` : next;
      word.quoted = true;
      continue;
    }
    if (quote) { if (ch === '"') quote = undefined; else word!.text += ch; continue; }
    if (ch === "'" || ch === '"') { quote = ch; word ??= { text: "", variables: [], quoted: false }; word.quoted = true; continue; }
    if (/\s/u.test(ch)) { if (word) found.push(word); word = undefined; continue; }
    if (ch === "#" && !word) return undefined;
    if ("(){}<>".includes(ch)) return undefined;
    word ??= { text: "", variables: [], quoted: false };
    word.text += ch;
  }
  if (quote) return undefined;
  if (word) found.push(word);
  return found;
}

/** Programs that run the command after them, with their options that take a value of their own. */
const RUNS_ANOTHER: Readonly<Record<string, readonly string[]>> = {
  env: ["-u", "--unset", "-C", "--chdir"], command: [], builtin: [], exec: ["-a"], nohup: [], time: [], setsid: [], caffeinate: ["-t", "-w"],
  nice: ["-n", "--adjustment"], ionice: ["-c", "-n"], stdbuf: ["-i", "-o", "-e"],
  timeout: ["-s", "--signal", "-k", "--kill-after"], gtimeout: ["-s", "--signal", "-k", "--kill-after"],
  xargs: ["-a", "-d", "-E", "-I", "-J", "-L", "-n", "-P", "-R", "-S", "-s", "--max-args", "--max-procs", "--delimiter", "--replace"],
};
const ADMIN_OPTIONS = ["-u", "--user", "-g", "--group", "-h", "--host", "-p", "--prompt", "-C", "-D", "--chdir", "-R", "-T", "-U", "-r", "-t"];
/** Programs that run the command after them as administrator. */
export const ADMIN = new Set(["sudo", "doas"]);
export const SHELLS = new Set(["bash", "sh", "zsh", "dash", "fish", "ksh"]);

/** A program's own name, without the folder it is in. */
export const programName = (word: string | undefined) => word?.split("/").at(-1) ?? "";

/** The words after any `NAME=value` in front of them. */
function skipSettings(args: readonly string[]): string[] {
  const from = args.findIndex((arg) => !/^[A-Za-z_]\w*=/u.test(arg));
  return from < 0 ? [] : args.slice(from);
}

/** The command inside one wrapper, or nothing when the first word is the program that acts. */
export function unwrapOnce(list: readonly string[], options: { admin?: boolean } = {}): string[] | undefined {
  const args = skipSettings(list);
  const name = programName(args[0]);
  const valued = Object.hasOwn(RUNS_ANOTHER, name) ? RUNS_ANOTHER[name] : options.admin && ADMIN.has(name) ? ADMIN_OPTIONS : undefined;
  if (!valued) return args.length < list.length ? args : undefined;
  let rest = args.slice(1);
  while (rest[0]?.startsWith("-")) rest = rest.slice(valued.includes(rest[0]) ? 2 : 1);
  // How long it may run comes before what it runs.
  return skipSettings(name.endsWith("timeout") ? rest.slice(1) : rest);
}

/** What `sh -c` and `eval` are given to run. */
export function innerScript(args: readonly string[]): string | undefined {
  const name = programName(args[0]);
  if (name === "eval") return args.slice(1).join(" ");
  if (!SHELLS.has(name)) return undefined;
  const at = args.findIndex((arg, index) => index > 0 && /^-[a-z]*c$/u.test(arg));
  return at > 0 ? args[at + 1] : undefined;
}

/** Git's subcommand and what follows it, without the options in front that say where to work. */
export function gitArguments(args: readonly string[]): string[] {
  let rest = args.slice(1);
  while (rest[0]?.startsWith("-")) rest = rest.slice(["-C", "-c", "--git-dir", "--work-tree", "--namespace"].includes(rest[0]) ? 2 : 1);
  return rest;
}

/**
 * Every way to read what a command runs, for rules that forbid: with its quotes
 * off, inside each wrapper, inside `sh -c`, and without Git's leading options.
 * `sudo git -C . push` also reads as `git -C . push` and `git push`.
 */
export function commandReadings(segment: string, depth = 0): string[] {
  const exact = words(segment);
  // One that cannot be read exactly is still split, so a wrapper in front of it hides nothing.
  let args = exact?.map((word) => word.text) ?? segment.replace(/["'\\]/gu, "").split(/\s+/u).filter(Boolean);
  const found: string[] = [];
  for (let next: string[] | undefined = args; next?.length; next = unwrapOnce(next, { admin: true })) {
    args = next;
    found.push([programName(args[0]), ...args.slice(1)].join(" "));
  }
  if (programName(args[0]) === "git") found.push(["git", ...gitArguments(args)].join(" "));
  const script = depth < 4 ? innerScript(args) : undefined;
  if (script) {
    const { segments, grouped } = splitCommand(script);
    found.push(...[...segments, ...grouped].flatMap((inner) => [inner, ...commandReadings(inner, depth + 1)]));
  }
  return found;
}
