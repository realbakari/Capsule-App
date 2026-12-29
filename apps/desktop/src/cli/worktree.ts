import { readFileSync, realpathSync, statSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import type { Project, Session } from "@capsule/shared";

/* Which project a folder belongs to. The capsule command asks this, and the app before it adds a folder for it. */

const real = (folder: string) => { try { return realpathSync(folder); } catch { return path.resolve(folder); } };

/** How deep `base` is when `folder` is in it. Links are followed first. */
function holds(base: string | undefined, folder: string): number | undefined {
  if (!base) return undefined;
  const root = real(base);
  return folder === root || folder.startsWith(root.endsWith(path.sep) ? root : root + path.sep) ? root.length : undefined;
}

export const isIn = (folder: string, base: string | undefined): boolean => holds(base, real(folder)) !== undefined;
export const tilde = (folder: string) => { const home = homedir(); return folder === home ? "~" : folder.startsWith(home + path.sep) ? `~${folder.slice(home.length)}` : folder; };

/** The project a folder is in: the deepest one, so a project inside another wins. */
export function projectFor(projects: readonly Project[], folder: string): Project | undefined {
  const target = real(folder);
  let best: { project: Project; length: number } | undefined;
  for (const project of projects) {
    for (const root of [project.workingDirectory, ...(project.extraFolders ?? [])]) {
      const length = holds(root, target);
      if (length !== undefined && (!best || length > best.length)) best = { project, length };
    }
  }
  return best?.project;
}

/** The checkout a folder is in, and the Git folder it shares with the repository's other worktrees. Read from Git's own files, so nothing runs. */
function checkout(folder: string): { top: string; shared: string } | undefined {
  for (let top = real(folder); ; top = path.dirname(top)) {
    const entry = path.join(top, ".git");
    try {
      if (statSync(entry).isDirectory()) return { top, shared: real(entry) };
      const named = /^gitdir:\s*(.+)$/mu.exec(readFileSync(entry, "utf8"))?.[1]?.trim();
      if (!named) return undefined;
      const own = path.resolve(top, named);
      let shared = own;
      try { shared = path.resolve(own, readFileSync(path.join(own, "commondir"), "utf8").trim()); } catch { /* A submodule: its Git folder is its own. */ }
      return { top, shared: real(shared) };
    } catch { /* No checkout starts here. */ }
    if (path.dirname(top) === top) return undefined;
  }
}

/** The projects a folder outside all of them belongs to: those with a conversation that works in it, or else those of the repository it is a worktree of. */
export function relatedProjects(projects: readonly Project[], sessions: readonly Session[], folder: string): Project[] {
  const target = real(folder);
  let deepest = 0;
  let owners = new Set<string>();
  for (const session of sessions) {
    const length = holds(session.workingDirectory, target);
    if (length === undefined || length < deepest || !projects.some((project) => project.id === session.projectId)) continue;
    if (length > deepest) { deepest = length; owners = new Set(); }
    owners.add(session.projectId);
  }
  if (owners.size) return projects.filter((project) => owners.has(project.id));
  const here = checkout(target);
  if (!here) return [];
  // In the same checkout it is only a neighbour, not a worktree.
  return projects.filter((project) => {
    const theirs = project.workingDirectory ? checkout(project.workingDirectory) : undefined;
    return theirs?.shared === here.shared && theirs.top !== here.top;
  });
}

export interface Home { project: Project; /** The folder is not in the project, only a worktree of it. */ worktree: boolean }

/** The project a folder is in, or else belongs to. `choose` is asked when it could be several. */
export async function homeOf(projects: readonly Project[], sessions: () => Promise<readonly Session[]>, folder: string, choose: (several: readonly Project[]) => Promise<Project>): Promise<Home | undefined> {
  const project = projectFor(projects, folder);
  if (project) return { project, worktree: false };
  const related = relatedProjects(projects, await sessions(), folder);
  return related.length ? { project: related.length === 1 ? related[0]! : await choose(related), worktree: true } : undefined;
}

/** For where nobody can be asked which project is meant. */
export function severalProjects(several: readonly Project[]): string {
  return `This folder is a worktree of more than one project: ${several.map((project) => `${project.name} in ${tilde(project.workingDirectory ?? "")}`).join(", ")}. Use one of those folders instead.`;
}

/** The project that has a folder already, so adding it would make a second one. A folder inside a project can still become its own. */
export async function knownProject(projects: readonly Project[], sessions: () => Promise<readonly Session[]>, folder: string): Promise<Project | undefined> {
  const same = projects.find((project) => project.workingDirectory === folder);
  if (same || projectFor(projects, folder)) return same;
  const related = relatedProjects(projects, await sessions(), folder);
  if (related.length > 1) throw new Error(severalProjects(related));
  return related[0];
}

/** Said when a conversation started from a worktree does not work in it. */
export function placeNote(project: Project, folder: string, session: Session | undefined, newWorktree: boolean): string | undefined {
  if (session?.workingDirectory && isIn(folder, session.workingDirectory)) return undefined;
  const runs = tilde(session?.workingDirectory ?? project.workingDirectory ?? "");
  return `This folder is a worktree of ${project.name}. ${session ? `This conversation runs in ${runs}, not here` : newWorktree ? "New conversations get a new worktree, not this one" : `New conversations run in ${runs}, not here`}`;
}
