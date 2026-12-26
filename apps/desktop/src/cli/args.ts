export type Command =
  | { kind: "chat"; folder?: string; prompt?: string; continue: boolean; session?: string; agent?: string; model?: string; worktree: boolean }
  | { kind: "run"; prompt?: string; folder?: string; continue: boolean; session?: string; agent?: string; model?: string; worktree: boolean; json: boolean; wait: boolean }
  | { kind: "list"; all: boolean; json: boolean }
  | { kind: "status"; json: boolean }
  | { kind: "add"; folder?: string }
  | { kind: "open"; folder?: string }
  | { kind: "help" }
  | { kind: "version" };

export class UsageError extends Error { override readonly name = "UsageError"; }

export const HELP = `Capsule in your terminal. It uses the same projects, conversations, agents and
permissions as the Capsule app on this computer.

  capsule [folder]             Start a conversation here, or in that folder
  capsule "fix the login bug"  Start with a message
  capsule -c                   Continue the latest conversation here
  capsule -s <id>              Open one conversation

  capsule run "message"        Send one message, print the answer and leave
  capsule list                 Conversations in this folder
  capsule status               What is running, and what is waiting for you
  capsule add [folder]         Add a folder to Capsule as a project
  capsule open [folder]        Show it in the Capsule app

Options for a conversation and for run
  -a, --agent <name>           The agent to use, such as claude or codex
  -m, --model <name>           The model to use
  -w, --worktree               Work in a new Git worktree
  -C, --folder <folder>        Work in that folder

Options for run
      --json                   One JSON object a line
      --no-wait                Leave with code 3 when the agent needs a decision

Options for list and status
      --all                    list: every project
      --json                   Print JSON

run also reads standard input: git diff | capsule run "Review this"
Its exit code is 0 when the turn finished, 1 when it failed, 2 when the command
was wrong, 3 when it needs a decision, and 130 when you stopped it.`;

const WORDS = new Set(["run", "list", "status", "add", "open", "help", "version"]);

/** `isFolder` tells a folder from a message, so `capsule src` and `capsule "fix src"` both do what they say. */
export function parseArgs(argv: readonly string[], isFolder: (value: string) => boolean): Command {
  const word = argv[0] && WORDS.has(argv[0]) ? argv[0] : undefined;
  const flags = new Map<string, string | true>();
  const rest: string[] = [];
  const VALUE: Record<string, string> = { "-s": "session", "--session": "session", "-a": "agent", "--agent": "agent", "-m": "model", "--model": "model", "-C": "folder", "--folder": "folder" };
  const SWITCH: Record<string, string> = { "-c": "continue", "--continue": "continue", "-w": "worktree", "--worktree": "worktree", "--json": "json", "--no-wait": "no-wait", "--all": "all", "-h": "help", "--help": "help", "-v": "version", "--version": "version" };
  let literal = false;
  for (let index = word ? 1 : 0; index < argv.length; index++) {
    const item = argv[index]!;
    if (literal || item === "-" || !item.startsWith("-")) { rest.push(item); continue; }
    if (item === "--") { literal = true; continue; }
    const at = item.startsWith("--") ? item.indexOf("=") : -1;
    const name = at > 0 ? item.slice(0, at) : item;
    if (VALUE[name]) {
      const value = at > 0 ? item.slice(at + 1) : argv[++index];
      if (!value) throw new UsageError(`${name} needs a value.`);
      flags.set(VALUE[name], value);
    } else if (SWITCH[name] && at < 0) flags.set(SWITCH[name], true);
    else throw new UsageError(`There is no option ${name}.`);
  }
  if (flags.has("help") || word === "help") return { kind: "help" };
  if (flags.has("version") || word === "version") return { kind: "version" };
  const text = (name: string) => flags.get(name) as string | undefined;
  const on = (name: string) => flags.has(name);
  const allow = (...names: string[]) => {
    for (const name of flags.keys()) if (!names.includes(name)) throw new UsageError(`${name === "no-wait" || name.length > 1 ? "--" : "-"}${name} does not go with ${word ? `capsule ${word}` : "a conversation"}.`);
  };
  const one = () => { if (rest.length > 1) throw new UsageError(`capsule ${word} takes one folder.`); return rest[0]; };
  const conversation = () => {
    if (on("continue") && text("session")) throw new UsageError("Use -c or -s, not both.");
    if (on("worktree") && (on("continue") || text("session"))) throw new UsageError("--worktree is for a new conversation.");
    return { continue: on("continue"), session: text("session"), agent: text("agent"), model: text("model"), worktree: on("worktree") };
  };
  switch (word) {
    case "run":
      allow("session", "continue", "agent", "model", "folder", "worktree", "json", "no-wait");
      return { kind: "run", prompt: rest.join(" ") || undefined, folder: text("folder"), ...conversation(), json: on("json"), wait: !on("no-wait") };
    case "list": allow("all", "json"); if (rest.length) throw new UsageError("capsule list takes no folder. Run it in the folder you mean, or add --all."); return { kind: "list", all: on("all"), json: on("json") };
    case "status": allow("json"); if (rest.length) throw new UsageError("capsule status takes no folder."); return { kind: "status", json: on("json") };
    case "add": allow("folder"); return { kind: "add", folder: one() ?? text("folder") };
    case "open": allow("folder"); return { kind: "open", folder: one() ?? text("folder") };
    default: {
      allow("session", "continue", "agent", "model", "folder", "worktree");
      const first = rest[0];
      const isPath = rest.length === 1 && first !== undefined && isFolder(first);
      // One word that is no folder is more likely a mistyped command than a message.
      if (rest.length === 1 && !isPath && !/\s/u.test(first!)) throw new UsageError(`There is no folder or command named ${first}. To send it as a message, use capsule run ${first}.`);
      if (isPath && text("folder")) throw new UsageError("Name the folder once.");
      return { kind: "chat", folder: isPath ? first : text("folder"), prompt: isPath ? undefined : rest.join(" ") || undefined, ...conversation() };
    }
  }
}
