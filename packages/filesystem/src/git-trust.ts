import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import fs from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { hideSecrets, HIDDEN_SECRET } from "@capsule/shared";
import { isOffloaded, OFFLOADED_DATABASE } from "./offloaded.js";

/*
 * A repository's own settings can name programs, and Git starts them for
 * commands as plain as `git status`. A folder that was copied or unpacked
 * brings its `.git/config` and hooks along, so opening it would be enough to
 * run them. Every place that starts Git, or `gh`, which starts Git, asks here
 * first, and Git does not run until the person trusts the repository.
 *
 * Only the repository's own files count. What the person set for the whole
 * computer is theirs, so large file storage set up there asks nothing.
 *
 * Turning the settings off for each command was tried on paper and dropped:
 * filters, drivers and helpers have names the repository chooses, so no fixed
 * list of `-c` options covers them, and a filter left out corrupts what is
 * staged.
 */

/**
 * One program a repository names. `command` has known secrets hidden. `keys` are what a yes is kept under: they
 * stand for the setting, its value, and what is in the script it starts. An agent can write any of them during a
 * turn, and Git would then start what it wrote outside that agent's limits. A folder of hooks has one more key
 * for each hook, so that taking one out asks nothing. A key is a digest of a value that can hold a password, so
 * it stays on this computer. `hooks` has the name of the hook behind each such key.
 */
export interface GitProgram { setting: string; command: string; path: string; keys: string[]; hooks?: Map<string, string> }

/** A repository and what its own files would start. `folder` is its Git directory, which linked worktrees share. */
export interface GitRepository { folder: string; programs: GitProgram[] }

interface GitTrust { isTrusted(key: string): boolean; onHeld?(): void }

const NOTHING_TRUSTED: GitTrust = { isTrusted: () => false };
let trust = NOTHING_TRUSTED;

/** Who says which repositories are trusted. Until this is called, none is. `onHeld` runs when what is held changes. */
export function setGitTrust(next: GitTrust | undefined): void {
  trust = next ?? NOTHING_TRUSTED;
  announced.clear();
}

/** Why Git may not run in this folder, in words for the person, or undefined when it may. */
export async function gitHeld(cwd: string): Promise<string | undefined> {
  let held: GitProgram[];
  try {
    held = await heldPrograms(cwd);
  } catch (error) {
    // Not remembered, so the next command asks again.
    return `Capsule could not check this folder's Git settings, so it did not run Git. ${error instanceof Error ? error.message : String(error)}`.trim();
  }
  const names = [...new Set(held.map(({ command }) => command))];
  announce(cwd, held.flatMap(({ keys }) => keys).join("\n"));
  if (!names.length) return undefined;
  const first = names[0]!.length > 200 ? `${names[0]!.slice(0, 200)}…` : names[0]!;
  return `This folder's own Git settings start ${names.length === 1 ? `a program: ${first}` : `${names.length} programs, such as ${first}`}. Capsule does not run Git here until you trust the project. Settings > Diagnostics shows the list.`;
}

/** Rejects instead of answering, for callers that throw. */
export async function assertGitAllowed(cwd: string): Promise<void> {
  const held = await gitHeld(cwd);
  if (held) throw new Error(held);
}

/** The programs here that nobody has said yes to, each with only the keys that wait and the hooks they stand for. Throws when Git cannot say. */
export async function heldPrograms(cwd: string): Promise<GitProgram[]> {
  return (await gitRepositories(cwd)).flatMap(({ programs }) => programs)
    .map((program) => ({ ...program, keys: program.keys.filter((key) => !trust.isTrusted(key)) })).filter(({ keys }) => keys.length)
    .map((program) => {
      const names = program.keys.flatMap((key) => program.hooks?.get(key) ?? []);
      return names.length ? { ...program, command: `${program.command} (${names.join(", ")})` } : program;
    });
}

/** The repository a folder is in, then every repository inside that one. Empty outside a repository. Throws when Git cannot say. */
export async function gitRepositories(cwd: string): Promise<GitRepository[]> {
  const own = await repositoryAt(cwd);
  if (!own) return [];
  const found = new Map([[own.folder, own]]);
  // Status and diff go into each repository inside this one, and read its settings there.
  const inside = async (top: string, links: string[]): Promise<void> => {
    for (const link of links) {
      const folder = path.join(top, link);
      // Without a `.git` it was never checked out, and Git leaves it alone.
      if (!await exists(path.join(folder, ".git"))) continue;
      const nested = await repositoryAt(folder);
      if (!nested || found.has(nested.folder)) continue;
      found.set(nested.folder, nested);
      await inside(nested.top, nested.links);
    }
  };
  await inside(own.top, own.links);
  return [...found.values()].map(({ folder, programs }) => ({ folder, programs }));
}

