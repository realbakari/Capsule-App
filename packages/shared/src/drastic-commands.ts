import { words } from "./everyday-commands.js";
import { isInsideFolder } from "./paths.js";
import { splitCommand } from "./permission-rules.js";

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
const RUNS_ANOTHER = new Set(["env", "command", "exec", "nohup", "time", "nice", "xargs", "builtin", "caffeinate"]);
const SHELLS = new Set(["sh", "bash", "zsh", "dash", "fish"]);
const PUBLISHERS = new Set(["npm", "pnpm", "yarn", "bun", "cargo", "gem", "twine", "poetry", "uv", "pod", "docker", "podman"]);

/** Where everyone keeps scratch files. */
const SCRATCH = ["/tmp", "/private/tmp"];

/** What a command needs to know as it is read: where relative paths start, when that is known, and which variables name a scratch folder. */
export interface Reading { folder?: string; scratch: ReadonlySet<string>; depth: number }

export function deletesOutside(target: string, { folder, scratch }: Reading): boolean {
  const variable = /^\$(?:(\w+)|\{(\w+)\})(?:\/[^$`]*)?$/u.exec(target);
  if (variable && scratch.has(variable[1] ?? variable[2]!) && !target.includes("..")) return false;
  if (!folder) return true;
  if (/[$`~]/u.test(target) || (/[*?[]/u.test(target) && target.includes(".."))) return true;
  if (SCRATCH.some((root) => target.startsWith(`${root}/`) && isInsideFolder(target, root) && !isInsideFolder(root, target))) return false;
  const path = target.replace(/\/\*?$/u, "") || "/";
  // The folder itself, or its Git history, takes everything with it.
  return !isInsideFolder(path, folder) || isInsideFolder(folder, path.startsWith("/") ? path : `${folder}/${path}`) || /(?:^|\/)\.git$/u.test(path);
}

function git(args: readonly string[]): string | undefined {
  let rest = args;
  while (rest[0]?.startsWith("-")) rest = rest.slice(["-C", "-c", "--git-dir", "--work-tree"].includes(rest[0]) ? 2 : 1);
  const [verb, ...options] = rest;
  const flag = (letter: string, name: string) => options.some((option) => option === name || new RegExp(`^-[A-Za-z]*${letter}`, "u").test(option));
  if (verb === "push" && !flag("n", "--dry-run")) return "It pushes commits to a remote.";
  if ((verb === "reset" && options.includes("--hard")) || (verb === "clean" && flag("f", "--force") && !flag("n", "--dry-run"))
    || (verb === "stash" && ["drop", "clear"].includes(options[0] ?? ""))) return "It discards work that was not committed.";
  return undefined;
}

export function drastic(list: readonly string[], reading: Reading): string | undefined {
  let args = list;
  let piped = false;
  for (;;) {
    while (args[0] && /^[A-Za-z_]\w*=/u.test(args[0])) args = args.slice(1);
    const name = args[0]?.split("/").at(-1) ?? "";
    if (!RUNS_ANOTHER.has(name)) break;
    if (name === "xargs") piped = true;
    args = args.slice(1);
    while (args[0]?.startsWith("-")) args = args.slice(1);
  }
  const program = args[0]?.split("/").at(-1) ?? "";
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
  if (program === "git") return git(rest);
  if (PUBLISHERS.has(program) && rest.some((arg) => ["publish", "upload", "push"].includes(arg)) && !rest.includes("--dry-run")) return "It publishes something.";
  if (program === "gh" && ((rest[0] === "pr" && rest[1] === "merge") || (["repo", "release"].includes(rest[0] ?? "") && ["delete", "create", "archive"].includes(rest[1] ?? "")))) return "It changes something on GitHub that others see.";
  if (program === "eval") return read(rest.join(" "), { ...reading, depth: reading.depth + 1 });
  if (SHELLS.has(program)) {
    const at = rest.findIndex((arg) => /^-[a-z]*c$/u.test(arg));
    return at >= 0 && rest[at + 1] ? read(rest[at + 1]!, { ...reading, depth: reading.depth + 1 }) : undefined;
  }
  return undefined;
}

/** Text handed to a program that is not a shell is what it reads, not what runs. */
const withoutDocuments = (command: string) => command.replace(/^(.*?)<<-?\s*(['"]?)(\w+)\2([^\n]*)\n[\s\S]*?\n\s*\3(?=\s|\)|$)/gmu,
  (whole, before: string, _quote, _name, after: string) => /\b(?:ba|z|da)?sh\b|\beval\b/u.test(before) ? whole : `${before} ${after}`);

function read(command: string, start: Reading): string | undefined {
  if (start.depth > 3) return "Capsule could not read all of it.";
  let { folder } = start;
  const scratch = new Set([...start.scratch, ...[...command.matchAll(/(?:^|[\s;&|(])([A-Za-z_]\w*)="?\$\(mktemp\b/gu)].map((match) => match[1]!)]);
  const { segments } = splitCommand(withoutDocuments(command.replace(/\\\n/gu, "")));
  for (const segment of segments) {
    const exact = words(segment.replace(/^(?:(?:if|then|elif|else|while|until|do|time|!)\s+)+/u, "").replace(/(?<=\s|^)(?:\d*>&\d+|\d*>>?\s*\S+|<\s*\S+)(?=\s|$)/gu, " "));
    // What cannot be read exactly is cut at anything a shell acts on, so a command inside a substitution is still seen.
    const lists = exact ? [exact.map((word) => word.text)] : segment.split(/[$`(){}]+/u).map((part) => part.replace(/["']/gu, "").split(/\s+/u).filter(Boolean));
    for (const list of lists) {
      const why = drastic(list, { folder: exact ? folder : undefined, scratch, depth: start.depth });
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

/** Why a person has to answer for this command, or undefined when the agent's own review is enough. */
export function drasticCommand(command: string, root: string): string | undefined {
  return read(command, { folder: root, scratch: new Set(["TMPDIR"]), depth: 0 });
}
