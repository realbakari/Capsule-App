import { isInsideFolder } from "./paths.js";
import { splitCommand } from "./permission-rules.js";

/*
 * Whether a command is everyday work: looking around, tests, builds and local
 * Git, all inside the workspace. Auto runs those and asks about the rest.
 *
 * This is a list of what is known, never of what is dangerous. A list of
 * dangerous commands is wrong whenever it misses one; this one, when it misses
 * something, only asks a question it could have spared. So anything that is
 * not recognised, or cannot be read with certainty, is not everyday work:
 * substitutions, redirects to files, inline scripts, unknown variables,
 * comments (an apostrophe in one can hide the next line) and grouping.
 */

/** A word of a command: its text without quotes, and whether a variable in it could change it. */
interface Word { text: string; variables: string[]; quoted: boolean }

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

/** A long option may be shortened to any start of its name, so `--outp=x` is `--output=x`. */
const has = (args: readonly string[], ...flags: string[]) => args.some((arg) => {
  const name = arg.split("=")[0]!;
  return flags.some((flag) => name === flag || (name.startsWith("--") && name.length > 2 && flag.startsWith(name)));
});
/** A single-dash cluster such as `-rni` that contains one of these letters. */
const letters = (args: readonly string[], set: string) => args.some((arg) => /^-[A-Za-z]/u.test(arg) && [...set].some((letter) => arg.slice(1).includes(letter)));

/** Programs that only look, whatever they are given. */
const LOOK = new Set(["ls", "cat", "head", "tail", "wc", "stat", "du", "df", "pwd", "echo", "printf", "which", "whoami", "uname", "basename", "dirname", "realpath", "readlink",
  "cut", "tr", "nl", "diff", "cmp", "comm", "jq", "true", "false", "test", "[", "sleep", "grep", "egrep", "fgrep", "shasum", "sha256sum", "md5"]);
/** Tools that check, build or format a project. They run its own code, as its tests do. */
const PACKAGE_TOOLS = new Set(["tsc", "eslint", "prettier", "vitest", "jest", "biome", "oxlint", "stylelint", "mocha"]);
const TOOLS = new Set(["pytest", "mypy", "ruff", "black", "swiftlint", "swiftformat"]);
const SCRIPT = /^(?:tests?|lint|typecheck|types|check|build|format|fmt|compile|verify|coverage)(?:[:.-][\w:.-]+)?$/u;
const RISKY_SCRIPT = /deploy|publish|release|push|clean|reset|delete|remove|prod|upload/iu;
const isScript = (name: string | undefined) => name !== undefined && SCRIPT.test(name) && !RISKY_SCRIPT.test(name);

/** The arguments after a program's leading options, or nothing when an option is not a known one. */
function afterOptions(args: readonly string[], alone: readonly string[], withValue: readonly string[]): string[] | undefined {
  let index = 0;
  while (index < args.length && args[index]!.startsWith("-")) {
    const arg = args[index]!;
    if (alone.includes(arg) || withValue.some((flag) => flag.startsWith("--") && arg.startsWith(`${flag}=`))) index += 1;
    else if (withValue.includes(arg)) index += 2;
    else return undefined;
  }
  return args.slice(index);
}

function git(args: readonly string[]): boolean {
  const rest = afterOptions(args, ["--no-pager", "-P"], ["-C"]);
  if (!rest?.length) return false;
  const [name, ...more] = rest as [string, ...string[]];
  // Each of these writes a file or runs another program.
  if (has(more, "--output", "--ext-diff", "--textconv", "--open-files-in-pager", "--exec", "--upload-pack") || more.some((arg) => arg.startsWith("-O"))) return false;
  switch (name) {
    case "status": case "log": case "diff": case "show": case "blame": case "rev-parse": case "ls-files": case "ls-tree": case "describe": case "shortlog": case "grep":
    case "cat-file": case "merge-base": case "name-rev": case "rev-list": case "add": return true;
    case "commit": return !has(more, "--amend", "--fixup", "--squash", "--no-verify") && !letters(more, "n");
    case "branch": return !has(more, "--delete", "--force", "--move", "--copy", "--edit-description") && !letters(more, "dDfmMcC");
    case "switch": return !has(more, "--force", "--discard-changes", "--force-create", "--merge", "--orphan") && !letters(more, "fCm");
    case "checkout": return more.length === 2 && more[0] === "-b";
    case "fetch": return more.every((arg) => ["--all", "--prune", "-p", "--tags", "--quiet", "-q"].includes(arg) || /^[\w./-]+$/u.test(arg) && !arg.startsWith("-"));
    case "stash": case "worktree": return more[0] === "list" || (name === "stash" && more[0] === "show");
    // `-v` can stand before a subcommand that changes where a push goes.
    case "remote": return !more.length || (more[0] === "-v" ? more.length === 1 : ["show", "get-url"].includes(more[0]!));
    case "tag": return !more.length || ["-l", "--list"].includes(more[0]!);
    case "config": return ["--get", "--list", "-l"].includes(more[0] ?? "");
    default: return false;
  }
}

