import { existsSync } from "node:fs";
import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { assertGitAllowed } from "./git-trust.js";
import { CAPSULE_IDENTITY, FOLDER_WRITE_TIMEOUT, WITHOUT_HOOKS, git, inRepository, repositoryRoot, snapshotInRepository } from "./git-process.js";
import { linksGitWouldFollow, linksOnTheWay } from "./folder-links.js";
import { ignoredByTree } from "./ignored.js";
import { checkpointGit } from "./checkpoint-retry.js";
import { copyIndex, earlierRead, keepSnapshotIndex, orLater, OWN_INDEX_SETTINGS, seedFromSnapshot, SnapshotLate, snapshotIndexPath, treeIsWhole, type RepositoryFolder } from "./snapshot-index.js";
import type { WorkspaceRevision } from "@capsule/shared";

/**
 * Per-turn workspace checkpoints, stored as hidden Git refs.
 *
 * The changed-files card diffs the working tree against HEAD, which blends
 * whatever the agent just did with edits the user made themselves and cannot be
 * scoped to one turn. A checkpoint captures the whole worktree at the end of a
 * turn, so two consecutive checkpoints bound exactly what that turn changed,
 * and restoring one puts the worktree back.
 *
 * Three properties matter, and each comes from a specific piece of plumbing:
 *
 *  - The user's staging area is never touched. `git add -A` runs against a
 *    throwaway index pointed at by GIT_INDEX_FILE, so a half-staged change the
 *    user was in the middle of survives untouched.
 *  - The commit is on no branch. `commit-tree` writes a parentless commit that
 *    appears in no history and no `git log`.
 *  - It still survives gc. The ref lives under refs/capsule/, outside
 *    refs/heads and refs/tags, so it never shows in branch or tag lists but
 *    still roots the commit.
 */

const REF_ROOT = "refs/capsule/checkpoints";

/**
 * Sanitised because it lands in a ref name: git rejects several characters
 * outright, and a crafted title must not be able to reach outside the namespace.
 */
export const refSafe = (name: string, fallback: string) => name.replace(/[^A-Za-z0-9._-]/g, "-").replace(/^[.-]+/, "") || fallback;

/** Ref for one turn. */
export function checkpointRef(sessionId: string, turn: number): string {
  const safeTurn = Number.isFinite(turn) && turn >= 0 ? Math.floor(turn) : 0;
  return `${REF_ROOT}/${refSafe(sessionId, "session")}/turn/${safeTurn}`;
}

/**
 * A thread's other snapshots: the folder as it stood before a restore (for
 * Redo), as it stands now (for Compare), and as each turn found it (the
 * base its diff needs). They sit beside the turn refs so deleting the thread's
 * checkpoints takes them too.
 */
export function threadSnapshotRef(sessionId: string, kind: "redo" | "compare" | "set-aside" | "paused" | "base", id = "latest"): string {
  return checkpointRef(sessionId, 0).replace(/\/turn\/0$/, `/${kind}/${refSafe(id, "latest")}`);
}

/** Point another ref at the same saved snapshot, e.g. a forked thread's copy of a turn. */
export async function copyCheckpointRef(cwd: string, from: string, to: string): Promise<boolean> {
  const target = await git(cwd, ["rev-parse", "--verify", `${from}^{commit}`]);
  if (!target.ok) return false;
  return (await checkpointGit(cwd, [...WITHOUT_HOOKS, "update-ref", to, target.stdout.trim()])).ok;
}

export async function deleteCheckpointRef(cwd: string, ref: string): Promise<void> {
  await git(cwd, [...WITHOUT_HOOKS, "update-ref", "-d", ref]);
}

export async function isGitRepository(cwd: string): Promise<boolean> {
  return (await git(cwd, ["rev-parse", "--is-inside-work-tree"])).stdout.trim() === "true";
}

/** The real .git directory, which is not cwd/.git inside a worktree. */
export async function gitCommonDir(cwd: string): Promise<string> {
  const result = await git(cwd, ["rev-parse", "--git-common-dir"]);
  const dir = result.stdout.trim();
  if (!result.ok || !dir) throw new Error("Could not resolve the Git directory.");
  return path.isAbsolute(dir) ? dir : path.resolve(cwd, dir);
}

/**
 * Capture the current worktree at `ref`. Safe to call on a repository with no
 * commits yet, and a no-op result rather than a throw when cwd is not a repo.
 */
