import fs from "node:fs/promises";
import path from "node:path";
import type { WorktreeRemoval } from "@capsule/shared";
import { UNINDEXED_DIRECTORIES } from "./file-index.js";
import { linksOnTheWay } from "./folder-links.js";
import { git, repositoryRoot } from "./git-process.js";
import { operationName, readGitOperation } from "./git-operation.js";
import { presentSubmodules, submoduleWithOwnCommits } from "./submodules.js";

/** Spelled out, because a user's config can hide new files and changes inside submodules from a plain status. */
export const FULL_STATUS = ["status", "--porcelain", "--untracked-files=all", "--ignore-submodules=none"];

/** Moves a folder to the system Trash. Supplied by the desktop app; without it nothing local is ever removed. */
export type MoveToTrash = (folder: string) => Promise<void>;

/** Ignored folders a build or an install makes again. Anything else that is ignored may exist nowhere else. */
const REBUILT = new Set([...UNINDEXED_DIRECTORIES, ".nuxt", ".svelte-kit", ".parcel-cache", ".expo", ".gradle", ".pytest_cache", ".mypy_cache", ".ruff_cache", ".tox", "DerivedData"]);
const REBUILT_INSIDE = new Set(["node_modules", "__pycache__", ".venv", "venv"]);
const REBUILT_FILE = /(?:^|\/)(?:\.DS_Store|\.eslintcache|[^/]+\.(?:tsbuildinfo|pyc))$/;
const LISTED = 50;

function rebuilt(name: string): boolean {
  const parts = name.replace(/\/$/, "").split("/");
  return parts.some((part) => REBUILT_INSIDE.has(part)) || (name.endsWith("/") && REBUILT.has(parts.at(-1)!)) || REBUILT_FILE.test(name);
}

/** Files Git ignores in a worktree and its submodules, folders as one entry. Undefined when Git cannot say. */
async function ignoredEntries(worktree: string): Promise<string[] | undefined> {
  const found: string[] = [];
  for (const folder of ["", ...await presentSubmodules(worktree)]) {
    const listed = await git(path.join(worktree, folder), ["status", "--porcelain", "-z", "--ignored=matching", "--untracked-files=all", "--ignore-submodules=all", "--no-renames"]);
    if (!listed.ok) return undefined;
    const names = listed.stdout.split("\0").filter((entry) => entry.startsWith("!! ")).map((entry) => entry.slice(3));
    // What is behind a link belongs to another folder, and stays there.
    const links = await linksOnTheWay(path.join(worktree, folder), names.map((name) => name.replace(/\/$/, "")));
    for (const name of names) if (!links.some((link) => name.startsWith(`${link}/`) && name !== `${link}/`)) found.push(path.posix.join(folder, name));
  }
  return found;
}

/** Commits only this worktree's detached HEAD reaches; removing the folder would lose them. Undefined when Git cannot say. */
async function commitsOnNoBranch(worktree: string): Promise<number | undefined> {
  if ((await git(worktree, ["symbolic-ref", "--quiet", "HEAD"])).ok) return 0;
  const counted = await git(worktree, ["rev-list", "--count", "HEAD", "--not", "--branches", "--remotes", "--tags"]);
  return counted.ok ? Number(counted.stdout.trim()) : undefined;
}

/** The ignored entries a build does not make again. Undefined when Git cannot say. */
export async function localFiles(worktree: string): Promise<string[] | undefined> {
  return (await ignoredEntries(worktree))?.filter((name) => !rebuilt(name));
}

export interface RemovalState extends WorktreeRemoval {
  /** Every ignored entry that is not made again by a build, for moving to the Trash. */
  local: string[];
}

/**
 * Why a folder Git is part-way through something in stays. Git keeps what such
 * a step set aside, and which commits it has left, only inside the worktree:
 * status shows none of it, and a snapshot does not hold it.
 */
export async function unfinishedOperation(worktree: string): Promise<string | undefined> {
  const operation = await readGitOperation(worktree);
  return operation && `A ${operationName(operation)} is in progress there. Continue or abort it first.`;
}

/** What removing a worktree would keep, move to the Trash and delete. Reads only. */
export async function readRemovalState(repository: string, worktree: string): Promise<RemovalState> {
  const state: RemovalState = { path: worktree, uncommitted: [], uncommittedCount: 0, localFiles: [], localCount: 0, rebuilt: [], local: [] };
  const stay = (reason: string): RemovalState => ({ ...state, keeps: reason });
  const status = await git(worktree, [...FULL_STATUS, "-z", "--no-renames"]);
  if (!status.ok) return stay(status.stderr || "Its state could not be read.");
  const changed = status.stdout.split("\0").filter(Boolean).map((entry) => entry.slice(3));
  state.uncommittedCount = changed.length;
  state.uncommitted = changed.slice(0, LISTED);
  const unfinished = await unfinishedOperation(worktree);
  const loose = await commitsOnNoBranch(worktree);
  const ignored = await ignoredEntries(worktree);
  if (ignored) {
    state.local = ignored.filter((name) => !rebuilt(name));
    state.localCount = state.local.length;
    state.localFiles = state.local.slice(0, LISTED);
    state.rebuilt = [...new Set(ignored.filter((name) => rebuilt(name) && name.endsWith("/")).map((name) => path.posix.basename(name)))].slice(0, LISTED);
  }
  if (unfinished) return stay(unfinished);
  if (changed.length) return stay(`It has ${changed.length} uncommitted file${changed.length === 1 ? "" : "s"}.`);
  if (loose === undefined || !ignored) return stay("Its state could not be read.");
  if (loose) return stay(`It has ${loose} commit${loose === 1 ? "" : "s"} on no branch.`);
  const submodule = await submoduleWithOwnCommits(await repositoryRoot(repository), worktree);
  if (submodule) return stay(`Its submodule ${submodule} has commits that exist nowhere else.`);
  return state;
}

/**
 * Move files out of a worktree into one folder beside it, so they reach the
 * Trash together and with a name a person can recognise. `undo` puts them back.
 */
export async function collectLocalFiles(worktree: string, names: readonly string[], label = "Files from a deleted conversation"): Promise<{ folder: string; undo: () => Promise<void> } | undefined> {
  if (names.length === 0) return undefined;
  const folder = await fs.mkdtemp(path.join(path.dirname(worktree), `${label} `));
  const moved: Array<[from: string, to: string]> = [];
  const undo = async () => {
    for (const [from, to] of moved.reverse()) { await fs.mkdir(path.dirname(from), { recursive: true }); await fs.rename(to, from); }
    await fs.rm(folder, { recursive: true, force: true });
  };
  try {
    for (const name of names) {
      const from = path.join(worktree, name);
      const to = path.join(folder, name);
      await fs.mkdir(path.dirname(to), { recursive: true });
      await fs.rename(from, to);
      moved.push([from, to]);
    }
  } catch (error) { await undo(); throw error; }
  return { folder, undo };
}

/** A disk with no room even for the folder `collectLocalFiles` makes. */
export const diskIsFull = (error: unknown): boolean => /^(?:ENOSPC|EDQUOT)$/.test(String((error as NodeJS.ErrnoException | null)?.code));

/** Moves files to the Trash each on its own, which needs no folder. Stops at the first it will not take, and names it. */
export async function trashOneByOne(worktree: string, names: readonly string[], trash: MoveToTrash): Promise<{ moved: number; refused?: string }> {
  let moved = 0;
  for (const name of names) {
    if (!(await trash(path.resolve(worktree, name)).then(() => true, () => false))) return { moved, refused: name };
    moved += 1;
  }
  return { moved };
}
