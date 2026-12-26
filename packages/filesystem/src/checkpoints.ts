import { existsSync } from "node:fs";
import { inRepository } from "./git-process.js";
import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { FOLDER_WRITE_TIMEOUT, WITHOUT_HOOKS, git, repositoryRoot } from "./git-process.js";
import { ignoredByTree } from "./ignored.js";
import { CANONICAL_PATCH_FLAGS } from "./git-output.js";
import { checkpointGit } from "./checkpoint-retry.js";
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
 * Ref for one turn. Session and turn are sanitised because they land in a ref
 * name: git rejects several characters outright, and a crafted title must not
 * be able to reach outside the checkpoint namespace.
 */
export function checkpointRef(sessionId: string, turn: number): string {
  const safeSession = sessionId.replace(/[^A-Za-z0-9._-]/g, "-").replace(/^[.-]+/, "") || "session";
  const safeTurn = Number.isFinite(turn) && turn >= 0 ? Math.floor(turn) : 0;
  return `${REF_ROOT}/${safeSession}/turn/${safeTurn}`;
}

/**
 * A thread's other snapshots: the folder as it stood before a restore (for
 * Redo), as it stands now (for Compare), and as each turn found it (the
 * base its diff needs). They sit beside the turn refs so deleting the thread's
 * checkpoints takes them too.
 */