export async function captureCheckpoint(cwd: string, ref: string, options: { timeout?: number; skipLarge?: boolean } = {}): Promise<{ ok: boolean; detail: string; revision?: WorkspaceRevision; notRepository?: boolean }> {
  return snapshotInRepository(cwd, async () => {
    try {
      await assertGitAllowed(cwd);
      const place = existsSync(cwd) ? await snapshotPlace(cwd) : undefined;
      // Nothing to save is not a snapshot that failed.
      if (!place) return { ok: false, detail: "Not a Git repository.", notRepository: true };
      // Someone's dotfiles, with everything else they own beside them. Saving all of that after each turn would never end.
      if (await fs.realpath(cwd) === await fs.realpath(homedir())) return { ok: false, detail: "A home folder is not saved between turns.", notRepository: true };
      const revision = await readRevision(cwd, place, [], options.timeout, options.skipLarge);
      const env = { ...process.env, ...CAPSULE_IDENTITY };
      const commit = await git(cwd, ["commit-tree", revision.tree, "-m", `capsule checkpoint ${ref}`], env);
      if (!commit.ok) return { ok: false, detail: commit.stderr };
      const updated = await checkpointGit(cwd, [...WITHOUT_HOOKS, "update-ref", ref, commit.stdout.trim()]);
      return { ok: updated.ok, detail: updated.ok ? commit.stdout.trim() : updated.stderr, revision };
    } catch (error) {
      return { ok: false, detail: error instanceof Error ? error.message : String(error) };
    }
  });
}

/** A new file above this is left out of a turn's snapshots: each change would add another whole copy to the repository. */
export const SNAPSHOT_FILE_BYTES = 50 * 1024 * 1024;

/** Files Git would add as new, named from `cwd`. */
async function newFiles(cwd: string, timeout?: number): Promise<string[]> {
  const listed = await git(cwd, ["ls-files", "--others", "--exclude-standard", "-z", "--", "."], process.env, timeout);
  if (!listed.ok) throw new Error(listed.stderr || "Could not read the new files.");
  return listed.stdout.split("\0").filter((name) => name && !name.endsWith("/"));
}

/** Those too large for a turn's snapshots. */
async function largeFiles(cwd: string, names: readonly string[]): Promise<string[]> {
  const large: string[] = [];
  for (let offset = 0; offset < names.length; offset += 64) {
    const batch = names.slice(offset, offset + 64);
    const stats = await Promise.all(batch.map((name) => fs.lstat(path.join(cwd, name)).catch(() => undefined)));
    large.push(...batch.filter((_, at) => stats[at]?.isFile() && stats[at].size > SNAPSHOT_FILE_BYTES));
  }
  return large;
}

const OWN_INDEX = /^capsule-(?:checkpoint-index|restore-index|restore-paths)-[0-9a-f-]{36}(?:-paths)?(?:\.lock)?$/u;
const LEFTOVER_MS = 60 * 60_000;

/** An index left by a Capsule that ended part-way. None in use is this old. */
async function clearLeftoverIndexes(commonDir: string): Promise<void> {
  for (const name of await fs.readdir(commonDir).catch(() => [])) {
    if (!OWN_INDEX.test(name)) continue;
    const file = path.join(commonDir, name);
    const changed = (await fs.stat(file).catch(() => undefined))?.mtimeMs;
    if (changed !== undefined && Date.now() - changed > LEFTOVER_MS) await fs.rm(file, { force: true }).catch(() => undefined);
  }
}

/**
 * Includes staged, unstaged and untracked (not ignored) files, without touching
 * the user's index. `also` names files, from the repository root, to include
 * even when they are ignored. `skipLarge` is for a turn's snapshots only: one
 * that stands in for a folder about to be removed must hold every file.
 */
export async function readWorktreeRevision(cwd: string, also: readonly string[] = [], timeout?: number, skipLarge = false): Promise<WorkspaceRevision> {
  return inRepository(cwd, async () => {
    const place = await snapshotPlace(cwd);
    if (!place) throw new Error("Not a Git repository.");
    return readRevision(cwd, place, also, timeout, skipLarge);
  });
}

interface SnapshotPlace extends RepositoryFolder { /** The worktree's own Git directory. */ gitDir: string; /** The one its repository's worktrees share. */ commonDir: string }

