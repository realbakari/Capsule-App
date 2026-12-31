import { isInsideFolder } from "./paths.js";
import { gitArguments, innerScript, programName, splitCommand, unwrapOnce, words } from "./shell-words.js";

/*
 * Commands a person is asked about even where an agent judges its own actions,
 * because no checkpoint brings back what they do: deleting outside the folder,
 * discarding uncommitted work, sending work out, and acting as administrator.
 *
 * This is a floor under the agent's review and never the only check, so unlike
 * `isEverydayCommand` it can name what is dangerous. One it misses is still
 * judged by the agent. One it cannot read is put to the person.
 */

const ADMIN = new Set(["sudo", "doas", "su"]);
const DISK = new Set(["dd", "diskutil", "fdisk", "parted", "shutdown", "reboot", "halt"]);
const DELETE = new Set(["rm", "rmdir", "unlink", "shred", "srm", "trash"]);
const PUBLISHERS = new Set(["npm", "pnpm", "yarn", "bun", "cargo", "gem", "twine", "poetry", "uv", "pod", "docker", "podman"]);

/** Where everyone keeps scratch files. A Mac gives each person a folder of their own, and `$TMPDIR` is its other name. */
const SCRATCH = /^(?:\/private)?(?:\/tmp|\/var\/folders\/[^/]+\/[^/]+\/T)(?=\/)/u;

/** What a command needs to know as it is read: where relative paths start, when that is known, and which variables name a scratch folder. */
export interface Reading { folder?: string; scratch: ReadonlySet<string>; depth: number }