/** A Git command that reads the index and starts nothing, whatever the repository's settings say. */
export const INDEX_READ = ["-c", "core.fsmonitor=false", "ls-files"] as const;
export const indexReadEnvironment = (): NodeJS.ProcessEnv => ({ ...process.env, GIT_OPTIONAL_LOCKS: "0", GIT_NO_LAZY_FETCH: "1", LC_ALL: "C", LANGUAGE: "" });

/** What was last said about each folder, so that reading it again does not say it again. */
const announced = new Map<string, string>();
function announce(cwd: string, held: string): void {
  if ((announced.get(cwd) ?? "") === held) return;
  announced.set(cwd, held);
  trust.onHeld?.();
}

interface Reading extends GitRepository { top: string; links: string[] }
interface Setting { setting: string; value: string; file: string }
interface Settings { gitDir: string; common: string; top: string; stamp: string; starts: Setting[]; includes: boolean }

const settingsRead = new Map<string, { places: string; value: Promise<Settings | undefined> }>();
const linksRead = new Map<string, { stamp: string; value: Promise<string[]> }>();

async function repositoryAt(cwd: string): Promise<Reading | undefined> {
  const folder = await fs.realpath(cwd).catch(() => undefined);
  // A folder that is gone has nothing to start, and the command itself says that it is gone.
  if (!folder) return undefined;
  const places = await stampOf(whereGitLooks(folder));
  let known = settingsRead.get(folder);
  const current = known?.places === places && await known.value.catch(() => undefined);
  // Files a setting includes can depend on the branch or the folder, so those are read each time.
  if (!known || !current || current.includes || current.stamp !== await stampOf(configFiles(current))) {
    // Someone else may have begun the same reading while this one looked.
    if (settingsRead.get(folder) === known) settingsRead.set(folder, known = { places, value: readSettings(folder) });
    else known = settingsRead.get(folder)!;
  }
  const settings = await known.value;
  if (!settings) return undefined;
  const { gitDir, common, top } = settings;
  const index = path.join(gitDir, "index"), stamp = await stampOf([index]);
  let links = linksRead.get(gitDir);
  if (links?.stamp !== stamp) {
    links = { stamp, value: readLinks(top).catch(async (error: unknown) => {
      const file = await fs.lstat(index).catch(() => undefined);
      throw file && isOffloaded(file) ? new Error(OFFLOADED_DATABASE) : error;
    }) };
    linksRead.set(gitDir, links);
    links.value.catch(() => linksRead.delete(gitDir));
  }
  const hooks = await activeHooks(common);
  const programs = await Promise.all(settings.starts.map(async ({ setting, value, file }) => (
    { setting, command: shown(value || setting), path: file, ...await keysOf({ setting, value, file }, common, top) })));
  return { folder: common, top, links: await links.value, programs: [...programs, ...hooks] };
}

/** Where Git looks for a repository from here up. A new one nearer by changes which settings apply. */
function whereGitLooks(folder: string): string[] {
  const parent = path.dirname(folder);
  const here = [".git", ".git/HEAD", ".git/objects", ".git/refs", "HEAD", "objects", "refs"].map((name) => path.join(folder, name));
  return parent === folder ? here : [...here, ...whereGitLooks(parent)];
}

const configFiles = ({ gitDir, common }: Pick<Settings, "gitDir" | "common">) => [path.join(common, "config"), path.join(common, "config.worktree"), path.join(gitDir, "config.worktree")];

/** A folder's own time changes whenever Git takes a lock, so folders count only by which one they are. */
async function stampOf(files: string[]): Promise<string> {
  const stats = await Promise.all(files.map((file) => fs.stat(file).catch(() => undefined)));
  return stats.map((stat) => !stat ? "-" : stat.isDirectory() ? `${stat.ino}` : `${stat.ino}:${stat.size}:${stat.mtimeMs}:${stat.ctimeMs}`).join("|") + "\n";
}