/** Asked once: a turn waits for its snapshot, and on a busy computer each question to Git can take a fifth of a second. */
async function snapshotPlace(cwd: string): Promise<SnapshotPlace | undefined> {
  const located = await git(cwd, ["rev-parse", "--is-inside-work-tree", "--absolute-git-dir", "--git-common-dir", "--show-toplevel", "--show-prefix"]);
  const [inside, gitDir, commonDir, root, prefix = ""] = located.stdout.split(/\r?\n/u);
  return located.ok && inside === "true" && gitDir && commonDir && root ? { gitDir, commonDir: path.resolve(cwd, commonDir), root, prefix } : undefined;
}

async function readRevision(cwd: string, place: SnapshotPlace, also: readonly string[], timeout: number | undefined, skipLarge = false): Promise<WorkspaceRevision> {
  await earlierRead(place.gitDir, timeout);
  await clearLeftoverIndexes(place.commonDir);

  const [headResult, tellsAll, filemode] = await Promise.all([
    git(cwd, ["rev-parse", "--verify", "HEAD"]), indexTellsAll(cwd, timeout), git(cwd, ["config", "--type=bool", "--get", "core.filemode"]),
  ]);
  const head = headResult.ok ? headResult.stdout.trim() : null;
  const trusted = head !== null && tellsAll;
  // Where modes come from the staged files, an index of an earlier snapshot can hold one that was unstaged since.
  const modesOnDisk = filemode.stdout.trim() !== "false";
  const kept = head && trusted && modesOnDisk ? snapshotIndexPath(place.gitDir, head) : undefined;
  const reading: SnapshotReading = { also, timeout, skipLarge, head, trusted, modesOnDisk };
  if (kept && existsSync(kept)) {
    try { return await recordWorktree(cwd, place, { ...reading, kept }); } catch (error) {
      if (error instanceof SnapshotLate) throw error;
      // Git may have cleaned up a file only the kept index still names. Start over without it.
      await fs.rm(kept, { force: true }).catch(() => undefined);
    }
  }
  return recordWorktree(cwd, place, reading);
}

interface SnapshotReading {
  also: readonly string[];
  timeout?: number;
  skipLarge: boolean;
  head: string | null;
  /** The user's index hides nothing. */
  trusted: boolean;
  modesOnDisk: boolean;
  /** The index of an earlier snapshot to start from. */
  kept?: string;
}

async function recordWorktree(cwd: string, place: SnapshotPlace, { also, timeout, skipLarge, head, trusted, modesOnDisk, kept }: SnapshotReading): Promise<WorkspaceRevision> {
  const tempIndex = path.join(place.commonDir, `capsule-checkpoint-index-${randomUUID()}`);
  const pathspec = `${tempIndex}-paths`;
  const env: NodeJS.ProcessEnv = { ...process.env, GIT_INDEX_FILE: tempIndex };
  const clear = async () => {
    // A leftover index costs a few kilobytes; it must not fail the turn.
    for (const file of [tempIndex, pathspec]) await fs.rm(file, { force: true }).catch(() => undefined);
  };
  const keep = async () => { if (head && trusted && modesOnDisk) await keepSnapshotIndex(place.gitDir, head, tempIndex); };
  let late = false;
  try {
    const committed = trusted && !also.length && !kept ? await cleanTree(cwd, timeout) : undefined;
    if (committed) return { cwd: await fs.realpath(cwd), head, tree: committed };
    const [links, added, forced] = await Promise.all([linksGitWouldFollow(cwd, timeout), kept || skipLarge ? newFiles(cwd, timeout) : [], forcedPaths(cwd, place, also)]);
    const untracked = added.filter((name) => !links.some((link) => name.startsWith(`${link}/`)));
    const large = skipLarge ? await largeFiles(cwd, untracked) : [];
    if (head) await seed(cwd, place, head, trusted, env, tempIndex, timeout, kept ? { index: kept, untracked, large, forced } : undefined);

    let unsaved: string[];
    try { unsaved = await orLater(place.gitDir, addEverything(cwd, [...large, ...links], env), timeout, async (done) => { if (done) await keep(); await clear(); }); } catch (error) {
      late = error instanceof SnapshotLate;
      throw error;
    }

    // `add -A` skips a file that is staged although ignored, because this index starts from HEAD.
    if (forced.length) {
      await fs.writeFile(pathspec, forced.map((item) => item.spec).join("\0"));
      const added = await checkpointGit(cwd, [...OWN_INDEX_SETTINGS, "add", "-f", `--pathspec-from-file=${pathspec}`, "--pathspec-file-nul"], env, timeout);
      if (!added.ok) throw new Error(added.stderr || "add failed.");
    }

    if (!modesOnDisk) await carryStagedModes(cwd, env, pathspec, timeout);

    const tree = await checkpointGit(cwd, [...OWN_INDEX_SETTINGS, "write-tree"], env, timeout);
    const treeOid = tree.stdout.trim();
    if (!tree.ok || !treeOid) throw new Error(tree.stderr || "write-tree failed.");
    const [whole, afterHead] = await Promise.all([!kept || treeIsWhole(cwd, head!, treeOid), git(cwd, ["rev-parse", "--verify", "HEAD"])]);
    if (!whole) throw new Error("Git has cleaned up part of an earlier snapshot.");
    if (head !== (afterHead.ok ? afterHead.stdout.trim() : null)) throw new Error("HEAD changed while recording the workspace. Retry.");
    await keep();
    return { cwd: await fs.realpath(cwd), head, tree: treeOid, ...(unsaved.length ? { unsavedRepositories: unsaved } : {}), ...(large.length ? { unsavedFiles: fromRoot(place, large) } : {}), ...(links.length ? { linkedFolders: fromRoot(place, links) } : {}) };
  } finally {
    // Still being written when the read goes on; it is cleared when that ends.
    if (!late) await clear();
  }
}

