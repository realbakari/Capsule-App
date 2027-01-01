import fs from "node:fs";
import path from "node:path";
import type { GitRefName, WorktreeBaseChoice, WorktreeBases } from "@capsule/shared";
import { CAPSULE_IDENTITY, FOLDER_WRITE_TIMEOUT, WITHOUT_HOOKS, git, inRepository, repositoryRoot } from "./git-process.js";
import { captureCheckpoint, deleteCheckpointRef, hasCheckpoint, keepCheckpointSeparately, nestedRepositories, readWorktreeRevision, restoreCheckpoint } from "./checkpoints.js";
import { cutLinks } from "./folder-links.js";
import { remoteCommandFailure } from "./remote-errors.js";
import { fillSubmodules, moveSubmodules, isPlainSubmodule, presentSubmodules } from "./submodules.js";
import { copyIncludedFiles } from "./worktree-include.js";
import { collectLocalFiles, diskIsFull, FULL_STATUS, localFiles, readRemovalState, trashOneByOne, unfinishedOperation, type MoveToTrash } from "./worktree-removal.js";

export interface WorktreeResult {
  ok: boolean;
  detail: string;
  /** The top of the worktree. */
  path?: string;
  /** Where the conversation works: the same subfolder of the worktree as the project is of its repository. */
  folder?: string;
  branch?: string;
  /** The base the branch started from, as a person would name it. */
  baseRef?: string;
  /** The branch now stands on another commit than before. */
  moved?: boolean;
  /** Something the person should know although it worked. */
  note?: string;
  /** Why a worktree that could have been removed was kept. */
  reason?: string;
  /** Ignored files taken out of a removed worktree, and where they are when not in the Trash. */
  localFiles?: { count: number; folder?: string };
}

export interface WorktreeOptions {
  /** Unset means the remote default branch when it resolves, else HEAD. */
  baseRef?: GitRefName;
  /** Remote-tracking branch to set as the new branch's upstream. */
  upstream?: string;
  /** The branch exists and nothing on it would be lost, so it is moved to the base instead of made. */
  reuse?: boolean;
  /** The base is a stranger's commit: no hook runs on it, and it gets none of the person's private files. */
  stranger?: boolean;
}

/** A remote-tracking ref fetched within this window is not fetched again. */
export const BASE_FETCH_FRESH_MS = 5 * 60_000;
/** Creating a thread waits at most this long on the network before using the local copy. */
export const BASE_FETCH_TIMEOUT_MS = 15_000;

/** Refspec form, so nothing from the renderer is ever read as an option or a revision. */
export function fetchBranchArgs(remote: string, branch: GitRefName | string): string[] {
  return ["fetch", "--no-tags", remote, `+refs/heads/${branch}:refs/remotes/${remote}/${branch}`];
}

const fetchedAt = new Map<string, number>();

async function remotes(repository: string): Promise<string[]> {
  const listed = await git(repository, ["remote"]);
  return listed.ok ? listed.stdout.split(/\r?\n/).map((item) => item.trim()).filter(Boolean) : [];
}

async function refExists(repository: string, fullName: string): Promise<boolean> {
  return (await git(repository, ["show-ref", "--verify", "--quiet", fullName])).ok;
}

/** `origin/HEAD` when it is set, else `origin/main` or `origin/master` if present, else `HEAD`. */
export async function defaultWorktreeBase(repository: string, known?: string[]): Promise<string> {
  const names = known ?? (await remotes(repository));
  if (!names.includes("origin")) return "HEAD";
  const symbolic = await git(repository, ["symbolic-ref", "--quiet", "--short", "refs/remotes/origin/HEAD"]);
  const target = symbolic.stdout.trim();
  if (symbolic.ok && target && target !== "origin/HEAD") return target;
  for (const candidate of ["main", "master"]) {
    if (await refExists(repository, `refs/remotes/origin/${candidate}`)) return `origin/${candidate}`;
  }
  return "HEAD";
}

/** Split `origin/feature/x` into its remote and branch, longest remote name first. */
export function splitRemoteRef(ref: string, names: string[]): { remote: string; branch: string } | undefined {
  const remote = [...names].sort((a, b) => b.length - a.length).find((name) => ref.startsWith(`${name}/`));
  if (!remote) return undefined;
  const branch = ref.slice(remote.length + 1);
  return branch && branch !== "HEAD" ? { remote, branch } : undefined;
}