async function readSettings(folder: string): Promise<Settings | undefined> {
  const place = await ask(folder, ["rev-parse", "--path-format=absolute", "--absolute-git-dir", "--git-common-dir", "--is-inside-work-tree"]);
  if (place === undefined) return undefined;
  const [gitDir, shared, inWorkTree] = place.split(/\r?\n/u) as [string, string, string];
  const top = inWorkTree === "true" ? (await ask(folder, ["rev-parse", "--path-format=absolute", "--show-toplevel"]))?.replace(/\r?\n$/u, "") ?? folder : folder;
  const common = await fs.realpath(shared);
  // Taken before the reading: a change made during it must not look already read.
  const stamp = await stampOf(configFiles({ gitDir, common }));
  const listed = await ask(folder, ["config", "--list", "-z", "--show-scope", "--show-origin"]) ?? "";
  const own: Setting[] = [];
  // Scope, origin and setting, each ended by NUL. A setting without a value has no line break.
  const parts = listed.split("\0");
  for (let at = 0; at + 2 < parts.length; at += 3) {
    if (parts[at] !== "local" && parts[at] !== "worktree") continue;
    const [setting, ...value] = parts[at + 2]!.split("\n");
    // Git names a file from the top of the repository, wherever it was asked.
    own.push({ setting: setting!, value: value.join("\n"), file: path.resolve(top, parts[at + 1]!.replace(/^file:/u, "")) });
  }
  return {
    gitDir, common, top, stamp, starts: own.filter(({ setting, value }) => startsProgram(setting, value)),
    includes: own.some(({ setting }) => /^include(?:if\..+)?\.path$/isu.test(setting)),
  };
}

/** Paths, from the top, that the index holds as repositories of their own. */
async function readLinks(top: string): Promise<string[]> {
  const listed = await ask(top, [...INDEX_READ, "-s", "-z"]) ?? "";
  return listed.split("\0").filter((line) => line.startsWith("160000 ")).map((line) => line.slice(line.indexOf("\t") + 1));
}

/** Runs one of the reads above, none of which starts a program. Undefined outside a repository. */
function ask(cwd: string, args: string[]): Promise<string | undefined> {
  return new Promise((resolve, reject) => {
    execFile("git", args, { cwd, env: indexReadEnvironment(), encoding: "utf8", timeout: 10_000, maxBuffer: 256 * 1024 * 1024 }, (error, stdout, stderr) => {
      if (!error) resolve(stdout);
      // Without Git there is nothing to hold back, and the command itself says that Git is missing.
      else if (error.code === "ENOENT" || /not a git repository|must be run in a work tree/iu.test(stderr)) resolve(undefined);
      else reject(new Error(stderr.trim() || "Git did not answer in time."));
    });
  });
}

/*
 * Settings whose value Git, or Git's large file storage, runs. Left out are
 * those only a command of that name uses, which Capsule never runs: aliases,
 * `difftool`, `mergetool`, `browser`, `man`, `guitool`, `instaweb` and
 * `sendemail`.
 */
const ALWAYS = [
  /^core\.(?:hookspath|sshcommand|gitproxy|editor|askpass|alternaterefscommand|virtualfilesystem)$/u,
  /^sequence\.editor$/u, /^interactive\.difffilter$/u, /^gc\.recentobjectshook$/u,
  /^diff\.(?:external|.+\.(?:command|textconv))$/u, /^merge\..+\.driver$/u, /^filter\..+\.(?:clean|smudge|process)$/u,
  /^credential\.(?:.+\.)?helper$/u, /^gpg\.(?:.+\.)?(?:program|defaultkeycommand)$/u,
  /^remote\..+\.(?:uploadpack|receivepack|vcs)$/u, /^(?:hook|tar)\..+\.command$/u, /^trailer\..+\.(?:command|cmd)$/u,
  /^lfs\.customtransfer\..+\.path$/u, /^lfs\.extension\..+\.(?:clean|smudge)$/u,
];
/** These also take yes or no, which starts nothing but Git itself. */
const UNLESS_SWITCH = /^(?:core\.(?:fsmonitor|pager)|pager\..+)$/u;
const SWITCH = /^(?:true|false|yes|no|on|off|\d+)?$/iu;

function startsProgram(name: string, value: string): boolean {
  const setting = name.toLowerCase();
  if (UNLESS_SWITCH.test(setting)) return !SWITCH.test(value);
  if (/^submodule\..+\.update$/u.test(setting)) return value.startsWith("!");
  // An address can name its own command.
  if (/^remote\..+\.(?:url|pushurl)$/u.test(setting)) return value.startsWith("ext::");
  if (/^url\..+\.(?:insteadof|pushinsteadof)$/u.test(setting)) return setting.startsWith("url.ext::");
  // An empty value clears what came before it, and /dev/null holds no hooks.
  return value !== "" && value !== "/dev/null" && ALWAYS.some((form) => form.test(setting));
}