/** Fills the throwaway index with what Git already knows, so it reads as few files as it can. */
async function seed(cwd: string, place: RepositoryFolder, head: string, trusted: boolean, env: NodeJS.ProcessEnv, index: string, timeout: number | undefined,
  earlier: { index: string; untracked: readonly string[]; large: readonly string[]; forced: readonly ForcedPath[] } | undefined): Promise<void> {
  if (earlier) {
    const large = new Set(earlier.large);
    const root = await fs.realpath(place.root);
    const loose = new Set(fromRoot(place, earlier.untracked.filter((name) => !large.has(name))));
    // A staged file counts under the name it has on disk, which can differ by case.
    for (const { file, name } of earlier.forced) if (await fs.realpath(file).catch(() => undefined) === path.join(root, name)) loose.add(name);
    if (!(await seedFromSnapshot(cwd, place, head, earlier.index, index, loose, env, timeout))) {
      await fs.rm(index, { force: true });
      if (trusted && await seedFromIndex(cwd, head, env, index, timeout)) return;
    } else return;
  } else if (trusted && await seedFromIndex(cwd, head, env, index, timeout)) return;
  const seeded = await checkpointGit(cwd, ["read-tree", head], env, timeout);
  if (!seeded.ok) throw new Error(seeded.stderr || "read-tree failed.");
}

/** Windows cannot open a file by this name, which `> NUL` in a Unix-style shell leaves behind, and one stops Git from adding any. */
const UNREADABLE = process.platform === "win32" ? [":(exclude,icase,glob)**/nul"] : [];

/** Records every file, and returns the repositories inside the folder that Git cannot. */
async function addEverything(cwd: string, leftOut: readonly string[], env: NodeJS.ProcessEnv): Promise<string[]> {
  const unsaved: string[] = [];
  for (;;) {
    const staged = await checkpointGit(cwd, [...OWN_INDEX_SETTINGS, "add", "-A", "--", ".", ...UNREADABLE, ...leftOut.map((name) => `:(exclude,literal)${name}`), ...unsaved.map((name) => `:(top,exclude,literal)${name}`)], env, FOLDER_WRITE_TIMEOUT);
    if (staged.ok) return unsaved;
    // A repository with no commit yet stops Git from adding anything at all. Leave out that folder, not the turn.
    const nested = /'(.+?)\/?' does not have a commit checked out/.exec(staged.stderr)?.[1];
    if (!nested || unsaved.includes(nested)) throw new Error(staged.stderr || "add failed.");
    unsaved.push(nested);
  }
}

/**
 * Files Git was told to stop looking at (assume-unchanged, skip-worktree)
 * could hide a change, so a repository with any is read in full.
 */
async function indexTellsAll(cwd: string, timeout?: number): Promise<boolean> {
  const files = await git(cwd, ["ls-files", "-v"], process.env, timeout);
  return files.ok && !/^(?:[a-z]|S) /mu.test(files.stdout);
}