type ResolvedBase = { ok: true; ref: string; commit: string; note?: string } | { ok: false; detail: string };

/**
 * Turn a chosen base into a commit, fetching a remote-tracking branch first
 * when this app has not fetched it recently. An unreachable remote is not
 * fatal while a local copy exists: the thread starts from that and says so.
 */
export async function resolveWorktreeBase(repository: string, requested?: GitRefName): Promise<ResolvedBase> {
  const names = await remotes(repository);
  const chosen = requested ?? (await defaultWorktreeBase(repository, names));
  // By name, since what is checked out here can change before the base is looked up again.
  const ref = chosen === "HEAD" ? (await git(repository, ["branch", "--show-current"])).stdout.trim() || chosen : chosen;
  const remoteRef = splitRemoteRef(ref, names);
  let note: string | undefined;
  if (remoteRef) {
    const key = `${path.resolve(repository)}\0${ref}`;
    if (Date.now() - (fetchedAt.get(key) ?? 0) > BASE_FETCH_FRESH_MS) {
      const fetched = await git(repository, fetchBranchArgs(remoteRef.remote, remoteRef.branch), process.env, BASE_FETCH_TIMEOUT_MS);
      if (fetched.ok) fetchedAt.set(key, Date.now());
      else if (await refExists(repository, `refs/remotes/${ref}`)) {
        note = `Could not fetch ${ref}, so the worktree starts from the copy fetched earlier. ${remoteCommandFailure(fetched.stderr, "")}`.trim();
      } else {
        return { ok: false, detail: remoteCommandFailure(fetched.stderr, `Could not fetch ${ref}. Check that the branch exists on ${remoteRef.remote}.`) };
      }
    }
  }
  const qualified = remoteRef ? `refs/remotes/${ref}` : (await refExists(repository, `refs/heads/${ref}`)) ? `refs/heads/${ref}` : ref;
  const commit = await git(repository, ["rev-parse", "--verify", "--quiet", `${qualified}^{commit}`]);
  if (!commit.ok || !commit.stdout.trim()) return { ok: false, detail: `${ref} is not a branch or commit in this repository.` };
  return { ok: true, ref, commit: commit.stdout.trim(), ...(note ? { note } : {}) };
}

/** Where the project sits in its repository, and what to say when a base does not hold that folder. */
async function projectSubfolder(repository: string, base: { ref: string; commit: string }): Promise<{ subfolder: string; missing?: string }> {
  const subfolder = (await git(repository, ["rev-parse", "--show-prefix"])).stdout.replace(/\/?\r?\n$/, "");
  if (!subfolder || (await git(repository, ["cat-file", "-t", `${base.commit}:${subfolder}`])).stdout.trim() === "tree") return { subfolder };
  return { subfolder, missing: `${subfolder} is not in ${base.ref}, so a worktree would not contain this project. Commit the folder first, choose a base that has it, or work in the project folder.` };
}

