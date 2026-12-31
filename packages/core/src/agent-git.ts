import fs from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { heldPrograms } from "@capsule/filesystem";
import { innerScript, programName, SHELLS, splitCommand, unwrapOnce, withoutDocuments, words, type Word } from "@capsule/shared";

/*
 * Capsule keeps its own Git out of a repository whose settings start programs
 * nobody said yes to (`git-trust.ts`). An agent runs Git by itself, so each
 * command that Capsule is shown is read here before a rule, a hook, a preset
 * or the agent's own review can let it pass.
 *
 * Every folder the command may have reached counts, not only the last one: a
 * `cd` in brackets or after `||` may not have happened. One that cannot be
 * followed with certainty is put to the person.
 */

/** Whether a command could start Git, by the words in it. */
export const startsGit = (command: string) => /(?<![\w.-])(?:git|gh)(?:\.exe)?(?![\w.])/iu.test(joined(command).replace(/["'\\]/gu, ""));
const joined = (command: string) => command.replace(/\\\r?\n/gu, "");

const UNSURE = "This runs Git in a folder that Capsule cannot tell from the command, so it could not check that folder's Git settings.";

/** Why the person has to answer for a command that `startsGit`, or undefined when Git starts nothing here they have not allowed. `folder` is where it runs. */
export async function agentGitHeld(command: string, folder: string | undefined): Promise<string | undefined> {
  const start = folder && await directory(folder);
  if (!start) return UNSURE;
  try {
    const reached = new Set([start]);
    if (!await follow(command, reached, 0)) return UNSURE;
    const held = (await Promise.all([...reached].map(heldPrograms))).flat();
    const [first] = held;
    if (!first) return undefined;
    const others = new Set(held.map((program) => program.command)).size - 1;
    return `This folder's own Git settings start a program: ${first.command.slice(0, 200)}${others ? `, and ${others} more` : ""}. Git can start it when the agent runs this. Trust the project to stop being asked.`;
  } catch (error) {
    return `Capsule could not check this folder's Git settings. ${error instanceof Error ? error.message : String(error)}`;
  }
}

/** Common, and always the repository the command is already in, so it is read as a word of its own. */
const TOP = "capsule_repository_top";
const NAMES_TOP = /"\$\(git rev-parse --show-toplevel\)"|\$\(git rev-parse --show-toplevel\)/gu;
/** These send Git to a repository without going to its folder. */
const POINTS_ELSEWHERE = /\bGIT_(?:DIR|WORK_TREE|COMMON_DIR|CONFIG\w*)=|--(?:git-dir|work-tree)\b|-(?:execdir|okdir)\b/u;
const MOVES = /(?:^|[\s({;&|])(?:cd|pushd)\s|\s-C(?:\s|$)/u;
const BEFORE = /^(?:[({!\s]|(?:if|then|elif|else|while|until|do|time)\s)+/u;

/** Adds each folder a command may go to. False when that cannot be told. */
async function follow(command: string, reached: Set<string>, depth: number): Promise<boolean> {
  const { segments } = splitCommand(withoutDocuments(joined(command).replace(NAMES_TOP, `$${TOP}`)));
  const loops = segments.some((segment) => /^do\b/u.test(segment));
  for (const segment of segments) {
    if (segment.startsWith("#")) continue;
    const { list, rest } = readable(segment.replace(BEFORE, "").replace(/[)\s]+$/u, ""));
    let args = list.map(({ text }) => text);
    if (args.some((arg) => arg.search(POINTS_ELSEWHERE) === 0)) return false;
    for (let next: string[] | undefined = args; next; next = unwrapOnce(next, { admin: true })) {
      // A wrapper can change folder too.
      if (next !== args && args.slice(0, args.length - next.length).some((arg) => /^(?:-C|-D|--chdir)/u.test(arg))) return false;
      args = next;
    }
    const at = list.slice(list.length - args.length), program = programName(args[0]);
    // What could not be read are only the program's arguments, unless it decides what runs or where.
    if (rest && (!program || SHELLS.has(program) || program === "eval") && (MOVES.test(rest) || POINTS_ELSEWHERE.test(rest))) return false;
    if (program === "cd" || program === "pushd") {
      const target = at.slice(1).find(({ text }) => !/^-[LPe@-]*$/u.test(text) || text === "-");
      // `cd -` and a bare `pushd` go back to a folder that was counted.
      if (target?.text === "-" || (!target && !rest && program === "pushd")) continue;
      if ((loops && !target?.text.startsWith("/")) || (!target && rest)) return false;
      if (!await move(reached, target ?? { text: homedir(), variables: [], quoted: true })) return false;
    } else if (program.toLowerCase() === "git") {
      let from = reached, index = 1;
      for (; at[index]?.text.startsWith("-"); index += 1) {
        const option = at[index]!.text;
        if (option === "-C") {
          const target = at[++index], next = new Set(from);
          if (!target || !await move(next, target, true)) return false;
          from = next;
        } else if (option === "-c") index += 1;
      }
      // Cut short before its subcommand, so another `-C` may follow.
      if (rest && !at[index]) return false;
      for (const folder of from) reached.add(folder);
    } else {
      const script = innerScript(args);
      if (script && (depth > 3 || !await follow(script, reached, depth + 1))) return false;
    }
    if (reached.size > 32) return false;
  }
  return true;
}

/** The words up to the first that cannot be read, and the text from there on. */
function readable(segment: string): { list: Word[]; rest: string } {
  for (let end = segment.length; end > 0; end = segment.slice(0, end).search(/\s+\S*$/u)) {
    const list = words(segment.slice(0, end));
    if (list) return { list, rest: segment.slice(end) };
  }
  return { list: [], rest: segment };
}

/** From every folder reached so far, since one move can follow another. False when none of them leads to a folder. */
async function move(reached: Set<string>, { text, variables, quoted }: Word, physical = false): Promise<boolean> {
  const from = [...reached];
  if (variables.length) {
    if (variables.length > 1 || variables[0] !== TOP || text !== `$${TOP}`) return false;
    for (const folder of from) reached.add(await repositoryTop(folder));
    return true;
  }
  if (!quoted && /[*?[]|^~[^/]/u.test(text)) return false;
  const target = quoted ? text : text.replace(/^~(?=\/|$)/u, homedir());
  // `cd link/..` stays beside the link, and `git -C link/..` goes to where it leads.
  const found = await Promise.all(from.map((folder) => directory(physical && !path.isAbsolute(target) ? `${folder}/${target}` : physical ? target : path.resolve(folder, target))));
  for (const folder of found) if (folder) reached.add(folder);
  return found.some(Boolean);
}

/** The folder with `.git` in it from here up, or this one when there is none. */
async function repositoryTop(folder: string): Promise<string> {
  for (let at = folder; ; at = path.dirname(at)) {
    if (await fs.stat(path.join(at, ".git")).catch(() => undefined)) return at;
    if (at === path.dirname(at)) return folder;
  }
}

/** The folder as it was named, or undefined when there is none. */
const directory = (folder: string) => fs.stat(folder).then((stat) => stat.isDirectory() ? folder : undefined, () => undefined);