/**
 * Starts the throwaway index as a copy of the user's, set to the commit. An
 * index read from the commit alone knows nothing of the files on disk, so Git
 * would read every one of them; the user's remembers which are unchanged.
 */
async function seedFromIndex(cwd: string, head: string, env: NodeJS.ProcessEnv, copy: string, timeout?: number): Promise<boolean> {
  const located = await git(cwd, ["rev-parse", "--git-path", "index"]);
  if (!located.ok) return false;
  try {
    const real = path.resolve(cwd, located.stdout.trim());
    await copyIndex(real, copy);
  } catch {
    return false;
  }
  if ((await checkpointGit(cwd, [...OWN_INDEX_SETTINGS, "read-tree", "--reset", head], env, timeout)).ok) return true;
  await fs.rm(copy, { force: true });
  return false;
}

/**
 * The commit's own tree when the folder holds exactly that, for next to no
 * work: the user's index remembers which files are unchanged.
 */
async function cleanTree(cwd: string, timeout?: number): Promise<string | undefined> {
  const status = await git(cwd, ["status", "--porcelain", "-z", "--untracked-files=all", "--ignore-submodules=none", "--no-renames", "--", "."], process.env, timeout);
  if (!status.ok || status.stdout) return undefined;
  const tree = await git(cwd, ["rev-parse", "--verify", "HEAD^{tree}"]);
  return tree.ok ? tree.stdout.trim() || undefined : undefined;
}

interface ForcedPath { file: string; /** From the repository root. */ name: string; spec: string }

/** Files `add -A` would miss: staged ones that are ignored, and any asked for by name. */
async function forcedPaths(cwd: string, place: RepositoryFolder, also: readonly string[]): Promise<ForcedPath[]> {
  const { root } = place;
  const staged = await git(cwd, ["diff", "--cached", "--no-renames", "--name-only", "--diff-filter=A", "--relative", "-z"]);
  if (!staged.ok) throw new Error(staged.stderr || "Could not read the staged files.");
  const names = [...fromRoot(place, staged.stdout.split("\0").filter(Boolean)), ...also];
  const found: ForcedPath[] = [];
  for (const name of names) {
    const file = path.join(root, name);
    const stat = await fs.lstat(file).catch(() => undefined);
    if (stat && !stat.isDirectory() && !(await insideNestedRepository(root, file)) && !(await throughSymlink(root, file))) found.push({ file, name, spec: `:(top,literal)${name}` });
  }
  return found;
}

/**
 * With core.filemode off, Git takes whether a file can be run from the index
 * instead of the disk. This index starts from the commit, so what the user
 * staged about it is copied over.
 */
async function carryStagedModes(cwd: string, env: NodeJS.ProcessEnv, pathspec: string, timeout?: number): Promise<void> {
  const read = async (from: NodeJS.ProcessEnv) => {
    const listed = await git(cwd, ["ls-files", "--stage", "-z"], from, timeout);
    if (!listed.ok) throw new Error(listed.stderr || "Could not read the staged files.");
    // "100755 <object> 0\t<path>"; the other stages are the sides of a conflict.
    return new Map(listed.stdout.split("\0").flatMap((row) => {
      const match = /^(100[0-7]{3}) \S+ 0\t([^]+)$/.exec(row);
      return match ? [[match[2]!, match[1]!] as const] : [];
    }));
  };
  const [staged, saved] = await Promise.all([read(process.env), read(env)]);
  for (const [mode, change] of [["100755", "+x"], ["100644", "-x"]] as const) {
    const names = [...staged].filter(([name, own]) => own === mode && saved.has(name) && saved.get(name) !== mode).map(([name]) => `:(literal)${name}`);
    if (!names.length) continue;
    await fs.writeFile(pathspec, names.join("\0"));
    // -f, because a staged file can be ignored too.
    const carried = await checkpointGit(cwd, ["add", "-f", `--chmod=${change}`, `--pathspec-from-file=${pathspec}`, "--pathspec-file-nul"], env, timeout);
    if (!carried.ok) throw new Error(carried.stderr || "add failed.");
  }
}

const fromRoot = ({ prefix }: RepositoryFolder, names: readonly string[]) => names.map((name) => `${prefix}${name}`);

async function insideNestedRepository(root: string, file: string): Promise<boolean> {
  for (let dir = path.dirname(file); dir.length > root.length; dir = path.dirname(dir)) if (existsSync(path.join(dir, ".git"))) return true;
  return false;
}

