import fs from "node:fs/promises";
import path from "node:path";
import { git, tookTooLong } from "./git-process.js";

/**
 * What the last snapshot of a worktree learned, kept for the next one.
 *
 * Git runs a file through its clean filter whenever the index it is given does
 * not already know the file as it stands on disk. The user's index knows only
 * what they staged or committed, so a changed file would be filtered again at
 * every snapshot, and a slow filter (large file storage, for one) made each
 * turn wait. The index a snapshot ends with knows all of it, so it is kept in
 * the worktree's own Git directory. It is named for the commit it was made
 * at: after a commit or a switch, the user's index knows more than this one.
 */
const FOLDER = "capsule";

/** An index of Capsule's own: whole, and read without a helper that watches the user's. */
export const OWN_INDEX_SETTINGS = ["-c", "core.splitIndex=false", "-c", "core.fsmonitor=false", "-c", "core.untrackedCache=false"] as const;

export const snapshotIndexPath = (gitDir: string, head: string) => path.join(gitDir, FOLDER, `snapshot-index-${head}`);

/** The top of a repository's files, and a folder's place under it: empty, or ending in a slash. */
export interface RepositoryFolder { root: string; prefix: string }

/** Copies an index so that its time is never later than the original's: a later one would hide an edit made in the same second. */
export async function copyIndex(from: string, to: string): Promise<void> {
  const seconds = Math.floor((await fs.stat(from)).mtimeMs / 1000);
  await fs.copyFile(from, to);
  await fs.utimes(to, seconds, seconds);
}

/** Keeps `index` for the next snapshot, in place of any earlier one. Without it the next only takes longer. */
export async function keepSnapshotIndex(gitDir: string, head: string, index: string): Promise<void> {
  const kept = snapshotIndexPath(gitDir, head);
  try {
    // Not recursive: a worktree removed meanwhile must not come back as an empty folder.
    await fs.mkdir(path.dirname(kept)).catch((error: NodeJS.ErrnoException) => { if (error.code !== "EEXIST") throw error; });
    await fs.rename(index, kept);
    for (const name of await fs.readdir(path.dirname(kept))) {
      if (name.startsWith("snapshot-index-") && name !== path.basename(kept)) await fs.rm(path.join(path.dirname(kept), name), { force: true });
    }
  } catch { /* As above. */ }
}

/**
 * Starts `copy` from the kept index, changed to hold exactly what an index read
 * from the commit would come to hold. False when that cannot be told cheaply;
 * `copy` is then for the caller to make again.
 *
 * `loose` are the files Git would add as new, from the repository root.
 */
export async function seedFromSnapshot(cwd: string, { root, prefix }: RepositoryFolder, head: string, kept: string, copy: string, loose: ReadonlySet<string>, env: NodeJS.ProcessEnv, timeout?: number): Promise<boolean> {
  try { await copyIndex(kept, copy); } catch { return false; }
  const listed = await git(cwd, [...OWN_INDEX_SETTINGS, "diff-index", "--cached", "--raw", "-z", "--no-renames", "--no-relative", "--ignore-submodules=none", head], env, timeout);
  if (!listed.ok) return false;
  const fields = listed.stdout.split("\0");
  const drop: string[] = [];
  for (let at = 0; at + 1 < fields.length; at += 2) {
    // ":100644 100644 <object> <object> M", then the path.
    const [from, to, , , status] = fields[at]!.split(" ");
    const name = fields[at + 1]!;
    // A snapshot of another folder of this repository, or a repository inside it.
    if (!name.startsWith(prefix) || from === ":160000" || to === "160000") return false;
    // Gone at the last snapshot and back since: Git would take it for a new file, which it may ignore.
    if (status === "D" && await fs.lstat(path.join(root, name)).then(() => true, () => false)) return false;
    if (status === "A" && !loose.has(name)) drop.push(name);
  }
  if (!drop.length) return true;
  return (await git(root, [...OWN_INDEX_SETTINGS, "update-index", "--force-remove", "-z", "--stdin"], env, timeout, `${drop.join("\0")}\0`)).ok;
}

/**
 * Whether every object a snapshot names beyond the commit's own is still there.
 * Nothing but the kept index may name one, and Git clears such objects away
 * after a while without looking at it.
 */
export async function treeIsWhole(cwd: string, head: string, tree: string): Promise<boolean> {
  const changed = await git(cwd, ["diff-tree", "-r", "-z", "--raw", "--no-renames", "--no-abbrev", "--diff-filter=d", `${head}^{tree}`, tree]);
  if (!changed.ok) return false;
  const objects = changed.stdout.split("\0").filter((field) => field.startsWith(":")).map((field) => field.split(" ")).filter(([, mode]) => mode !== "160000").map(([, , , object]) => object!);
  if (!objects.length) return true;
  const found = await git(cwd, ["cat-file", "--batch-check=%(objecttype)"], process.env, undefined, `${objects.join("\n")}\n`);
  return found.ok && !/ missing$/mu.test(found.stdout);
}

/** Reads that ran out of time and were left to finish, by the worktree's Git directory. */
const finishing = new Map<string, Promise<void>>();

const DEFAULT_TIMEOUT = 30_000;

/** `work`, or an error once `timeout` has passed. The work itself goes on. */
async function within<T>(work: Promise<T>, timeout = DEFAULT_TIMEOUT): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new SnapshotLate(timeout)), timeout);
  });
  try { return await Promise.race([work, late]); } finally { clearTimeout(timer); }
}

export class SnapshotLate extends Error {
  constructor(timeout: number) { super(`${tookTooLong("add", timeout)} It is still reading the files, so a later snapshot can use them.`); }
}

/** Waits for an earlier read of this worktree, so the same slow files are never read twice at once. */
export async function earlierRead(gitDir: string, timeout?: number): Promise<void> {
  const running = finishing.get(gitDir);
  if (running) await within(running, timeout);
}

/**
 * Waits for `work` as long as `timeout`. Stopping a slow filter part-way would
 * lose all it had done, and the next snapshot would be stopped at the same
 * place, so late work goes on and `after` is told how it ended.
 */
export async function orLater<T>(gitDir: string, work: Promise<T>, timeout: number | undefined, after: (done: boolean) => Promise<void>): Promise<T> {
  try { return await within(work, timeout); } catch (error) {
    if (error instanceof SnapshotLate) {
      const rest = work.then(() => after(true), () => after(false)).catch(() => undefined).finally(() => { if (finishing.get(gitDir) === rest) finishing.delete(gitDir); });
      finishing.set(gitDir, rest);
    }
    throw error;
  }
}
