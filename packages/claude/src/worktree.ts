import { readFileSync, realpathSync, statSync } from "node:fs";
import path from "node:path";

/** The Git folder every worktree of a repository shares. Read from the files Git leaves, so nothing has to be run. */
function sharedGitFolder(from: string): string | undefined {
  for (let folder = from; ; folder = path.dirname(folder)) {
    const entry = path.join(folder, ".git");
    try {
      if (statSync(entry).isDirectory()) return realpathSync(entry);
      const named = /^gitdir: (.+)$/mu.exec(readFileSync(entry, "utf8"))?.[1];
      if (!named) return undefined;
      const own = path.resolve(folder, named.trim());
      return realpathSync(path.resolve(own, readFileSync(path.join(own, "commondir"), "utf8").trim()));
    } catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") return undefined; }
    if (path.dirname(folder) === folder) return undefined;
  }
}

/** Whether two folders are worktrees of one repository. */
export function sameRepository(one: string, other: string): boolean {
  const shared = sharedGitFolder(one);
  return shared !== undefined && shared === sharedGitFolder(other);
}