async function throughSymlink(root: string, file: string): Promise<boolean> {
  for (let dir = path.dirname(file); dir.length > root.length; dir = path.dirname(dir)) {
    if (await fs.lstat(dir).then((stat) => stat.isSymbolicLink(), () => true)) return true;
  }
  return false;
}

export async function hasCheckpoint(cwd: string, ref: string): Promise<boolean> {
  return (await git(cwd, ["rev-parse", "--verify", `${ref}^{commit}`])).ok;
}

/**
 * Restore the worktree to a checkpoint.
 *
 * Seed a private index from the current worktree, including untracked files,
 * then let Git restore only the worktree from the checkpoint. Git handles
 * unusual filenames, deletions and directory/file transitions; the user's
 * real index is never opened for writing.
 *
 * Nothing on disk that the current snapshot does not hold is written over or
 * removed: ignored files, and repositories of their own inside the folder.
 * Nothing could bring those back. A file the checkpoint's own rules ignore is
 * left too, since .gitignore can differ between the two. So is a new file too
 * large for a snapshot, and what lies behind a link Git takes for a folder.
 */
export async function restoreCheckpoint(cwd: string, ref: string): Promise<{ ok: boolean; detail: string; }> {
  return inRepository(cwd, async () => {

    if (!(await isGitRepository(cwd))) return { ok: false, detail: "Not a Git repository." };
    if (!(await hasCheckpoint(cwd, ref))) return { ok: false, detail: "That checkpoint no longer exists." };

    const commonDir = await gitCommonDir(cwd).catch(() => undefined);
    if (!commonDir) return { ok: false, detail: "Could not resolve the Git directory." };
    const tempIndex = path.join(commonDir, `capsule-restore-index-${randomUUID()}`);
    const env = { ...process.env, GIT_INDEX_FILE: tempIndex };
    try {
      const current = await readWorktreeRevision(cwd, [], undefined, true);
      const target = await git(cwd, ["rev-parse", `${ref}^{tree}`]);
      if (!target.ok) return { ok: false, detail: target.stderr };
      const large = current.unsavedFiles?.length ? ` ${current.unsavedFiles.join(", ")} ${current.unsavedFiles.length === 1 ? "is" : "are"} too large for a snapshot and stayed as ${current.unsavedFiles.length === 1 ? "it is" : "they are"}.` : "";
      if (current.tree === target.stdout.trim()) return { ok: true, detail: `The folder already matches this turn.${large}` };
      const plan = await planRestore(cwd, current, target.stdout.trim());
      /** An index holding only these entries, so Git can neither write nor remove anything else. */
      const hold = async (entries: readonly TreeEntry[]) => {
        await fs.rm(tempIndex, { force: true });
        const rows = entries.map((entry) => `${entry.mode} ${entry.object}\t${entry.name}`).join("\0");
        return git(plan.root, [...OWN_INDEX_SETTINGS, "update-index", "-z", "--index-info"], env, FOLDER_WRITE_TIMEOUT, rows ? `${rows}\0` : "");
      };
      // Only what differs: a checkout rewrites every file it is given, and its filters and line endings can change one the turn never touched.
      const restore = async (from: readonly TreeEntry[], to: readonly TreeEntry[]) => {
        const wanted = await hold(to);
        const tree = wanted.ok ? await git(plan.root, [...OWN_INDEX_SETTINGS, "write-tree"], env) : wanted;
        const seeded = tree.ok ? await hold(from) : tree;
        if (!seeded.ok) return seeded;
        return git(plan.root, [...WITHOUT_HOOKS, ...OWN_INDEX_SETTINGS, "restore", `--source=${tree.stdout.trim()}`, "--worktree", "--", "."], env, FOLDER_WRITE_TIMEOUT);
      };
      let restored = plan.from.length || plan.to.length ? await restore(plan.from, plan.to) : { ok: true, stderr: "" };
      // Where names differ only by case, Git writes the new name and then deletes the old one, which is the same file.
      const missing: TreeEntry[] = [];
      if (restored.ok) for (const entry of plan.to) if (plan.added.has(entry.name) && !(await fs.lstat(path.join(plan.root, entry.name)).catch(() => undefined))) missing.push(entry);
      if (missing.length) restored = await restore([], missing);
      const { kept, nested, links } = plan;
      const note = kept.length === 0 ? "" : kept.length === 1 ? ` ${kept[0]} is ignored or holds ignored files, so it was left as it is.` : ` ${kept.length} ignored files were left as they are.`;
      const separate = nested.length ? ` ${nested.join(", ")} ${nested.length === 1 ? "is a separate Git repository, so it was" : "are separate Git repositories, so they were"} not restored.` : "";
      const linked = links.length ? ` ${links.join(", ")} ${links.length === 1 ? "is a link to another folder, so the files behind it were" : "are links to other folders, so the files behind them were"} left as they are.` : "";
      return { ok: restored.ok, detail: restored.ok ? `Restored the folder. Staged changes were left untouched.${note}${separate}${linked}${large}` : restored.stderr || "Restore failed; inspect the folder before retrying." };
    } catch (error) {
      return { ok: false, detail: error instanceof Error ? error.message : String(error) };
    } finally {
      await fs.rm(tempIndex, { force: true }).catch(() => undefined);
    }

  });
}