export function threadSnapshotRef(sessionId: string, kind: "redo" | "compare" | "set-aside" | "paused" | "base", id = "latest"): string {
  const safeId = id.replace(/[^A-Za-z0-9._-]/g, "-").replace(/^[.-]+/, "") || "latest";
  return checkpointRef(sessionId, 0).replace(/\/turn\/0$/, `/${kind}/${safeId}`);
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
async function gitCommonDir(cwd: string): Promise<string | undefined> {
  const result = await git(cwd, ["rev-parse", "--git-common-dir"]);
  if (!result.ok) return undefined;
  const dir = result.stdout.trim();
  if (!dir) return undefined;
  return path.isAbsolute(dir) ? dir : path.resolve(cwd, dir);
}

/**
 * Capture the current worktree at `ref`. Safe to call on a repository with no
 * commits yet, and a no-op result rather than a throw when cwd is not a repo.
 */
export async function captureCheckpoint(cwd: string, ref: string, options: { timeout?: number } = {}): Promise<{ ok: boolean; detail: string; revision?: WorkspaceRevision; notRepository?: boolean }> {
  return inRepository(cwd, async () => {
    try {
      // Nothing to save is not a snapshot that failed.
      if (!existsSync(cwd) || !(await isGitRepository(cwd))) return { ok: false, detail: "Not a Git repository.", notRepository: true };
      const revision = await readWorktreeRevision(cwd, [], options.timeout);
      const env = { ...process.env, GIT_AUTHOR_NAME: "Capsule", GIT_AUTHOR_EMAIL: "capsule@localhost", GIT_COMMITTER_NAME: "Capsule", GIT_COMMITTER_EMAIL: "capsule@localhost" };
      const commit = await git(cwd, ["commit-tree", revision.tree, "-m", `capsule checkpoint ${ref}`], env);
      if (!commit.ok) return { ok: false, detail: commit.stderr };
      const updated = await checkpointGit(cwd, [...WITHOUT_HOOKS, "update-ref", ref, commit.stdout.trim()]);
      return { ok: updated.ok, detail: updated.ok ? commit.stdout.trim() : updated.stderr, revision };
    } catch (error) {
      return { ok: false, detail: error instanceof Error ? error.message : String(error) };
    }
  });
}

/**
 * Includes staged, unstaged and untracked (not ignored) files, without touching
 * the user's index. `also` names files, from the repository root, to include
 * even when they are ignored.
 */
export async function readWorktreeRevision(cwd: string, also: readonly string[] = [], timeout?: number): Promise<WorkspaceRevision> {
  return inRepository(cwd, async () => {
    if (!(await isGitRepository(cwd))) throw new Error("Not a Git repository.");
    const commonDir = await gitCommonDir(cwd);
    if (!commonDir) throw new Error("Could not resolve the Git directory.");

    const tempIndex = path.join(commonDir, `capsule-checkpoint-index-${randomUUID()}`);
    const pathspec = `${tempIndex}-paths`;
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      GIT_INDEX_FILE: tempIndex,
      // A checkpoint is Capsule's bookkeeping, not the user's authorship.
      GIT_AUTHOR_NAME: "Capsule",
      GIT_AUTHOR_EMAIL: "capsule@localhost",
      GIT_COMMITTER_NAME: "Capsule",
      GIT_COMMITTER_EMAIL: "capsule@localhost",
    };

    try {
      const headResult = await git(cwd, ["rev-parse", "--verify", "HEAD"]);
      const head = headResult.ok ? headResult.stdout.trim() : null;
      const trusted = head ? await indexTellsAll(cwd, timeout) : false;
      const committed = trusted && !also.length ? await cleanTree(cwd, timeout) : undefined;
      if (committed) return { cwd: await fs.realpath(cwd), head, tree: committed };
      if (head && !(trusted && await seedFromIndex(cwd, head, env, tempIndex, timeout))) {
        const seeded = await checkpointGit(cwd, ["read-tree", head], env, timeout);
        if (!seeded.ok) throw new Error(seeded.stderr || "read-tree failed.");
      }

      const unsaved: string[] = [];
      for (;;) {
        const staged = await checkpointGit(cwd, ["add", "-A", "--", ".", ...unsaved.map((name) => `:(top,exclude,literal)${name}`)], env, timeout);
        if (staged.ok) break;
        // A repository with no commit yet stops Git from adding anything at all. Leave out that folder, not the turn.
        const nested = /'(.+?)\/?' does not have a commit checked out/.exec(staged.stderr)?.[1];
        if (!nested || unsaved.includes(nested)) throw new Error(staged.stderr || "add failed.");
        unsaved.push(nested);
      }

      // `add -A` skips a file that is staged although ignored, because this index starts from HEAD.
      const forced = await forcedPaths(cwd, also);
      if (forced.length) {
        await fs.writeFile(pathspec, forced.join("\0"));
        const kept = await checkpointGit(cwd, ["add", "-f", `--pathspec-from-file=${pathspec}`, "--pathspec-file-nul"], env, timeout);
        if (!kept.ok) throw new Error(kept.stderr || "add failed.");
      }

      await carryStagedModes(cwd, env, pathspec, timeout);

      const tree = await checkpointGit(cwd, ["write-tree"], env, timeout);
      const treeOid = tree.stdout.trim();
      if (!tree.ok || !treeOid) throw new Error(tree.stderr || "write-tree failed.");
      const afterHead = await git(cwd, ["rev-parse", "--verify", "HEAD"]);
      if (head !== (afterHead.ok ? afterHead.stdout.trim() : null)) throw new Error("HEAD changed while recording the workspace. Retry.");
      return { cwd: await fs.realpath(cwd), head, tree: treeOid, ...(unsaved.length ? { unsavedRepositories: unsaved } : {}) };
    } finally {
      try {
        await fs.rm(tempIndex, { force: true });
        await fs.rm(pathspec, { force: true });
      } catch {
        // A leftover index costs a few kilobytes; it must not fail the turn.
      }
    }

  });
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
    // Read first: a time from before the copy leaves more files to be looked at again, never fewer.
    const seconds = Math.floor((await fs.stat(real)).mtimeMs / 1000);
    await fs.copyFile(real, copy);
    await fs.utimes(copy, seconds, seconds);
  } catch {
    return false;
  }
  const own = ["-c", "core.splitIndex=false", "-c", "core.fsmonitor=false", "-c", "core.untrackedCache=false"];
  if ((await checkpointGit(cwd, [...own, "read-tree", "--reset", head], env, timeout)).ok) return true;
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

