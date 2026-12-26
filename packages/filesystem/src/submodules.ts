import fs from "node:fs";
import path from "node:path";
import { isPathContained } from "./contained-path.js";
import { git } from "./git-process.js";

/** Submodules are fetched from their own servers, so this gets longer than a status and less than a clone. */
const SUBMODULE_TIMEOUT = 5 * 60_000;

/** Paths `.gitmodules` names, whether or not their files are here. */
async function modulePaths(root: string): Promise<string[]> {
  if (!fs.existsSync(path.join(root, ".gitmodules"))) return [];
  const listed = await git(root, ["config", "--file", ".gitmodules", "-z", "--get-regexp", "^submodule\\..*\\.path$"]);
  // Each entry is the key, a line ending, then the value.
  return listed.ok ? listed.stdout.split("\0").filter(Boolean).map((entry) => entry.slice(entry.indexOf("\n") + 1)).filter((name) => {
    const inside = path.resolve(root, name);
    return inside !== path.resolve(root) && isPathContained(root, inside);
  }) : [];
}

const present = (root: string, name: string) => fs.existsSync(path.join(root, name, ".git"));

/** Submodules whose files are here, nested ones included, as paths from `root`. */
export async function presentSubmodules(root: string): Promise<string[]> {
  const found: string[] = [];
  for (const name of await modulePaths(root)) {
    if (!present(root, name)) continue;
    found.push(name, ...(await presentSubmodules(path.join(root, name))).map((inner) => `${name}/${inner}`));
  }
  return found;
}

const lastLine = (stderr: string) => stderr.split("\n").map((line) => line.trim()).filter(Boolean).at(-1) ?? "Git did not say why.";

/** Put the submodules a worktree holds at the commits its branch now records, which moving the branch leaves alone. Returns what to say when that failed. */
export async function moveSubmodules(worktree: string): Promise<string | undefined> {
  const here = (await modulePaths(worktree)).filter((name) => present(worktree, name));
  if (here.length === 0) return undefined;
  const moved = await git(worktree, ["submodule", "update", "--recursive", "--", ...here], process.env, SUBMODULE_TIMEOUT);
  if (moved.ok) return undefined;
  return `${here.length === 1 ? `The submodule ${here[0]}` : `One of the submodules ${here.join(", ")}`} could not be moved to the commit this base uses. Run “git submodule update --recursive” in this conversation's terminal to try again. ${lastLine(moved.stderr)}`;
}

/**
 * Bring the submodules the project folder has into a new worktree, which Git
 * leaves as empty folders. One the person never fetched is not fetched here.
 * Returns what to say when it could not be done; the worktree stays usable.
 */
export async function fillSubmodules(repositoryRoot: string, worktree: string): Promise<string | undefined> {
  const wanted = (await modulePaths(worktree)).filter((name) => present(repositoryRoot, name) && !present(worktree, name));
  if (wanted.length === 0) return undefined;
  const filled = await git(worktree, ["submodule", "update", "--init", "--recursive", "--", ...wanted], process.env, SUBMODULE_TIMEOUT);
  if (filled.ok) return undefined;
  const reason = lastLine(filled.stderr);
  return `The files of ${wanted.length === 1 ? `the submodule ${wanted[0]}` : `${wanted.length} submodules`} could not be fetched, so ${wanted.length === 1 ? "its folder is" : "their folders are"} empty. Run “git submodule update --init --recursive” in this conversation's terminal to try again. ${reason}`;
}

/** A submodule exactly as the branch records it, with nothing of its own: fetching it again brings back the same files. */
export async function isPlainSubmodule(repositoryRoot: string, worktree: string, name: string): Promise<boolean> {
  if (!(await presentSubmodules(worktree)).includes(name)) return false;
  const status = await git(worktree, ["--literal-pathspecs", "status", "--porcelain", "--untracked-files=all", "--ignore-submodules=none", "--", name]);
  return status.ok && !status.stdout && !(await submoduleWithOwnCommits(repositoryRoot, worktree));
}

/**
 * The first submodule in a worktree holding commits that exist nowhere else:
 * not on its remotes, and not in the project folder's own copy. A worktree has
 * private copies of its submodules, so removing it would delete them.
 */
export async function submoduleWithOwnCommits(repositoryRoot: string, worktree: string): Promise<string | undefined> {
  for (const name of await presentSubmodules(worktree)) {
    const own = await git(path.join(worktree, name), ["rev-list", "--max-count=200", "HEAD", "--all", "--not", "--remotes", "--tags"]);
    if (!own.ok) return name;
    for (const commit of own.stdout.split("\n").filter(Boolean)) {
      if (!present(repositoryRoot, name) || !(await git(path.join(repositoryRoot, name), ["cat-file", "-e", `${commit}^{commit}`])).ok) return name;
    }
  }
  return undefined;
}