/** Folders in a worktree that are repositories of their own: a snapshot holds at most which commit they are at. */
export async function nestedRepositories(cwd: string, revision: WorkspaceRevision, knownRoot?: string): Promise<string[] | undefined> {
  const root = knownRoot ?? await repositoryRoot(cwd);
  const listing = await git(root, ["ls-tree", "-r", "-z", "--full-tree", revision.tree]);
  if (!listing.ok) return undefined;
  const linked = listing.stdout.split("\0").filter((row) => row.startsWith("160000 ")).map((row) => row.slice(row.indexOf("\t") + 1));
  return [...linked.filter((name) => existsSync(path.join(root, name, ".git"))), ...(revision.unsavedRepositories ?? [])];
}

interface TreeEntry { mode: string; object: string; name: string }

interface RestoreReach {
  root: string;
  /** Repositories of their own inside the folder. */
  nested: string[];
  /** Links Git would write through. */
  links: string[];
  /** Paths left alone because restoring them would destroy something no snapshot holds. */
  kept: string[];
  /** Paths the restore creates. */
  added: ReadonlySet<string>;
  /** Every path the restore writes or removes: as the folder has it, and as the checkpoint does. */
  from: TreeEntry[];
  to: TreeEntry[];
}

/** What restoring `target` must leave alone. Paths are from the repository root. */
async function planRestore(cwd: string, current: WorkspaceRevision, target: string): Promise<RestoreReach> {
  const root = await repositoryRoot(cwd);
  const read = async (args: string[]) => {
    const result = await git(root, args);
    if (!result.ok) throw new Error(result.stderr || "Could not compare the folder with that turn.");
    return result.stdout.split("\0").filter(Boolean);
  };
  const [nested, shownPrefix, differences, head] = await Promise.all([
    nestedRepositories(cwd, current, root),
    git(cwd, ["rev-parse", "--show-prefix"]),
    read(["diff-tree", "-r", "-z", "--no-renames", "--no-abbrev", "--raw", current.tree, target]),
    current.head ? read(["ls-tree", "-r", "-z", "--name-only", "--full-tree", current.head]) : [],
  ]);
  if (!nested || !shownPrefix.ok) throw new Error("Could not compare the folder with that turn.");
  const prefix = shownPrefix.stdout.replace(/\n$/, "");
  const separate = (name: string) => nested.some((repo) => name === repo || name.startsWith(`${repo}/`));
  // ":<mode> <mode> <object> <object> <status>", then the path it applies to.
  const differing = differences.flatMap((name, i) => {
    if (i % 2 === 0 || !name.startsWith(prefix) || separate(name)) return [];
    const [fromMode, toMode, fromObject, toObject, status] = differences[i - 1]!.slice(1).split(" ");
    return [{ name, status: status!, from: { mode: fromMode!, object: fromObject!, name }, to: { mode: toMode!, object: toObject!, name } }];
  });
  // A name that is itself such a link counts, unless Git has it as a link: a file put there would first clear the folder it leads to.
  const links = await linksOnTheWay(root, differing.map(({ name, from }) => from.mode === "120000" ? name : `${name}/`));
  const changes = differing.filter(({ name }) => !links.some((link) => name === link || name.startsWith(`${link}/`)));
  const changed = (status: string) => changes.filter((change) => change.status === status).map((change) => change.name);
  const added = changed("A");
  const saved = new Set(added.length ? await read(["ls-tree", "-r", "-z", "--name-only", "--full-tree", current.tree]) : []);
  const inTheWay = await unsavedInTheWay(root, saved, added);
  // In the folder but not the checkpoint: a later file, or one the older rules hid. Committed files are safe in history.
  const removed = changed("D");
  const committed = new Set(head);
  const ignoredThen = await ignoredByTree(root, target, removed.filter((name) => !committed.has(name)));
  const kept = [...inTheWay, ...ignoredThen];
  const left = new Set(kept);
  const inside = (folders: ReadonlySet<string>, name: string) => name.split("/").some((_, depth, parts) => depth > 0 && folders.has(parts.slice(0, depth).join("/")));
  // What a folder left in place holds stays with it.
  const written = changes.filter(({ name }) => !left.has(name) && !inside(left, name));
  return {
    root, nested, links, kept,
    added: new Set(written.filter((change) => change.status === "A").map((change) => change.name)),
    from: written.filter((change) => change.status !== "A").map((change) => change.from),
    to: written.filter((change) => change.status !== "D").map((change) => change.to),
  };
}