/** Pathspecs for files `add -A` would miss: staged ones that are ignored, and any asked for by name. */
async function forcedPaths(cwd: string, also: readonly string[]): Promise<string[]> {
  const root = await repositoryRoot(cwd);
  const staged = await git(cwd, ["diff", "--cached", "--no-renames", "--name-only", "--diff-filter=A", "--relative", "-z"]);
  if (!staged.ok) throw new Error(staged.stderr || "Could not read the staged files.");
  const named = [
    ...staged.stdout.split("\0").filter(Boolean).map((name) => ({ file: path.join(cwd, name), spec: `:(literal)${name}` })),
    ...also.map((name) => ({ file: path.join(root, name), spec: `:(top,literal)${name}` })),
  ];
  const found: string[] = [];
  for (const { file, spec } of named) {
    const stat = await fs.lstat(file).catch(() => undefined);
    if (stat && !stat.isDirectory() && !(await insideNestedRepository(root, file)) && !(await throughSymlink(root, file))) found.push(spec);
  }
  return found;
}

/**
 * With core.filemode off, Git takes whether a file can be run from the index
 * instead of the disk. This index starts from the commit, so what the user
 * staged about it is copied over.
 */
async function carryStagedModes(cwd: string, env: NodeJS.ProcessEnv, pathspec: string, timeout?: number): Promise<void> {
  if ((await git(cwd, ["config", "--type=bool", "--get", "core.filemode"])).stdout.trim() !== "false") return;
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
 * Diff two checkpoints. With only `to`, diffs that checkpoint against the
 * current worktree, which is how "what changed since this turn" is asked.
 */
export async function diffCheckpoints(
  cwd: string,
  to: string,
  from?: string,
  options?: { ignoreWhitespace?: boolean; relative?: string; },
): Promise<string> {
  return inRepository(cwd, async () => {

    if (!(await hasCheckpoint(cwd, to))) throw new Error("The saved checkpoint is unavailable. Refresh and try again.");
    const args = ["--literal-pathspecs", "diff", "--no-ext-diff", "--no-textconv", ...CANONICAL_PATCH_FLAGS];
    if (options?.ignoreWhitespace) args.push("-w");
    if (from && !(await hasCheckpoint(cwd, from))) throw new Error("The base checkpoint is unavailable. Refresh and try again.");
    if (from) args.push(from, to);
    else args.push(to);
    if (options?.relative) args.push("--", options.relative);
    const result = await git(cwd, args);
    if (!result.ok) throw new Error(`Could not read the saved diff: ${result.stderr || "Git did not complete"}`);
    return result.stdout;

  }, JSON.stringify(["diffCheckpoints", cwd, to, from, options]));
}

/** Files touched between two checkpoints, as `git diff --numstat` rows. */
export async function checkpointNumstat(
  cwd: string,
  to: string,
  from?: string,
): Promise<Array<{ path: string; added: number; removed: number; }>> {
  return inRepository(cwd, async () => {

    if (!(await hasCheckpoint(cwd, to))) throw new Error("The saved checkpoint is unavailable. Refresh and try again.");
    const args = ["diff", "--numstat", "-z"];
    if (from && !(await hasCheckpoint(cwd, from))) throw new Error("The base checkpoint is unavailable. Refresh and try again.");
    if (from) args.push(from, to);
    else args.push(to);
    const result = await git(cwd, args);
    if (!result.ok) throw new Error(`Could not read the changed files: ${result.stderr || "Git did not complete"}`);
    return parseNumstat(result.stdout).map((entry) => ({ path: entry.path, added: entry.added ?? 0, removed: entry.removed ?? 0 }));

  }, JSON.stringify(["checkpointNumstat", cwd, to, from]));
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
 * left too, since .gitignore can differ between the two.
 */
export async function restoreCheckpoint(cwd: string, ref: string): Promise<{ ok: boolean; detail: string; }> {
  return inRepository(cwd, async () => {

    if (!(await isGitRepository(cwd))) return { ok: false, detail: "Not a Git repository." };
    if (!(await hasCheckpoint(cwd, ref))) return { ok: false, detail: "That checkpoint no longer exists." };

    const commonDir = await gitCommonDir(cwd);
    if (!commonDir) return { ok: false, detail: "Could not resolve the Git directory." };
    const tempIndex = path.join(commonDir, `capsule-restore-index-${randomUUID()}`);
    const pathspec = path.join(commonDir, `capsule-restore-paths-${randomUUID()}`);
    const env = { ...process.env, GIT_INDEX_FILE: tempIndex };
    try {
      const current = await readWorktreeRevision(cwd);
      const target = await git(cwd, ["rev-parse", `${ref}^{tree}`]);
      if (!target.ok) return { ok: false, detail: target.stderr };
      if (current.tree === target.stdout.trim()) return { ok: true, detail: "The folder already matches this turn." };
      const seeded = await git(cwd, ["read-tree", current.tree], env);
      if (!seeded.ok) return { ok: false, detail: seeded.stderr };
      const plan = await planRestore(cwd, current, target.stdout.trim());
      const excluded = [...plan.nested, ...plan.kept].map((item) => `:(top,exclude,literal)${item}`);
      const run = async (paths: string[]) => {
        await fs.writeFile(pathspec, paths.join("\0"));
        return git(cwd, [...WITHOUT_HOOKS, "restore", "--source", ref, "--worktree", `--pathspec-from-file=${pathspec}`, "--pathspec-file-nul"], env, FOLDER_WRITE_TIMEOUT);
      };
      let restored = await run([".", ...excluded]);
      // Where names differ only by case, Git writes the new name and then deletes the old one, which is the same file.
      const missing: string[] = [];
      if (restored.ok) for (const name of plan.added) if (!(await fs.lstat(path.join(plan.root, name)).catch(() => undefined))) missing.push(`:(top,literal)${name}`);
      if (missing.length) restored = await run(missing);
      const { kept, nested } = plan;
      const note = kept.length === 0 ? "" : kept.length === 1 ? ` ${kept[0]} is ignored or holds ignored files, so it was left as it is.` : ` ${kept.length} ignored files were left as they are.`;
      const separate = nested.length ? ` ${nested.join(", ")} ${nested.length === 1 ? "is a separate Git repository, so it was" : "are separate Git repositories, so they were"} not restored.` : "";
      return { ok: restored.ok, detail: restored.ok ? `Restored the folder. Staged changes were left untouched.${note}${separate}` : restored.stderr || "Restore failed; inspect the folder before retrying." };
    } catch (error) {
      return { ok: false, detail: error instanceof Error ? error.message : String(error) };
    } finally {
      await fs.rm(tempIndex, { force: true }).catch(() => undefined);
      await fs.rm(pathspec, { force: true }).catch(() => undefined);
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

interface RestoreReach {
  root: string;
  /** Repositories of their own inside the folder. */
  nested: string[];
  /** Paths left alone because restoring them would destroy something no snapshot holds. */
  kept: string[];
  /** Paths the restore creates. */
  added: string[];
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
    read(["diff-tree", "-r", "-z", "--no-renames", "--name-status", current.tree, target]),
    current.head ? read(["ls-tree", "-r", "-z", "--name-only", "--full-tree", current.head]) : [],
  ]);
  if (!nested || !shownPrefix.ok) throw new Error("Could not compare the folder with that turn.");
  const prefix = shownPrefix.stdout.replace(/\n$/, "");
  const separate = (name: string) => nested.some((repo) => name === repo || name.startsWith(`${repo}/`));
  // A status, then the path it applies to.
  const changed = (status: string) => differences.filter((_, i) => i % 2 === 1 && differences[i - 1] === status)
    .filter((name) => name.startsWith(prefix) && !separate(name));
  const added = changed("A");
  const saved = new Set(added.length ? await read(["ls-tree", "-r", "-z", "--name-only", "--full-tree", current.tree]) : []);
  const inTheWay = await unsavedInTheWay(root, saved, added);
  // In the folder but not the checkpoint: a later file, or one the older rules hid. Committed files are safe in history.
  const removed = changed("D");
  const committed = new Set(head);
  const ignoredThen = await ignoredByTree(root, target, removed.filter((name) => !committed.has(name)));
  const left = new Set(inTheWay);
  return { root, nested, kept: [...inTheWay, ...ignoredThen], added: added.filter((name) => !left.has(name)) };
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
import { parseNumstat } from "./git-output.js";
