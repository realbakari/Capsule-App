import { existsSync, mkdirSync } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { captureCheckpoint, deleteCheckpointRef, nestedRepositories, threadSnapshotRef } from "./checkpoints.js";
import { CAPSULE_IDENTITY, FOLDER_WRITE_TIMEOUT, git, inRepository, WITHOUT_HOOKS } from "./git-process.js";
import { assertGitAllowed } from "./git-trust.js";
import { restoreWorktree, type WorktreeResult } from "./worktrees.js";
import { unfinishedOperation } from "./worktree-removal.js";

/*
 * Work in a folder, packed into one file to go on in another copy of the
 * repository.
 *
 * The file is a Git bundle that ends in one commit: the folder as it stands, new
 * and changed files included, on top of its HEAD. It holds only what no remote is
 * known to have, so it stays small and Git itself checks that the other copy has
 * the rest. Files Git ignores are not in it, a `.env` among them.
 *
 * On the other computer the file may come from anyone, so no hook runs on what
 * is in it, Git checks each object, and none of the person's own files join it.
 */

export interface CarriedWork {
  /** The commit in the bundle, by the name it has there. */
  ref: string;
  /** The repository's first commit, which tells another copy of it from another repository. */
  root: string;
  branch?: string;
}

const CARRIED_REF = /^refs\/capsule\/checkpoints\/carried-[0-9a-f-]{36}\/set-aside\/latest$/u;

/** Writes the bundle to `file`. Undefined when the folder is no repository or has no commit to build on. */
export async function packWork(cwd: string, file: string): Promise<CarriedWork | undefined> {
  await assertGitAllowed(cwd);
  const head = await git(cwd, ["rev-parse", "--verify", "--quiet", "HEAD^{commit}"]);
  if (!head.ok) return undefined;
  const unfinished = await unfinishedOperation(cwd);
  if (unfinished) throw new Error(unfinished);
  const ref = threadSnapshotRef(`carried-${randomUUID()}`, "set-aside");
  try {
    const saved = await captureCheckpoint(cwd, ref);
    if (!saved.ok || !saved.revision) throw new Error(`The files could not be saved: ${saved.detail}`);
    const separate = await nestedRepositories(cwd, saved.revision);
    if (!separate || separate.length) throw new Error(separate ? `${separate[0]} is a separate Git repository, whose files cannot go along.` : "The folder could not be read.");
    const commit = await git(cwd, ["commit-tree", saved.revision.tree, "-p", head.stdout.trim(), "-m", "Work carried to another computer"], { ...process.env, ...CAPSULE_IDENTITY });
    const named = commit.ok ? await git(cwd, [...WITHOUT_HOOKS, "update-ref", ref, commit.stdout.trim()]) : commit;
    const bundled = named.ok ? await git(cwd, ["bundle", "create", "--quiet", file, ref, "--not", "--remotes"], process.env, FOLDER_WRITE_TIMEOUT) : named;
    if (!bundled.ok) throw new Error(`The files could not be packed: ${bundled.stderr}`);
    const [roots, branch] = [await git(cwd, ["rev-list", "--max-parents=0", "HEAD"]), await git(cwd, ["symbolic-ref", "--short", "--quiet", "HEAD"])];
    if (!roots.ok) throw new Error(`The history could not be read: ${roots.stderr}`);
    return { ref, root: roots.stdout.trim().split("\n").at(-1)!, ...(branch.ok ? { branch: branch.stdout.trim() } : {}) };
  } finally {
    await deleteCheckpointRef(cwd, ref);
  }
}

/**
 * Opens the bundle as a worktree on a new branch: the commits as they were, and on top the files that were
 * not committed yet. Leaves neither branch nor folder when it fails.
 */
export async function unpackWork(repository: string, file: string, work: CarriedWork, to: { destination: string; branch: string; session: string }): Promise<WorktreeResult> {
  return inRepository(repository, async () => {
    if (!CARRIED_REF.test(work.ref) || !/^[0-9a-f]{40,64}$/u.test(work.root)) return { ok: false, detail: "This file is damaged." };
    // Before the first question, whose failure would otherwise be read as an answer.
    await assertGitAllowed(repository);
    if (!(await git(repository, ["cat-file", "-e", `${work.root}^{commit}`])).ok) return { ok: false, detail: "This conversation worked in another repository. Choose the project that holds a copy of it." };
    const ref = threadSnapshotRef(to.session, "set-aside");
    const whole = async () => (await git(repository, ["bundle", "verify", "--quiet", file])).ok;
    if (!(await whole())) {
      await git(repository, [...WITHOUT_HOOKS, "fetch", "--all", "--no-tags", "--no-recurse-submodules"], process.env, 60_000);
      if (!(await whole())) return { ok: false, detail: "This project does not have the commits this work builds on. Push them from the other computer, or fetch them here, and try again." };
    }
    const fetched = await git(repository, [...WITHOUT_HOOKS, "-c", "fetch.fsckObjects=true", "fetch", "--no-tags", "--no-write-fetch-head", "--no-recurse-submodules", file, `${work.ref}:${ref}`], process.env, FOLDER_WRITE_TIMEOUT);
    if (!fetched.ok) return { ok: false, detail: `The files could not be unpacked: ${fetched.stderr}` };
    const branched = await git(repository, [...WITHOUT_HOOKS, "branch", "--no-track", to.branch, `${ref}^1`]);
    mkdirSync(path.dirname(to.destination), { recursive: true });
    const opened = branched.ok ? await restoreWorktree(repository, to.destination, to.branch, ref, { stranger: true }) : { ok: false, detail: `The branch could not be made: ${branched.stderr}` };
    if (!opened.ok) {
      if (branched.ok) await git(repository, [...WITHOUT_HOOKS, "branch", "-D", to.branch]);
      await deleteCheckpointRef(repository, ref);
      return opened;
    }
    // The project may be a folder inside the repository.
    const folder = path.join(to.destination, (await git(repository, ["rev-parse", "--show-prefix"])).stdout.trim());
    return { ...opened, folder: existsSync(folder) ? folder : to.destination };
  });
}