/** Of the files about to be written, those that would replace something on disk that `saved` does not list. */
export async function unsavedInTheWay(root: string, saved: ReadonlySet<string>, names: readonly string[]): Promise<string[]> {
  const fold = (name: string) => name.normalize("NFC").toLowerCase();
  let folded: Map<string, string> | undefined;
  const stat = (name: string) => fs.lstat(path.join(root, name)).catch(() => undefined);
  /** The same file under a name that differs only by case, on a disk that treats both as one. */
  const isSaved = async (name: string, ino: number) => {
    if (saved.has(name)) return true;
    folded ??= new Map([...saved].map((item) => [fold(item), item]));
    const twin = folded.get(fold(name));
    return twin !== undefined && (await stat(twin))?.ino === ino;
  };
  const holdsUnsaved = async (dir: string): Promise<boolean> => {
    for (const entry of await fs.readdir(path.join(root, dir), { withFileTypes: true })) {
      const name = `${dir}/${entry.name}`;
      if (entry.name === ".git") return true;
      if (entry.isDirectory() ? await holdsUnsaved(name) : !(await isSaved(name, (await stat(name))?.ino ?? -1))) return true;
    }
    return false;
  };
  const found: string[] = [];
  for (const name of names) {
    const parts = name.split("/");
    for (let depth = 1; depth <= parts.length; depth++) {
      const at = parts.slice(0, depth).join("/");
      const entry = await stat(at);
      if (!entry) break;
      if (entry.isDirectory()) {
        if (depth === parts.length && await holdsUnsaved(at)) found.push(name);
        continue;
      }
      // A file or link where the restore needs this path, or a folder on the way to it.
      if (!(await isSaved(at, entry.ino))) found.push(name);
      break;
    }
  }
  return found;
}

/** Whether two saved snapshots hold the same files. */
export async function sameCheckpointFiles(cwd: string, a: string, b: string): Promise<boolean> {
  const trees = await Promise.all([a, b].map((ref) => git(cwd, ["rev-parse", "--verify", "--quiet", `${ref}^{tree}`])));
  return trees.every((result) => result.ok) && trees[0]!.stdout.trim() === trees[1]!.stdout.trim();
}

/** Move a snapshot to a ref of its own, so the next one saved at `ref` cannot replace it. */
export async function keepCheckpointSeparately(cwd: string, ref: string): Promise<string> {
  const own = `${ref}-${Date.now()}`;
  if (!(await copyCheckpointRef(cwd, ref, own))) return ref;
  await deleteCheckpointRef(cwd, ref);
  return own;
}

/** Drop every checkpoint for a session, e.g. when its thread is deleted. */
export async function deleteCheckpoints(cwd: string, sessionId: string): Promise<number> {
  return inRepository(cwd, async () => {

    if (!(await isGitRepository(cwd))) return 0;
    const prefix = checkpointRef(sessionId, 0).replace(/\/turn\/0$/, "");
    const listed = await git(cwd, ["for-each-ref", "--format=%(refname)", prefix]);
    if (!listed.ok) return 0;
    const refs = listed.stdout.split("\n").map((value) => value.trim()).filter(Boolean);
    let removed = 0;
    for (const ref of refs) {
      if ((await git(cwd, [...WITHOUT_HOOKS, "update-ref", "-d", ref])).ok) removed += 1;
    }
    return removed;

  });
}