export function deletesOutside(target: string, { folder, scratch }: Reading): boolean {
  const variable = /^\$(?:(\w+)|\{(\w+)\})(?:\/[^$`]*)?$/u.exec(target);
  if (variable && scratch.has(variable[1] ?? variable[2]!) && !target.includes("..")) return false;
  if (!folder) return true;
  if (/[$`~]/u.test(target) || (/[*?[]/u.test(target) && target.includes(".."))) return true;
  const root = SCRATCH.exec(target)?.[0];
  if (root && isInsideFolder(target, root) && !isInsideFolder(root, target)) return false;
  const path = target.replace(/\/\*?$/u, "") || "/";
  // The folder itself, or its Git history, takes everything with it.
  return !isInsideFolder(path, folder) || isInsideFolder(folder, path.startsWith("/") ? path : `${folder}/${path}`) || /(?:^|\/)\.git$/u.test(path);
}

function git(args: readonly string[]): string | undefined {
  const [verb, ...options] = gitArguments(args);
  const flag = (letter: string, name: string) => options.some((option) => option === name || new RegExp(`^-[A-Za-z]*${letter}`, "u").test(option));
  if (verb === "push" && !flag("n", "--dry-run")) return "It pushes commits to a remote.";
  if ((verb === "reset" && options.includes("--hard")) || (verb === "clean" && flag("f", "--force") && !flag("n", "--dry-run"))
    || (verb === "stash" && ["drop", "clear"].includes(options[0] ?? ""))
    // Naming files puts back their saved version. A branch alone keeps every change, or refuses.
    || (verb === "checkout" && (flag("f", "--force") || options.some((option, index) => option === "." || option.startsWith("./") || (option === "--" && index < options.length - 1))))
    || (verb === "restore" && (!flag("S", "--staged") || flag("W", "--worktree")))
    || (verb === "switch" && (flag("f", "--force") || options.includes("--discard-changes")))
    || (verb === "worktree" && options[0] === "remove" && flag("f", "--force"))) return "It discards work that was not committed.";
  return undefined;
}

export function drastic(list: readonly string[], reading: Reading): string | undefined {
  let args = list;
  let piped = false;
  for (let next: readonly string[] | undefined = list; next; next = unwrapOnce(next)) {
    args = next;
    if (programName(args[0]) === "xargs") piped = true;
  }
  const program = programName(args[0]);
  const rest = args.slice(1);
  if (ADMIN.has(program)) return "It runs as administrator.";
  if (DISK.has(program) || program.startsWith("mkfs")) return "It acts on a disk or the whole computer.";
  if (DELETE.has(program)) {
    const targets = rest.filter((arg, index) => !arg.startsWith("-") || rest.slice(0, index).includes("--"));
    return piped || !targets.length || targets.some((target) => deletesOutside(target, reading)) ? "It deletes something outside this folder." : undefined;
  }
  if (program === "find" && (rest.includes("-delete") || rest.some((arg) => DELETE.has(arg)))) {
    const from = rest.slice(0, rest.findIndex((arg) => arg.startsWith("-") || arg === "(" || arg === "!"));
    return !reading.folder || from.some((target) => target !== "." && target !== "./" && deletesOutside(target, reading)) ? "It deletes something outside this folder." : undefined;
  }
  if (program === "git") return git(args);
  if (PUBLISHERS.has(program) && rest.some((arg) => ["publish", "upload", "push"].includes(arg)) && !rest.includes("--dry-run")) return "It publishes something.";
  if (program === "gh" && ((rest[0] === "pr" && rest[1] === "merge") || (["repo", "release"].includes(rest[0] ?? "") && ["delete", "create", "archive"].includes(rest[1] ?? "")))) return "It changes something on GitHub that others see.";
  const script = innerScript(args);
  return script ? read(script, { ...reading, depth: reading.depth + 1 }) : undefined;
}

/** Text handed to a program that is not a shell is what it reads, not what runs. */
export const withoutDocuments = (command: string) => command.replace(/^(.*?)<<-?\s*(['"]?)(\w+)\2([^\n]*)\n[\s\S]*?\n\s*\3(?=\s|\)|$)/gmu,
  (whole, before: string, _quote, _name, after: string) => /\b(?:ba|z|da)?sh\b|\beval\b/u.test(before) ? whole : `${before} ${after}`);

function read(command: string, start: Reading, judge = drastic): string | undefined {
  if (start.depth > 3) return "Capsule could not read all of it.";
  let { folder } = start;
  const scratch = new Set([...start.scratch, ...[...command.matchAll(/(?:^|[\s;&|(])([A-Za-z_]\w*)="?\$\(mktemp\b/gu)].map((match) => match[1]!)]);
  const { segments } = splitCommand(withoutDocuments(command.replace(/\\\n/gu, "")));
  for (const segment of segments) {
    const exact = words(segment.replace(/^(?:(?:if|then|elif|else|while|until|do|time|!)\s+)+/u, "").replace(/(?<=\s|^)(?:\d*>&\d+|\d*>>?\s*\S+|<\s*\S+)(?=\s|$)/gu, " "));
    // What cannot be read exactly is cut at anything a shell acts on, so a command inside a substitution is still seen.
    const lists = exact ? [exact.map((word) => word.text)] : segment.split(/[$`(){}]+/u).map((part) => part.replace(/["']/gu, "").split(/\s+/u).filter(Boolean));
    for (const list of lists) {
      const why = judge(list, { folder: exact ? folder : undefined, scratch, depth: start.depth });
      if (why) return why;
    }
    if (exact && ["cd", "pushd"].includes(exact[0]?.text ?? "")) {
      const to = exact[1]?.text;
      // Unknown once the command has gone somewhere this cannot follow.
      folder = to && folder && !/[$~*?]|^-$/u.test(to) && isInsideFolder(to, folder) ? folder : undefined;
    }
  }
  return undefined;
}

/** A step of Git that can lose work here or on the remote: what `git` above names, a push that overwrites or removes, a branch deleted unmerged or moved. */
function gitLoss(args: readonly string[]): string | undefined {
  const [verb, ...options] = gitArguments(args);
  const lost = verb === "filter-branch"
    || (verb === "push" && options.some((option) => /^(?:--force|--delete$|--mirror$|--prune$|-[A-Za-z]*[fd]|[+:].)/u.test(option)))
    || (verb === "branch" && options.some((option) => /^-[A-Za-z]*[Df]/u.test(option) || option === "--force"))
    || (verb !== "push" && options.length > 0 && Boolean(git(args)));
  return lost ? "It can lose work in Git." : undefined;
}

/** What a command runs in the end, past its wrappers and inside `sh -c`. */
const inside = (judge: (args: readonly string[]) => string | undefined) => function look(list: readonly string[], reading: Reading): string | undefined {
  let args = list;
  for (let next: readonly string[] | undefined = list; next; next = unwrapOnce(next)) args = next;
  const script = innerScript(args);
  return script ? read(script, { ...reading, depth: reading.depth + 1 }, look) : judge(args);
};
const loses = (command: string, judge: (args: readonly string[]) => string | undefined) => Boolean(read(command, { scratch: new Set(), depth: 0 }, inside(judge)));

export const losesGitWork = (command: string): boolean => loses(command, (args) => programName(args[0]) === "git" ? gitLoss(args) : undefined);

/** Whether a command that starts like a harmless one loses work or runs another, so that a rule for the harmless one never answers for it. */
export const outgrowsRule = (command: string): boolean => loses(command, (args) => {
  const program = programName(args[0]);
  if (program === "find") return args.some((arg) => /^-(?:delete|exec|execdir|ok|okdir)$/u.test(arg)) ? "It changes what it finds." : undefined;
  return program === "git" ? gitLoss(args) : undefined;
});

/** Why a person has to answer for this command, or undefined when the agent's own review is enough. */
export function drasticCommand(command: string, root: string): string | undefined {
  return read(command, { folder: root, scratch: new Set(["TMPDIR"]), depth: 0 });
}

/** What a command would take away, for counting before it runs. Paths are absolute, or start at `folder`. */
export type CommandLoss =
  | { kind: "delete"; recursive: boolean; targets: Array<{ path: string; glob: boolean }> }
  /** `git clean`, as the same command that only lists. */
  | { kind: "clean"; folder: string; list: string[] }
  /** Changes put back to the saved version: what `git diff` is asked for. */
  | { kind: "discard"; folder: string; diff: string[] };

/** How much a command would take away, counted just before it is asked about. `over` means there are more files than were counted. */
export interface CommandReach { kind: "delete" | "discard"; files: number; bytes?: number; over?: true; uncommitted?: number }

/** Steps that leave the files as they are, so a count made now is still right after them. */
const LEAVES_FILES = new Set(["echo", "printf", "ls", "pwd", "true", "set", "exit"]);

function gitWouldLose(args: readonly string[], folder: string): CommandLoss | undefined {
  const [, verb, ...rest] = args;
  const discard = (...diff: string[]): CommandLoss => ({ kind: "discard", folder, diff });
  const split = rest.indexOf("--");
  const paths = split < 0 ? rest.filter((arg) => !arg.startsWith("-")) : rest.slice(split + 1);
  const options = (split < 0 ? rest : rest.slice(0, split)).filter((arg) => arg.startsWith("-") && arg !== "-q" && arg !== "--quiet");
  const only = (...known: string[]) => options.every((option) => known.includes(option));
  if (verb === "reset") return options.join() === "--hard" ? discard("HEAD") : undefined;
  if (verb === "switch" || (verb === "checkout" && options.length)) return options.length === 1 && only("-f", "--force", "--discard-changes") && split < 0 ? discard("HEAD") : undefined;
  if (verb === "checkout") {
    // Without `--`, a word can be a branch as well as a file.
    const from = split < 0 ? [] : rest.slice(0, split);
    if (!paths.length || from.some((arg) => arg !== "HEAD") || (split < 0 && !paths.every((path) => path === "." || path.startsWith("./")))) return undefined;
    return discard(...from, "--", ...paths);
  }
  if (verb === "restore" && paths.length && only("-W", "--worktree", "-S", "--staged", "-SW", "-WS")) {
    const staged = options.some((option) => option.includes("S") || option === "--staged");
    return staged && options.join() !== "-SW" && options.join() !== "-WS" && options.length < 2 ? undefined : discard(...(staged ? ["HEAD"] : []), "--", ...paths);
  }
  const letters = options.map((option) => option === "--force" ? "f" : /^-[fdxX]+$/u.test(option) ? option.slice(1) : "?").join("");
  // A second `f` also takes other repositories, which the listing below would leave out.
  if (verb === "clean" && !letters.includes("?") && letters.split("f").length === 2) return { kind: "clean", folder, list: ["clean", `-${letters.replace("f", "n")}`, "--", ...paths] };
  return undefined;
}

/**
 * The files a command would delete or put back, when all of it can be read with
 * certainty. A count that could be wrong is worse than none, so a variable, a
 * script, or a step before it that changes files gives nothing.
 */
export function commandLoss(command: string, start?: string): CommandLoss | undefined {
  const { segments, opaque } = splitCommand(command.replace(/\\\n/gu, ""));
  if (opaque) return undefined;
  let folder = start;
  let found: CommandLoss | undefined;
  for (const segment of segments) {
    if (segment.startsWith("#")) continue;
    const list = words(segment.replace(/(?<=\s)(?:\d*>&\d+|\d*>\s*\/dev\/null)(?=\s|$)/gu, ""));
    if (!list?.length) return undefined;
    const administrator = list[0]!.text === "sudo";
    const read = administrator ? list.slice(1) : list;
    const args = read.map((word) => word.text);
    const program = programName(args[0]);
    if (LEAVES_FILES.has(program)) continue;
    const plain = read.every((word) => !word.variables.length && (word.quoted || !/^~|[{}]/u.test(word.text)));
    const at = (path: string) => path.startsWith("/") ? path : folder && `${folder}/${path}`;
    if (program === "cd") { folder = plain && args.length === 2 && args[1] !== "-" ? at(args[1]!) : undefined; continue; }
    let loss: CommandLoss | undefined;
    if (plain && program === "rm") {
      const split = args.indexOf("--");
      const named = read.slice(1).filter((word, index) => word.text !== "--" && (!word.text.startsWith("-") || (split >= 0 && index + 1 > split)));
      const targets = named.flatMap((word) => { const path = at(word.text); return path ? [{ path, glob: !word.quoted && /[*?[]/u.test(word.text) }] : []; });
      if (targets.length && targets.length === named.length) loss = { kind: "delete", recursive: args.slice(1).some((arg) => arg === "--recursive" || /^-[A-Za-z]*[rR]/u.test(arg)), targets };
    } else if (plain && program === "git" && folder && !administrator && read.every((word) => word.quoted || !/[*?[]/u.test(word.text))) loss = gitWouldLose(args, folder);
    if (!loss) {
      if (!found || DELETE.has(program) || outgrowsRule(segment) || drasticCommand(segment, folder ?? "/")) return undefined;
      continue;
    }
    if (!found) found = loss;
    else if (found.kind === "delete" && loss.kind === "delete" && found.recursive === loss.recursive) found.targets.push(...loss.targets);
    else return undefined;
  }
  return found;
}
