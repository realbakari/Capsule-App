import { accessSync, constants, existsSync, lstatSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { TerminalCommandStatus } from "@capsule/shared";

/*
 * `capsule`, for the terminal.
 *
 * The command is a small script that runs this app's own copy of the program,
 * so it is always the version of the app it talks to and nothing is installed
 * twice. It goes in a folder the person's shell already searches, and only
 * ever replaces a file that carries the mark below.
 */

const MARK = "# Installed by Capsule.";

export interface CommandTarget {
  /** The app's executable, which runs the program as plain Node. */
  executable: string;
  /** The program inside the app. */
  program: string;
  /** The data folder of the Capsule it talks to. */
  profile: string;
}

const quoted = (value: string) => `'${value.replaceAll("'", "'\\''")}'`;

export function commandScript(target: CommandTarget): string {
  return `#!/bin/sh
${MARK} To remove it, turn off Terminal command in Capsule's settings, under Devices & access.
app=${quoted(target.executable)}
if [ ! -x "$app" ]; then
  echo "capsule: Capsule is no longer at $app. Open Capsule to repair this command." >&2
  exit 127
fi
CAPSULE_PROFILE=${quoted(target.profile)} ELECTRON_RUN_AS_NODE=1 exec "$app" ${quoted(target.program)} "$@"
`;
}

const isOurs = (file: string) => {
  try { return lstatSync(file).isFile() && readFileSync(file, "utf8").slice(0, 200).includes(MARK); }
  catch { return false; }
};
const taken = (file: string) => Boolean(lstatSync(file, { throwIfNoEntry: false })) && !isOurs(file);
const runnable = (file: string) => { try { accessSync(file, constants.X_OK); return statSync(file).isFile(); } catch { return false; } };
const writable = (folder: string) => {
  try { accessSync(folder, constants.W_OK | constants.X_OK); return statSync(folder).isDirectory(); } catch { return false; }
};

/** Where the command goes: a folder already on the shell's PATH that this account can write to, the person's own first. */
export function commandFolders(home: string): string[] {
  return [path.join(home, ".local/bin"), path.join(home, "bin"), "/opt/homebrew/bin", "/usr/local/bin"];
}

export function installCommand(target: CommandTarget, options: { home: string; searchPath: string; folders?: string[] }): TerminalCommandStatus {
  // macOS runs a freshly downloaded app from a temporary copy, whose path is gone at the next launch.
  if (target.executable.includes("/AppTranslocation/")) return { error: "Move Capsule to your Applications folder and open it from there. Then this can point at it." };
  const searched = new Set(options.searchPath.split(":").map((entry) => entry.replace(/\/+$/u, "")));
  const folders = options.folders ?? commandFolders(options.home);
  const existing = folders.find((folder) => isOurs(path.join(folder, "capsule")));
  const free = folders.filter((folder) => !taken(path.join(folder, "capsule")));
  // Another program may go by the same name. The shell runs whichever it finds first.
  const order = options.searchPath.split(":").map((entry) => entry.replace(/\/+$/u, "")).filter(Boolean);
  const other = order.findIndex((folder) => runnable(path.join(folder, "capsule")) && !isOurs(path.join(folder, "capsule")));
  const leads = (folder: string) => other < 0 || (searched.has(folder) && order.indexOf(folder) < other);
  const own = folders[0]!;
  const folder = existing && searched.has(existing) && leads(existing) ? existing
    : free.find((item) => searched.has(item) && writable(item) && leads(item)) ?? free.find((item) => searched.has(item) && writable(item)) ?? existing ?? (free.includes(own) ? own : undefined);
  if (!folder) return { error: `There is already another command named capsule at ${path.join(own, "capsule")}. Move it, then turn this on again.` };
  if (existing && existing !== folder) rmSync(path.join(existing, "capsule"), { force: true });
  const file = path.join(folder, "capsule");
  const script = commandScript(target);
  if (!isOurs(file) || readFileSync(file, "utf8") !== script) {
    mkdirSync(folder, { recursive: true });
    // Replaced in one step, so a command started meanwhile never reads half a script.
    const next = `${file}.${process.pid}.new`;
    writeFileSync(next, script, { mode: 0o755 });
    renameSync(next, file);
  }
  return { path: file, onPath: searched.has(folder), ...(leads(folder) ? {} : { hiddenBy: path.join(order[other]!, "capsule") }) };
}

/** Takes away the command Capsule put there, and nothing else. */
export function removeCommand(options: { home: string; folders?: string[] }): void {
  for (const folder of options.folders ?? commandFolders(options.home)) {
    const file = path.join(folder, "capsule");
    if (isOurs(file)) rmSync(file, { force: true });
  }
}

/** The folder a person named in a terminal, as a project. Never a file, and never something relative to the app. */
export function folderArgument(value: unknown): { name: string; workingDirectory: string } {
  if (typeof value !== "string" || !path.isAbsolute(value) || value.includes("\0") || value.length > 4096) throw new Error("Name a folder.");
  const folder = path.resolve(value);
  if (!existsSync(folder) || !statSync(folder).isDirectory()) throw new Error(`There is no folder at ${folder}.`);
  return { name: path.basename(folder) || folder, workingDirectory: folder };
}

interface Running { stop(): Promise<void> }

/** One listener that follows the setting. Turning it on or off again while the last change runs is applied after it. */
export class TerminalAccess {
  status: TerminalCommandStatus = {};
  private running: Running | undefined;
  private wanted = false;
  private pending = Promise.resolve();

  constructor(private readonly host: {
    supported: boolean;
    start: () => Promise<Running>;
    install: () => Promise<TerminalCommandStatus>;
    remove: () => void;
    changed: () => void;
  }) {}

  follow(on: boolean): Promise<void> {
    if (!this.host.supported) { this.status = { unavailable: true }; return this.pending; }
    const before = this.wanted;
    this.wanted = on;
    if (on === before && (!on || (this.running && !this.status.error))) return this.pending;
    this.pending = this.pending.then(async () => {
      if (this.wanted !== on) return;
      try {
        if (on) {
          this.running ??= await this.host.start();
          this.status = await this.host.install();
        } else {
          await this.running?.stop();
          this.running = undefined;
          this.host.remove();
          this.status = {};
        }
      } catch (error) {
        this.status = { error: error instanceof Error ? error.message : String(error) };
      }
      this.host.changed();
    });
    return this.pending;
  }

  /** Quitting closes the listener and keeps the command, which reopens the app. */
  async stop(): Promise<void> {
    await this.pending.catch(() => undefined);
    await this.running?.stop();
    this.running = undefined;
  }
}