export async function createWorktree(
  repository: string,
  destination: string,
  branch: string,
  options: WorktreeOptions = {},
): Promise<WorktreeResult> {
  return inRepository(repository, async () => {

    const root = await git(repository, ["rev-parse", "--show-toplevel"]);
    if (!root.ok || !root.stdout) return { ok: false, detail: "Project is not a Git repository." };
    const head = await git(repository, ["rev-parse", "--verify", "HEAD"]);
    if (!head.ok) {
      return { ok: false, detail: "Create the first Git commit before starting a worktree conversation." };
    }
    if (fs.existsSync(destination) && fs.readdirSync(destination).length > 0) {
      return { ok: false, detail: `Worktree folder is not empty: ${destination}` };
    }
    const base = await resolveWorktreeBase(repository, options.baseRef);
    if (!base.ok) return { ok: false, detail: base.detail };
    const { subfolder, missing } = await projectSubfolder(repository, base);
    if (missing) return { ok: false, detail: missing };
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    // A commit, not the ref: Git would otherwise make the remote default
    // branch this branch's upstream, and a push would aim at main.
    const before = (await git(repository, ["rev-parse", "--verify", "--quiet", `refs/heads/${branch}`])).stdout.trim();
    const added = await addWorktree(root.stdout.trim(), ["--no-track", options.reuse ? "-B" : "-b", branch, destination, base.commit], destination, branch, options.stranger);
    // Git makes the branch before the folder; only the one this call made, still at its base, goes.
    if (!added.ok && !before) await git(repository, ["update-ref", "-d", `refs/heads/${branch}`, base.commit]);
    if (!added.ok && before && options.reuse && before !== base.commit) await git(repository, ["update-ref", `refs/heads/${branch}`, before, base.commit]);
    if (!added.ok) return { ok: false, detail: added.detail || "Could not create worktree." };
    if (options.upstream) await git(destination, ["branch", `--set-upstream-to=${options.upstream}`, branch]);
    const unfilled = await fillSubmodules(root.stdout.trim(), destination);
    const uncopied = options.stranger ? undefined : await copyIncludedFiles(root.stdout.trim(), destination);
    const notes = [base.note, unfilled, uncopied].filter(Boolean).join(" ");
    return { ok: true, detail: notes || `Created ${branch} from ${base.ref}.`, ...(notes ? { note: notes } : {}), path: destination, folder: path.join(destination, subfolder), branch, baseRef: base.ref };

  });
}

/**
 * Move a not-yet-used worktree's branch to a different base. Refused when the
 * branch holds anything of its own: uncommitted files, or commits no other
 * branch or remote has. `forward` also refuses to drop any commit the new base
 * lacks, for when nobody chose the move.
 */
export async function rebaseFreshWorktree(repository: string, worktree: string, branch: string, baseRef: GitRefName, { forward = false } = {}): Promise<WorktreeResult> {
  return inRepository(repository, async () => {

    // First, because it can wait for a remote, and the checks have to be true when the branch moves.
    const base = await resolveWorktreeBase(repository, baseRef);
    if (!base.ok) return { ok: false, detail: base.detail };
    const { missing } = await projectSubfolder(repository, base);
    if (missing) return { ok: false, detail: missing };
    const status = await git(worktree, FULL_STATUS);
    if (!status.ok) return { ok: false, detail: status.stderr || `Could not inspect ${worktree}.` };
    if (status.stdout.trim()) return { ok: false, detail: "The worktree has changes, so its base branch can no longer change." };
    // `reset` moves whatever is checked out, which is no longer this branch once someone picked another.
    const on = await git(worktree, ["symbolic-ref", "--short", "--quiet", "HEAD"]);
    if (!on.ok || on.stdout.trim() !== branch) return { ok: false, detail: `The worktree is not on ${branch} any more, so its base branch can no longer change.` };
    const own = await git(worktree, ["rev-list", "--count", "HEAD", "--not", `--exclude=${branch}`, "--branches", "--remotes"]);
    if (!own.ok || own.stdout.trim() !== "0") {
      return { ok: false, detail: "The worktree branch has its own commits, so its base branch can no longer change." };
    }
    if (forward && !(await git(worktree, ["merge-base", "--is-ancestor", "HEAD", base.commit])).ok) {
      return { ok: false, detail: `The worktree has commits that ${base.ref} does not, so it stays as it is.` };
    }
    const before = (await git(worktree, ["rev-parse", "HEAD"])).stdout.trim();
    const moved = await git(worktree, ["reset", "--keep", base.commit], process.env, FOLDER_WRITE_TIMEOUT);
    if (!moved.ok) return { ok: false, detail: moved.stderr || "Could not move the worktree to the new base." };
    const unmoved = await moveSubmodules(worktree);
    const unfilled = await fillSubmodules(await repositoryRoot(repository), worktree);
    const notes = [base.note, unmoved, unfilled].filter(Boolean).join(" ");
    return { ok: true, detail: notes || `${branch} now starts from ${base.ref}.`, ...(notes ? { note: notes } : {}), path: worktree, branch, baseRef: base.ref, moved: before !== base.commit };

  });
}