/** A command as the person may see it: a helper can have a password written into it. */
const shown = (command: string) => hideSecrets(command.replace(/\s+/gu, " ").trim())
  .replace(/(:\/\/[^/\s:@]*:)[^@\s]+@/gu, `$1${HIDDEN_SECRET}@`)
  .replace(/((?:pass(?:word|wd)?|token|secret|key)["']?\s*[=:]\s*)[^\s;]+/giu, `$1${HIDDEN_SECRET}`).replace(/^(.{300}).+$/u, "$1…");

/** Hooks Git would start: a plain name, and on systems that have the mark, marked as a program. */
async function activeHooks(common: string): Promise<GitProgram[]> {
  const folder = path.join(common, "hooks");
  const hooks = await Promise.all((await hookNames(folder)).map(async (name) => {
    const file = path.join(folder, name);
    const stat = await fs.stat(file).catch(() => undefined);
    if (!stat?.isFile() || (process.platform !== "win32" && !(stat.mode & 0o111)) || await isLargeFileHook(file, name, stat.size)) return [];
    return [{ setting: `hooks/${name}`, command: `the ${name} hook`, path: file, keys: [keyFor(common, [name, await contents(file) ?? ""])] }];
  }));
  return hooks.flat();
}

async function hookNames(folder: string): Promise<string[]> {
  const names = await fs.readdir(folder).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT" || error.code === "ENOTDIR") return [];
    throw error;
  });
  return names.filter((name) => !name.includes(".")).sort();
}

async function keysOf({ setting, value, file }: Setting, common: string, top: string): Promise<Pick<GitProgram, "keys" | "hooks">> {
  if (setting.toLowerCase() !== "core.hookspath") return { keys: [keyFor(common, [setting, value, file, ...await scriptsIn(value, top)])] };
  const folder = fileNamed(value, top);
  const found = await Promise.all((await hookNames(folder)).map(async (name) => ({ name, digest: await contents(path.join(folder, name)) })));
  const hooks = new Map(found.flatMap(({ name, digest }) => digest ? [[keyFor(common, [setting, value, file, name, digest]), name] as const] : []));
  return { keys: [keyFor(common, [setting, value, file]), ...hooks.keys()], hooks };
}

/** `ConfigService.trust` knows these by their form when it takes them back, so change both together. */
const keyFor = (common: string, parts: string[]) => path.join(common, `program-${createHash("sha256").update(JSON.stringify(parts)).digest("hex")}`);

/**
 * What is in each file a command names. Every word is looked up, since a script can follow `sh` or stand in
 * quotes. A file that only a script names, or a variable, is not found this way.
 */
async function scriptsIn(command: string, top: string): Promise<string[]> {
  const words = [...command.matchAll(/"([^"]*)"|'([^']*)'|([^\s;&|<>(){}"'`=!]+)/gu)].map((found) => found[1] ?? found[2] ?? found[3]!);
  const found = await Promise.all([...new Set([command, ...words])].filter(Boolean).map((word) => contents(fileNamed(word, top))));
  return found.filter((digest) => digest !== undefined);
}

/** Git starts these from the top of the worktree. */
const fileNamed = (name: string, top: string) => path.resolve(top, name.replace(/^~(?=\/)/u, homedir()));

const contentsRead = new Map<string, { stamp: string; digest: string }>();

/** A digest of a file, or undefined when it is none. Read again only when its times, size or place on disk changed. */
async function contents(file: string): Promise<string | undefined> {
  const stat = await fs.stat(file).catch(() => undefined);
  if (!stat?.isFile()) return undefined;
  const stamp = await stampOf([file]) + stat.mode, known = contentsRead.get(file);
  if (known?.stamp === stamp) return known.digest;
  const hash = createHash("sha256").update(`${stat.mode}\0`);
  for await (const chunk of createReadStream(file)) hash.update(chunk as Buffer);
  const digest = hash.digest("hex");
  contentsRead.set(file, { stamp, digest });
  return digest;
}

/*
 * Large file storage writes four hooks into every repository it is used in,
 * and all they do is start the person's own `git lfs`. Every line has to be
 * one it writes: a message that expands nothing, and the call itself.
 */
const LARGE_FILE_LINES = [
  /^#!\/bin\/sh$/u, /^\s*$/u,
  /^command -v git-lfs >\/dev\/null 2>&1 \|\| \{ (?:echo|printf) >&2 (?:"(?:[^"$`\\]|\\n)*" ?)+; exit 2; \}$/u,
];
async function isLargeFileHook(file: string, name: string, size: number): Promise<boolean> {
  if (size > 4096 || !["pre-push", "post-checkout", "post-commit", "post-merge"].includes(name)) return false;
  const lines = (await fs.readFile(file, "utf8")).split("\n");
  const call = `git lfs ${name} "$@"`;
  return lines.includes(call) && lines.every((line) => line === call || LARGE_FILE_LINES.some((form) => form.test(line)));
}

const exists = (file: string) => fs.stat(file).then(() => true, () => false);