function packages(args: readonly string[]): boolean {
  const rest = afterOptions(args, ["-r", "--recursive", "-w", "--silent", "-s"], ["--filter", "-F", "-C", "--dir", "--prefix"]);
  const [name, ...more] = rest ?? [];
  if (name === "run") return isScript(more.find((arg) => !["--silent", "-s"].includes(arg)));
  if (name === "exec") return tool(more);
  return name === "t" || isScript(name);
}

function tool(args: readonly string[]): boolean {
  const name = args[0]?.replace(/^(?:\.\/)?node_modules\/\.bin\//u, "");
  return name !== undefined && PACKAGE_TOOLS.has(name);
}

/** `1,20p`, `/start/,/end/p` and plain replacements. Other scripts can write files or run commands. */
const SED = /^\s*(?:(?:\d+|\$|\/[^/]*\/)(?:,(?:\d+|\$|\/[^/]*\/))?\s*[pd]|s(\W)(?:(?!\1).)*\1(?:(?!\1).)*\1[gpI\d]*)\s*$/u;

/**
 * Whether a command prints only names of files it found. `xargs` reads what
 * arrives on the pipe as paths, and text out of a file or from `printf` can name
 * one anywhere. An option that asks for names comes first, so it cannot be another's value.
 */
function listsFiles(segment: string): boolean {
  const read = words(segment.replace(/(?<=\s)2>\s*\/dev\/null(?=\s|$)/gu, " "));
  if (!read?.length || read.some((word) => word.variables.length)) return false;
  const [program, first = "", ...rest] = read.map((word) => word.text);
  const only = (args: readonly string[], known: RegExp) => args.every((arg) => !arg.startsWith("-") || known.test(arg));
  switch (program) {
    case "rg": return /^(?:-[iwFS]*l[iwFS]*|--files)$/u.test(first) && only(rest, /^-(?:[iwFSlgt0]|-)$/u);
    case "grep": return /^-[rRiwEFn]*l[rRiwEFn]*$/u.test(first) && only(rest, /^-(?:[rRiwEFnl]+|-include=.*)$/u);
    case "find": return only([first, ...rest], /^-(?:i?name|i?path|type|not|and|or|a|o|maxdepth|mindepth|newer|size|mtime|prune|print0?|\d+)$/u);
    case "fd": return only([first, ...rest], /^-(?:[HIet0]|-type|-extension)$/u);
    // Not `-a`, which also prints the folder above.
    case "ls": return only([first, ...rest], /^-[1Atr]+$/u);
    case "git": return (first === "ls-files" && only(rest, /^-(?:[moz]|-modified|-others|-cached|-exclude-standard|-)$/u))
      || (first === "diff" && rest[0] === "--name-only" && only(rest, /^-(?:z|-name-only|-cached|-staged|-)$/u));
    default: return false;
  }
}

/** `source` is the command whose output this one reads through a pipe. */
function everyday(program: string, args: readonly string[], named: boolean, source: string | undefined): boolean {
  if (LOOK.has(program)) return true;
  // On its own it goes home, and `-` goes back to wherever it was.
  if (program === "cd") return args.length === 1 && !args[0]!.startsWith("-");
  // Past here an argument can change what a program does, so every one has to be known.
  if (!named) return false;
  switch (program) {
    case "rg": return !has(args, "--pre", "--hostname-bin");
    case "find": return !args.some((arg) => /^-(?:delete|exec|execdir|ok|okdir|fprint.*|fls)$/u.test(arg));
    case "fd": return !has(args, "--exec", "--exec-batch") && !letters(args, "xX");
    case "sort": return !has(args, "--output", "--compress-program") && !letters(args, "oT");
    case "uniq": return args.filter((arg) => !arg.startsWith("-")).length < 2;
    case "date": return args.every((arg) => arg.startsWith("+") || arg === "-u");
    case "tree": return !letters(args, "oR");
    case "file": return !letters(args, "C");
    case "sed": {
      const rest = afterOptions(args, ["-n", "-E", "-r"], []);
      return rest?.[0] !== undefined && rest[0].split(";").every((part) => SED.test(part)) && !rest.slice(1).some((arg) => arg.startsWith("-"));
    }
    case "xargs": {
      const rest = afterOptions(args, ["-0", "-r"], ["-n", "-I", "-P"]);
      return ["cat", "grep", "wc", "ls", "head", "tail", "stat"].includes(rest?.[0] ?? "") && source !== undefined && listsFiles(source);
    }
    case "mkdir": case "touch": case "cp": case "mv": return args.every((arg) => !arg.startsWith("-") || /^-[pvnRr]+$/u.test(arg));
    case "git": return git(args);
    case "npm": case "pnpm": case "yarn": case "bun": return packages(args);
    case "npx": case "bunx": return tool(args[0] === "--no-install" ? args.slice(1) : args);
    case "cargo": return ["test", "build", "check", "clippy", "fmt", "tree", "metadata"].includes(args[0] ?? "");
    case "go": return ["test", "build", "vet", "fmt", "list", "version"].includes(args[0] ?? "") && !has(args, "-exec", "-toolexec", "--exec", "--toolexec", "-vettool", "--vettool");
    case "swift": return ["build", "test"].includes(args[0] ?? "");
    case "make": return args.length > 0 && args.every(isScript);
    case "node": return args[0] === "--test";
    case "python": case "python3": return args[0] === "-m" && TOOLS.has(args[1] ?? "");
    default: return TOOLS.has(program) || tool([program]);
  }
}

/** Settings of these names change how output looks, not what runs. */
const HARMLESS_SETTING = /^(?:CI|NODE_ENV|FORCE_COLOR|NO_COLOR|TZ|LANG|LC_ALL)=/u;
const WRITES = new Set(["mkdir", "touch", "cp", "mv"]);

/** Every part of an argument that could be a path, such as the value of `--config=/etc/x`. */
function staysInside(text: string, root: string): boolean {
  const value = text.startsWith("-") ? (/=(.*)$/su.exec(text)?.[1] ?? /^-[A-Za-z]+([/~.].*)$/su.exec(text)?.[1] ?? "") : text;
  if (!value || value === "/dev/null") return true;
  if (value.startsWith("~")) return false;
  return isInsideFolder(value, root);
}

/**
 * Files that decide what runs later, or what an agent may do. Read from the
 * workspace down, because the workspace itself can live in such a folder.
 */
export function isProtectedPath(path: string, root: string): boolean {
  const inner = path.startsWith(`${root}/`) ? path.slice(root.length) : path;
  return /(?:^|\/)\.(?:(?:git|claude|codex|capsule|husky|vscode|idea)(?:\/|$)|mcp\.json$)/iu.test(inner);
}

/** A shell's own reading of a word can leave the folder where its text does not. */
function slippery(word: Word): boolean {
  return /(?:^|\/)\.+[*?[]/u.test(word.text) || word.variables.length > 1 || (word.variables.length === 1 && /\.\$|\$(?:\w+|\{\w+\})\.{1,2}(?:\/|$)/u.test(word.text));
}

export function isEverydayCommand(command: string, root: string): boolean {
  // eslint-disable-next-line no-control-regex -- Refuse text that does not read the way it runs.
  if (!root.startsWith("/") || /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/u.test(command)) return false;
  // A line carried on by a backslash is one line, unless the backslash is itself escaped.
  if (/\\\\\n/u.test(command)) return false;
  const { segments, piped, opaque } = splitCommand(command.replace(/\\\n/gu, ""));
  if (opaque || !segments.length) return false;
  const known = new Set<string>();
  return segments.every((segment, index) => {
    const read = words(segment.replace(/(?<=\s|^)(?:\d*>&\d+|\d*>\s*\/dev\/null|<\s*\/dev\/null)(?=\s|$)/gu, " "));
    if (!read) return false;
    let list = read;
    while (list[0] && !list[0].quoted && ["if", "then", "elif", "else", "while", "do", "!", "time"].includes(list[0].text)) list = list.slice(1);
    if (!list.length || (list.length === 1 && ["done", "fi"].includes(list[0]!.text))) return true;
    if (list[0]!.text === "for") {
      const [, name, word, ...values] = list;
      if (!name || !/^[A-Za-z_]\w*$/u.test(name.text) || word?.text !== "in" || values.some((value) => value.variables.length || slippery(value) || /\s/u.test(value.text) || !staysInside(value.text, root))) return false;
      known.add(name.text);
      return true;
    }
    while (list[0] && HARMLESS_SETTING.test(list[0].text) && !list[0].variables.length) list = list.slice(1);
    const [program, ...rest] = list;
    if (!program || program.variables.length || rest.some((word) => word.variables.some((name) => !known.has(name)))) return false;
    if (rest.some(slippery)) return false;
    const args = rest.map((word) => word.text);
    // A search pattern or a sed script can start with a slash and is not a path.
    const script = ["grep", "egrep", "fgrep", "rg", "sed"].includes(program.text) && !letters(args, "ef") && !has(args, "--regexp", "--file", "--files", "--expression", "--type-list")
      ? rest.findIndex((word) => !word.text.startsWith("-")) : -1;
    if (args.some((arg, index) => !(index === script && rest[index]!.quoted) && !staysInside(arg, root))) return false;
    if (WRITES.has(program.text) && args.some((arg) => isProtectedPath(arg, root) || arg === "/dev/null")) return false;
    return everyday(program.text, args, rest.every((word) => !word.variables.length), piped.has(index) ? segments[index - 1] : undefined);
  });
}

/**
 * A public page named by a plain address. A query can carry what the agent has
 * read out of the workspace, and a private host is not a page to browse.
 */
export function isPlainPage(address: string): boolean {
  try {
    const url = new URL(address);
    return url.protocol === "https:" && !url.username && !url.password && !url.port && !url.search && address.length <= 300
      && /^(?:[a-z0-9-]+\.)+[a-z]{2,}$/u.test(url.hostname) && !/\.(?:local|localhost|internal|lan|home|test|corp|arpa)$/u.test(url.hostname);
  } catch { return false; }
}