/** Default first, then branches by most recent commit. Reads local refs only; never fetches. */
export async function listWorktreeBases(repository: string): Promise<WorktreeBases> {
  return inRepository(repository, async () => {

    const names = await remotes(repository);
    const defaultRef = await defaultWorktreeBase(repository, names);
    const current = (await git(repository, ["branch", "--show-current"])).stdout.trim();
    const listed = await git(repository, [
      "for-each-ref", "--sort=-committerdate", "--count=80",
      "--format=%(refname)%00%(committerdate:iso-strict)%00%(symref)", "refs/heads", "refs/remotes",
    ]);
    const choices: WorktreeBaseChoice[] = [];
    for (const line of listed.ok ? listed.stdout.split("\n") : []) {
      const [full, committedAt, symref] = line.split("\0");
      if (!full || symref) continue;
      const remote = full.startsWith("refs/remotes/");
      const ref = full.replace(/^refs\/(heads|remotes)\//, "");
      if (remote && ref.endsWith("/HEAD")) continue;
      choices.push({ ref, kind: remote ? "remote" : "local", ...(committedAt ? { committedAt } : {}) });
    }
    return {
      defaultRef,
      ...(names.includes("origin") ? { remote: "origin" } : {}),
      ...(current ? { currentBranch: current } : {}),
      choices,
    };

  }, JSON.stringify(["listWorktreeBases"]));
}

/**
 * `git worktree add`, read by what it left behind. A failing post-checkout hook
 * makes Git exit with an error after a complete checkout, which is a usable
 * worktree; anything less is removed, so a retry starts clean.
 */
async function addWorktree(repository: string, args: string[], destination: string, branch: string, withoutHooks = false): Promise<{ ok: boolean; detail: string }> {
  const existed = fs.existsSync(destination);
  const added = await git(repository, [...(withoutHooks ? WITHOUT_HOOKS : []), "worktree", "add", ...args], process.env, FOLDER_WRITE_TIMEOUT);
  const detail = added.stderr || added.stdout;
  if (added.ok) return { ok: true, detail };
  if (!fs.existsSync(path.join(destination, ".git"))) return { ok: false, detail };
  const on = await git(destination, ["symbolic-ref", "--short", "--quiet", "HEAD"]);
  const complete = await git(destination, ["diff-index", "--cached", "--quiet", "HEAD", "--"]);
  if (on.ok && on.stdout.trim() === branch && complete.ok) return { ok: true, detail };
  if (!existed) await git(repository, ["worktree", "remove", "--force", destination], process.env, FOLDER_WRITE_TIMEOUT);
  return { ok: false, detail };
}

export interface RemoveWorktreeOptions {
  /** Where files Git ignores go. Without it, a worktree holding any that a build does not make again is kept. */
  trash?: MoveToTrash;
  /** Called once nothing in the folder keeps it, to end what still runs there. What it returns is a reason to keep the folder after all. */
  beforeRemove?: () => void | Promise<string | undefined>;
}

/** Remove only a clean Capsule-created worktree. Dirty work is deliberately retained. */
export async function removeWorktree(repository: string, destination: string, options: RemoveWorktreeOptions = {}): Promise<WorktreeResult> {
  return inRepository(repository, async () => {

    if (!fs.existsSync(destination)) return { ok: true, detail: "Worktree was already removed." };
    // An earlier try had Git let go of it, but part of the folder stayed. Without its .git, nothing in it can be read as a worktree.
    if (!fs.existsSync(path.join(destination, ".git")) && !(await isRegistered(repository, destination))) {
      return await clearLeftovers(destination, options.trash)
        ? { ok: true, detail: `Removed worktree ${destination}. What was left of its folder is in the Trash.` }
        : { ok: false, detail: `${partlyLeft(destination)} Move the folder to the Trash yourself.`, reason: partlyLeft(destination) };
    }
    const kept = (reason: string): WorktreeResult => ({ ok: false, detail: `The worktree was kept at ${destination}. ${reason}`, reason });
    const read = async () => {
      const state = await readRemovalState(repository, destination);
      return { local: state.local, keeps: state.keeps ?? (state.local.length && !options.trash ? `It holds files Git ignores, such as ${state.local[0]}.` : undefined) };
    };
    let state = await read();
    if (state.keeps) return kept(state.keeps);
    if (options.beforeRemove) {
      const running = await options.beforeRemove();
      if (running) return kept(running);
      // What was running there may have written something on its way out.
      state = await read();
      if (state.keeps) return kept(state.keeps);
    }
    return takeAway(repository, destination, state.local, options.trash, "Removed");

  });
}

/** Whether Git still counts the folder as one of the repository's worktrees. */
async function isRegistered(repository: string, destination: string): Promise<boolean> {
  const listed = await git(repository, ["worktree", "list", "--porcelain"]);
  if (!listed.ok) return true;
  const real = (folder: string) => { try { return fs.realpathSync(folder); } catch { return path.resolve(folder); } };
  const own = real(destination);
  return listed.stdout.split("\n").some((line) => line.startsWith("worktree ") && real(line.slice("worktree ".length)) === own);
}

/** A locked worktree is one Git will not remove. */
async function isLocked(destination: string): Promise<boolean> {
  const lock = await git(destination, ["rev-parse", "--git-path", "locked"]);
  return !lock.ok || fs.existsSync(path.resolve(destination, lock.stdout.trim()));
}

const partlyLeft = (destination: string) => `Git could not empty ${destination}, and only part of the worktree is left there.`;

/** What Git left of a folder it no longer counts as a worktree. It may hold something written since, so it is never deleted. */
async function clearLeftovers(destination: string, trash: MoveToTrash | undefined): Promise<boolean> {
  if (!fs.existsSync(destination)) return true;
  return trash ? trash(destination).then(() => !fs.existsSync(destination), () => false) : false;
}

/**
 * Removes the folder. Its local files leave first and come back if Git
 * refuses. `savedAt` names a complete copy, which lets Git remove a folder
 * with changes. Git drops its record of a worktree even when it could not empty
 * the folder, such as when a program was still writing there; the rest then
 * goes to the Trash, because nothing can be done with half a folder.
 */
async function takeAway(repository: string, destination: string, local: readonly string[], trash: MoveToTrash | undefined, verb: string, savedAt?: string): Promise<WorktreeResult> {
  const force = Boolean(savedAt);
  const submodules = (await presentSubmodules(destination)).length > 0;
  let held: Awaited<ReturnType<typeof collectLocalFiles>>;
  let alreadyInTrash = false;
  try { held = await collectLocalFiles(destination, local, force ? "Files from a set-aside conversation" : undefined); }
  catch (error) {
    const kept = `The worktree was kept at ${destination}.`;
    if (!trash || !diskIsFull(error)) return { ok: false, detail: `${kept} Its local files could not be moved: ${error instanceof Error ? error.message : String(error)}` };
    // Deleting is how a person makes room, so a full disk must not stop it. These cannot be put back, so ask first what Git would refuse.
    if (await isLocked(destination)) return { ok: false, detail: `${kept} It is locked in Git.` };
    const { moved, refused } = await trashOneByOne(destination, local, trash);
    if (refused !== undefined) return { ok: false, detail: `${kept} The disk is full, and ${refused} could not be moved to the Trash.${moved ? ` ${moved} of its local files ${moved === 1 ? "is" : "are"} there already.` : ""}` };
    alreadyInTrash = true;
  }
  const putBack = async () => { await held?.undo(); return alreadyInTrash ? " Its local files are in the Trash." : ""; };
  // Git never removes a worktree with submodules unless forced; the caller has already checked theirs.
  if (submodules && !force) {
    const dirty = await git(destination, FULL_STATUS);
    if (!dirty.ok || dirty.stdout) return { ok: false, detail: `The worktree changed while it was being removed, so it was kept at ${destination}.${await putBack()}` };
  }
  let putLinksBack: () => Promise<void>;
  try { putLinksBack = await cutLinks(destination); }
  catch (error) { return { ok: false, detail: `The worktree was kept at ${destination}. A link in it to another folder could not be taken out: ${error instanceof Error ? error.message : String(error)}${await putBack()}` }; }
  const removed = await git(repository, ["-c", "status.showUntrackedFiles=all", "worktree", "remove", ...(submodules || force ? ["--force"] : []), destination], process.env, FOLDER_WRITE_TIMEOUT);
  let done = `${verb} worktree ${destination}.`;
  if (!removed.ok) {
    const letGo = !(await isRegistered(repository, destination));
    if (!letGo || !(await clearLeftovers(destination, trash))) {
      await putLinksBack();
      const files = await putBack();
      const why = letGo ? partlyLeft(destination) : removed.stderr || "Could not remove worktree.";
      return { ok: false, detail: `${why}${savedAt ? ` A complete copy is saved at ${savedAt}.` : ""}${files}` };
    }
    done += " Git could not empty its folder, so what was left is in the Trash.";
  }
  if (alreadyInTrash) return { ok: true, detail: `${done} Its local files are in the Trash.`, localFiles: { count: local.length } };
  if (!held) return { ok: true, detail: done };
  const trashed = trash ? await trash(held.folder).then(() => true, () => false) : false;
  return { ok: true, detail: `${done} Its local files are ${trashed ? "in the Trash" : `at ${held.folder}`}.`, localFiles: { count: local.length, ...(trashed ? {} : { folder: held.folder }) } };
}

/**
 * Take a worktree off disk without losing its work: the folder as it stands,
 * untracked files included, is saved at `ref` (a hidden ref in the shared
 * repository), then the folder is removed. The branch stays. `restoreWorktree`
 * reverses it. Ignored files are not saved: those a build does not make again
 * go to the Trash. The snapshot descends from the
 * worktree's HEAD, so commits made on no branch stay reachable too.
 */
export async function setAsideWorktree(repository: string, destination: string, ref: string, options: Pick<RemoveWorktreeOptions, "trash"> = {}): Promise<WorktreeResult> {
  return inRepository(repository, async () => {
    if (!fs.existsSync(destination)) return { ok: true, detail: "Worktree was already removed." };
    // An earlier try saved everything and got only part of the folder off the disk.
    if (await hasCheckpoint(repository, ref) && !(await isRegistered(repository, destination))) {
      return await clearLeftovers(destination, options.trash)
        ? { ok: true, detail: `Saved and removed worktree ${destination}.` }
        : { ok: false, detail: `Only part of the worktree is left at ${destination}. A complete copy is saved at ${ref}. Move the folder to the Trash, then try again.` };
    }
    const unfinished = await unfinishedOperation(destination);
    if (unfinished) return { ok: false, detail: `The worktree was kept at ${destination}. ${unfinished}` };
    const local = await localFiles(destination);
    if (!local) return { ok: false, detail: `Could not inspect ${destination}.` };
    if (local.length && !options.trash) return { ok: false, detail: `The worktree holds files Git ignores, such as ${local[0]}, so it was kept at ${destination}.` };
    if (await hasCheckpoint(repository, ref)) await keepCheckpointSeparately(repository, ref);
    const saved = await captureCheckpoint(destination, ref);
    if (!saved.ok || !saved.revision) return { ok: false, detail: `Could not save the worktree before removing it: ${saved.detail}` };
    const root = await repositoryRoot(repository);
    const separate = await nestedRepositories(destination, saved.revision);
    const nested: string[] | undefined = separate && [];
    // A submodule with nothing of its own is fetched again on the way back.
    for (const name of separate ?? []) if (!(await isPlainSubmodule(root, destination, name))) nested!.push(name);
    if (!nested || nested.length) {
      await deleteCheckpointRef(repository, ref);
      return { ok: false, detail: nested ? `${nested[0]} is a separate Git repository whose work cannot be saved with this worktree, so it was kept at ${destination}.` : `Could not inspect ${destination}.` };
    }
    if (saved.revision.head) {
      const linked = await git(destination, ["commit-tree", saved.revision.tree, "-p", saved.revision.head, "-m", `capsule checkpoint ${ref}`],
        { ...process.env, ...CAPSULE_IDENTITY });
      if (!linked.ok || !(await git(repository, [...WITHOUT_HOOKS, "update-ref", ref, linked.stdout.trim()])).ok) return { ok: false, detail: "Could not save the worktree before removing it." };
    }
    // Something may still have been writing while the snapshot was taken.
    const now = await readWorktreeRevision(destination);
    if (now.tree !== saved.revision.tree || now.head !== saved.revision.head) return { ok: false, detail: `The worktree changed while it was being saved, so it was kept at ${destination}. Try again.` };
    const taken = await takeAway(repository, destination, local, options.trash, "Saved and removed", ref);
    const links = saved.revision.linkedFolders ?? [];
    return taken.ok && links.length ? { ...taken, detail: `${taken.detail} ${links.join(", ")} ${links.length === 1 ? "was a link to another folder" : "were links to other folders"}, which the saved copy does not hold. Make ${links.length === 1 ? "it" : "them"} again after restoring.` } : taken;
  });
}

/** Put a set-aside worktree back on its branch, with its saved files. Safe to repeat. No hook runs on a stranger's. */
export async function restoreWorktree(repository: string, destination: string, branch: string, ref: string, options: Pick<WorktreeOptions, "stranger"> = {}): Promise<WorktreeResult> {
  return inRepository(repository, async () => {
    const saved = await hasCheckpoint(repository, ref);
    const inPlace = fs.existsSync(destination) && fs.readdirSync(destination).length > 0;
    if (inPlace && !saved) return { ok: true, detail: "Worktree is already in place.", path: destination, branch };
    if (!saved) return { ok: false, detail: "The saved copy of this worktree no longer exists." };
    if (inPlace) {
      // An earlier attempt stopped before putting the files back. Finish it only where that replaces nothing.
      const [status, on] = [await git(destination, FULL_STATUS), await git(destination, ["symbolic-ref", "--short", "--quiet", "HEAD"])];
      if (!status.ok || status.stdout || on.stdout.trim() !== branch) {
        return { ok: false, detail: `${destination} already holds other work, so its saved files were not put back. They are kept at ${ref}.` };
      }
    } else {
      await git(repository, ["worktree", "prune"]);
      fs.mkdirSync(path.dirname(destination), { recursive: true });
      const added = await addWorktree(repository, [destination, branch], destination, branch, options.stranger);
      if (!added.ok) return { ok: false, detail: added.detail || "Could not recreate the worktree." };
      await fillSubmodules(await repositoryRoot(repository), destination);
    }
    const base = await git(repository, ["rev-parse", "--verify", "--quiet", `${ref}^1`]);
    const onBranch = !base.ok || (await git(destination, ["merge-base", "--is-ancestor", base.stdout.trim(), "HEAD"])).ok;
    const source = base.ok && onBranch ? await onCurrentBranch(destination, base.stdout.trim(), ref) : ref;
    if (!source) {
      const own = await keepCheckpointSeparately(repository, ref);
      return { ok: true, detail: `${branch} has newer commits that the saved files could not be combined with, so the worktree is back without them. They are kept at ${own}.`, path: destination, branch };
    }
    const restored = await restoreCheckpoint(destination, source);
    if (source !== ref) await deleteCheckpointRef(repository, source);
    if (!restored.ok) {
      // This folder was made a moment ago and holds nothing new. Left behind, a retry would take it for the finished restore.
      if (!inPlace) await git(repository, ["worktree", "remove", "--force", destination], process.env, FOLDER_WRITE_TIMEOUT);
      return { ok: false, detail: `The saved files could not be restored, and are still kept. Try again. ${restored.detail}` };
    }
    // Commits made on no branch are reachable only from the saved copy.
    if (!onBranch) return { ok: true, detail: `Restored worktree ${destination}. Commits that were on no branch are kept at ${await keepCheckpointSeparately(repository, ref)}.`, path: destination, branch };
    await deleteCheckpointRef(repository, ref);
    return { ok: true, detail: `Restored worktree ${destination}.`, path: destination, branch };
  });
}

/**
 * The saved copy, carried onto commits the branch gained while the worktree was
 * away. Restoring it unchanged would show those commits as undone. Returns the
 * ref to restore, or undefined when the two conflict.
 */
async function onCurrentBranch(worktree: string, base: string, ref: string): Promise<string | undefined> {
  const tip = await git(worktree, ["rev-parse", "HEAD"]);
  if (!tip.ok || tip.stdout.trim() === base) return ref;
  const merged = await git(worktree, ["merge-tree", "--write-tree", "--no-messages", `--merge-base=${base}`, "HEAD", ref]);
  if (!merged.ok) return undefined;
  const commit = await git(worktree, ["commit-tree", merged.stdout.trim(), "-m", "capsule worktree restore"],
    { ...process.env, ...CAPSULE_IDENTITY });
  const carried = `${ref}-carried`;
  return commit.ok && (await git(worktree, [...WITHOUT_HOOKS, "update-ref", carried, commit.stdout.trim()])).ok ? carried : undefined;
}
