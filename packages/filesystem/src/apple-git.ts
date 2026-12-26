import { execFile } from "node:child_process";
import { accessSync, constants } from "node:fs";
import path from "node:path";

/*
 * On a Mac without developer tools `/usr/bin/git` is not Git: starting it puts
 * Apple's install dialog on screen, and Capsule asks Git things all day.
 * `xcode-select -p` says whether the tools are there and opens nothing.
 */
const APPLE_GIT = "/usr/bin/git";
/** Long enough that a screen full of reads asks once, short enough that an install shows up by itself. */
const ASK_AGAIN_MS = 5_000;

export const GIT_MISSING = "Git is not installed, or it is not on this computer's PATH.";

interface AppleGitOptions {
  platform?: NodeJS.Platform;
  now?: () => number;
  /** Where PATH finds Git first. */
  find?: () => string | undefined;
  /** Whether the developer tools are there. */
  ask?: () => Promise<boolean>;
}

/** Whether starting `git` would only open that dialog. Once Git is known to work, nothing is asked again. */
export class AppleGit {
  private usable: boolean;
  private last?: { at: number; missing: Promise<boolean> };

  constructor(private readonly options: AppleGitOptions = {}) {
    this.usable = (options.platform ?? process.platform) !== "darwin";
  }

  /** True without asking anything, for the many calls after the first. */
  get ready(): boolean { return this.usable; }

  missing(): Promise<boolean> {
    if (this.usable) return Promise.resolve(false);
    const now = this.options.now?.() ?? Date.now();
    if (this.last && now - this.last.at < ASK_AGAIN_MS) return this.last.missing;
    const missing = (async () => {
      const found = (this.options.find ?? findGit)();
      // Not found at all is an ordinary failure to start, which says so itself.
      if (found === undefined) return false;
      this.usable = found !== APPLE_GIT || await (this.options.ask ?? developerTools)();
      return !this.usable;
    })();
    this.last = { at: now, missing };
    return missing;
  }
}

function findGit(): string | undefined {
  for (const folder of (process.env.PATH ?? "").split(path.delimiter)) {
    if (!folder) continue;
    const file = path.join(folder, "git");
    try { accessSync(file, constants.X_OK); return file; } catch { /* Not in this folder. */ }
  }
  return undefined;
}

function developerTools(): Promise<boolean> {
  return new Promise((resolve) => { execFile("/usr/bin/xcode-select", ["-p"], { timeout: 5_000 }, (error) => resolve(!error)); });
}

export const appleGit = new AppleGit();
