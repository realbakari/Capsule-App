import { GIT_MISSING } from "./apple-git.js";
import { git, gitWaiting, inRepository, repositoryRoot, FOLDER_WRITE_TIMEOUT, WITHOUT_HOOKS, PATHS_FROM_INPUT } from "./git-process.js";
import fs from "node:fs";
import { lstat, unlink, realpath, readdir } from "node:fs/promises";
import path from "node:path";
import { parseUnifiedDiff, type GitChange, type GitCommitScope, type GitStatus } from "@capsule/shared";
import { hookFailure, readClientHooks, readTracking } from "./git-sync.js";
import { operationName, readGitOperation } from "./git-operation.js";
import { CANONICAL_PATCH_FLAGS, parsePorcelain, parseNumstat } from "./git-output.js";
import { readBoundedFile, readBoundedStart } from "./bounded-read.js";
import { decodeUtf16, withUtf16Text } from "./utf16-diff.js";
import { linkRefusal } from "./folder-links.js";
import { isPathContained } from "./contained-path.js";
import type { MoveToTrash } from "./worktree-removal.js";

export async function readGitStatus(workingDirectory?: string): Promise<GitStatus> {
  return inRepository(workingDirectory, async () => {

    if (!workingDirectory || !fs.existsSync(workingDirectory)) {
      return {
        available: false,
        ...(workingDirectory ? { folderMissing: true } : {}),
        isRepo: false,
        dirty: false,
        changed: 0,
        summary: "No working directory.",
        files: [],
        branches: [],
      };
    }
    const gitDir = path.join(workingDirectory, ".git");
    const inside = await git(workingDirectory, ["rev-parse", "--is-inside-work-tree", "--show-toplevel", "--show-prefix"]);
    const [insideLine, toplevel, prefix] = inside.stdout.split(/\r?\n/).map((line) => line.trim());
    if (insideLine !== "true" && !fs.existsSync(gitDir)) {
      return {
        available: inside.stderr !== GIT_MISSING,
        isRepo: false,
        dirty: false,
        changed: 0,
        summary: "Not a git repository.",
        files: [],
        branches: [],
      };
    }
    const branch =
      (await git(workingDirectory, ["branch", "--show-current"])).stdout.trim() ||
      (await git(workingDirectory, ["rev-parse", "--abbrev-ref", "HEAD"])).stdout.trim() ||
      "HEAD";
    const result = await git(workingDirectory, [...DISPLAY_READ, "status", "--porcelain=v1", "-z", "--untracked-files=all"]);
    if (!result.ok) throw new Error(await readFailure(workingDirectory, result.stderr, "Could not read Git status."));
    const porcelain = result.stdout;
    // Status names files from the repository root, which may be above the project folder.
    const files = await applyLineStats(toplevel || workingDirectory, parsePorcelain(porcelain));
    const added = sumStat(files, "added");
    const removed = sumStat(files, "removed");
    // for-each-ref reads only refs and config; ahead and behind walk one branch.
    const [{ branches, remoteBranches, checkedOutElsewhere, missingWorktrees, fork: _fork, ...tracking }, hooks, operation] = await Promise.all([
      readTracking(workingDirectory, branch === "HEAD" ? undefined : branch, insideLine === "true" ? toplevel : undefined),
      readClientHooks(workingDirectory),
      readGitOperation(workingDirectory),
    ]);
    return {
      available: true,
      isRepo: true,
      branch,
      dirty: files.length > 0,
      changed: files.length,
      summary: files.length > 0 ? `${branch} · ${files.length} changed` : `${branch} · clean`,
      files,
      ...(prefix ? { prefix } : {}),
      branches,
      ...tracking,
      ...(remoteBranches.length ? { remoteBranches } : {}),
      ...(Object.keys(checkedOutElsewhere).length ? { checkedOutElsewhere } : {}),
      ...(missingWorktrees && Object.keys(missingWorktrees).length ? { missingWorktrees } : {}),
      ...(hooks.length ? { hooks } : {}),
      ...(operation ? { operation } : {}),
      ...(added === undefined ? {} : { added }),
      ...(removed === undefined ? {} : { removed }),
    };

  }, JSON.stringify(["readGitStatus", workingDirectory]));
}

/*
 * Status and line counts compare only size, mode and whole-second mtime.
 * Git's default also checks ctime and inode, which cloud-synced folders
 * (iCloud's Desktop & Documents) change when they offload a file; Git then
 * re-reads every such file to hash it, each read waits on a download, and
 * the status of an untouched repository outlasts the timeout. These reads
 * never write the index (GIT_OPTIONAL_LOCKS=0), so nothing heals it.
 */
const DISPLAY_READ = ["-c", "core.checkStat=minimal"];

/** A file the system has offloaded to the cloud: reading it waits on a download that may never come. */
export function isOffloaded(info: { size: number; blocks: number; isFile(): boolean }, platform = process.platform): boolean {
  return platform === "darwin" && info.isFile() && info.size > 0 && info.blocks === 0;
}

/*
 * `git status --porcelain` says which files changed but not by how much.
 * A single `--numstat` covering both staged and unstaged work is one extra
 * process for the whole tree, rather than a diff per file.
 */
async function applyLineStats(workingDirectory: string, files: GitChange[]): Promise<GitChange[]> {
  if (files.length === 0) return files;
  const stats = new Map<string, { added: number; removed: number; }>();
  const hasHead = (await git(workingDirectory, ["rev-parse", "--verify", "HEAD"])).ok;
  // Counts are a summary: an offloaded file or a slow read leaves them out rather than failing the status.
  if (hasHead && !(await anyOffloaded(workingDirectory, files))) {
    const out = await git(workingDirectory, [...DISPLAY_READ, "diff-index", "-M", "--numstat", "-z", "--no-ext-diff", "--no-textconv", "HEAD", "--"], process.env, 10_000);
    const binary: string[] = [];
    for (const entry of out.ok ? parseNumstat(out.stdout) : []) {
      if (entry.added === undefined || entry.removed === undefined) binary.push(entry.path);
      else stats.set(entry.path, { added: entry.added, removed: entry.removed });
    }
    for (const [name, stat] of await utf16LineStats(workingDirectory, binary)) stats.set(name, stat);
  }
  const countFile = async (file: GitChange): Promise<GitChange> => {
    const stat = stats.get(file.path);
    if (stat) return { ...file, added: stat.added, removed: stat.removed };
    if (!hasHead || file.code.includes("?")) {
      try {
        const fullPath = path.join(workingDirectory, file.path);
        const info = await lstat(fullPath);
        if (info.isFile() && info.size <= 1_000_000 && !isOffloaded(info)) {
          const bytes = await readBoundedFile(fullPath, 1_000_000, workingDirectory);
          const content = decodeUtf16(bytes) ?? bytes.toString("utf8");
          if (content.includes("\0")) return file;
          const lineCount = content.length === 0 ? 0 : content.split("\n").length - (content.endsWith("\n") ? 1 : 0);
          return { ...file, added: lineCount, removed: 0 };
        }
      } catch {
        // ignore binary or unreadable file
      }
    }
    return file;
  };
  const counted: GitChange[] = [];
  // Bound open files and retained buffers on newly generated or very large trees.
  for (let offset = 0; offset < files.length; offset += 8) {
    counted.push(...await Promise.all(files.slice(offset, offset + 8).map(countFile)));
  }
  return counted;
}

/** Git counts no lines in a UTF-16 file. Only a file that starts like one is read for them. */
async function utf16LineStats(workingDirectory: string, names: string[]): Promise<Map<string, { added: number; removed: number }>> {
  const stats = new Map<string, { added: number; removed: number }>();
  const found: string[] = [];
  for (const name of names.slice(0, 200)) {
    const start = await readBoundedStart(path.join(workingDirectory, name), 2, workingDirectory).catch(() => undefined);
    if (start && decodeUtf16(start.bytes) !== undefined) found.push(name);
  }
  if (!found.length) return stats;
  const out = await git(workingDirectory, [...DISPLAY_READ, "--literal-pathspecs", "diff", "--no-ext-diff", "--no-textconv", "--no-renames", ...CANONICAL_PATCH_FLAGS, "HEAD", "--", ...found.slice(0, 50)], process.env, 10_000);
  for (const file of out.ok ? parseUnifiedDiff(await withUtf16Text(workingDirectory, out.stdout)) : []) if (file.converted) stats.set(file.path, { added: file.additions, removed: file.deletions });
  return stats;
}

export const OFFLOADED_DATABASE = "This repository's Git data is in iCloud and not downloaded to this Mac, so Git cannot read it. In Finder, Control-click the folder and choose Download Now.";

/*
 * Git reads the index, its packs and loose objects; an offloaded one waits on
 * an iCloud download. Loose objects are sampled, not walked: a few hundred
 * lstat calls answer the question without stalling on a large store.
 */
export async function gitDataOffloaded(workingDirectory: string): Promise<boolean> {
  if (await databaseOffloaded(workingDirectory)) return true;
  const located = await git(workingDirectory, ["rev-parse", "--git-common-dir"]);
  if (!located.ok) return false;
  const objects = path.join(path.resolve(workingDirectory, located.stdout.trim()), "objects");
  const folders = (await fs.promises.readdir(objects).catch(() => [] as string[])).filter((name) => /^[0-9a-f]{2}$/.test(name));
  let checked = 0;
  for (const folder of folders) {
    for (const name of await fs.promises.readdir(path.join(objects, folder)).catch(() => [] as string[])) {
      const info = await lstat(path.join(objects, folder, name)).catch(() => undefined);
      if (info && isOffloaded(info)) return true;
      if (++checked >= 300) return false;
    }
  }
  return false;
}

/** Why a read failed: an offloaded repository says how to bring it back rather than that Git timed out. */
export async function readFailure(workingDirectory: string, stderr: string, fallback: string): Promise<string> {
  return await databaseOffloaded(workingDirectory) ? OFFLOADED_DATABASE : stderr || fallback;
}

/* Status reads the index and whichever packs hold HEAD's trees; an offloaded one waits on a download. */
async function databaseOffloaded(workingDirectory: string): Promise<boolean> {
  const located = await git(workingDirectory, ["rev-parse", "--git-path", "index", "--git-common-dir"]);
  if (!located.ok) return false;
  const [index, common] = located.stdout.split(/\r?\n/).map((line) => path.resolve(workingDirectory, line.trim()));
  const packs = common ? path.join(common, "objects", "pack") : undefined;
  const names = packs ? await fs.promises.readdir(packs).catch(() => [] as string[]) : [];
  const candidates = [index, ...names.filter((name) => /\.(pack|idx)$/.test(name)).map((name) => path.join(packs!, name))];
  for (const file of candidates) {
    const info = file ? await lstat(file).catch(() => undefined) : undefined;
    if (info && isOffloaded(info)) return true;
  }
  return false;
}

async function anyOffloaded(workingDirectory: string, files: GitChange[]): Promise<boolean> {
  for (const file of files) {
    if (file.code.includes("?") || file.code.includes("D")) continue;
    const info = await lstat(path.join(workingDirectory, file.path)).catch(() => undefined);
    if (info && isOffloaded(info)) return true;
  }
  return false;
}

function sumStat(files: GitChange[], key: "added" | "removed"): number | undefined {
  const counted = files.filter((file) => typeof file[key] === "number");
  if (counted.length === 0) return undefined;
  return counted.reduce((total, file) => total + (file[key] ?? 0), 0);
}

/**
 * A checkout given minutes, since one stopped part-way leaves the folder half
 * written. The project's post-checkout hook runs after Git has finished, so
 * its failure does not undo the switch and is not reported as one.
 */
async function switchBranch(cwd: string, args: string[], target: string): Promise<{ ok: boolean; note: string; stdout: string; stderr: string }> {
  const on = async () => (await git(cwd, ["symbolic-ref", "--short", "--quiet", "HEAD"])).stdout.trim();
  const before = await on();
  const result = await git(cwd, args, process.env, FOLDER_WRITE_TIMEOUT);
  const onlyHook = !result.ok && before !== target && await on() === target;
  return { ok: result.ok || onlyHook, note: onlyHook ? " The project's post-checkout hook reported an error." : "", stdout: result.stdout, stderr: result.stderr };
}

export async function checkoutBranch(workingDirectory: string, branch: string): Promise<{ ok: boolean; detail: string; }> {
  return inRepository(workingDirectory, async () => {

    const name = branch.trim();
    if (!name || name.startsWith("-")) return { ok: false, detail: "Choose a valid branch name." };
    const local = await git(workingDirectory, ["show-ref", "--verify", "--quiet", `refs/heads/${name}`]);
    const remote = !local.ok && (await git(workingDirectory, ["show-ref", "--verify", "--quiet", `refs/remotes/${name}`])).ok;
    // A branch deleted since the menu loaded must fail, never become a
    // same-named path checkout that silently discards working-tree edits.
    // A remote branch becomes a local one that tracks it.
    const target = remote ? name.slice(name.indexOf("/") + 1) : name;
    const result = await switchBranch(workingDirectory, remote ? ["checkout", "--track", name, "--"] : ["checkout", name, "--"], target);
    if (result.ok) return { ok: true, detail: `Checked out ${target}.${result.note}` };
    return { ok: false, detail: checkoutFailure(name, result.stderr || result.stdout) };

  });
}

/** Git's answer, or a sentence for the refusal a branch picker meets most. */
export function checkoutFailure(branch: string, output: string): string {
  const elsewhere = output.match(/(?:is already (?:used by worktree|checked out) at) '([^']+)'/);
  if (elsewhere && !fs.existsSync(elsewhere[1]!)) return `Git has ${branch} open in the worktree at ${elsewhere[1]}, but that folder no longer exists. If it is on a drive that is not connected, connect it. If it was deleted, run “git worktree prune” in a terminal, then try again.`;
  if (elsewhere) return `${branch} is checked out in another worktree, at ${elsewhere[1]}. Open that folder to work on it, or pick another branch.`;
  return output.trim() || "Checkout failed.";
}

/*
 * Every path below comes from status or a diff, which name files from the
 * repository root. A project can be a folder inside a repository, so these
 * commands run at the root: from the project folder, `README.md` would mean
 * the project's own README, not the one Review showed.
 */
export async function stageFile(workingDirectory: string, relative: string): Promise<{ ok: boolean; detail: string; }> {
  return inRepository(workingDirectory, async () => {

    const root = await repositoryRoot(workingDirectory);
    const result = await git(root, ["--literal-pathspecs", "add", "--", relative]);
    if (result.ok) return { ok: true, detail: `Staged ${relative}.` };
    return { ok: false, detail: result.stderr || "Stage failed." };

  });
}

/** Takes one file out of the next commit. What is on disk stays as it is. */
export async function unstageFile(workingDirectory: string, relative: string): Promise<{ ok: boolean; detail: string; }> {
  return inRepository(workingDirectory, async () => {

    const root = await repositoryRoot(workingDirectory);
    const hasHead = (await git(root, ["rev-parse", "--verify", "--quiet", "HEAD"])).ok;
    const original = hasHead ? await renamedFrom(root, relative) : undefined;
    const result = await git(root, ["--literal-pathspecs", ...(hasHead ? ["reset", "-q", "HEAD"] : ["rm", "-r", "-q", "--cached"]), "--", relative, ...(original ? [original] : [])]);
    return result.ok ? { ok: true, detail: `Unstaged ${relative}.` } : { ok: false, detail: result.stderr || "Unstage failed." };

  });
}

/** Puts one file back to the last commit, staged edits included, or deletes it when it is new. */
export async function discardFile(workingDirectory: string, relative: string, options: { trash?: MoveToTrash } = {}): Promise<{ ok: boolean; detail: string; }> {
  return inRepository(workingDirectory, async () => {

    const root = await repositoryRoot(workingDirectory);
    const run = (...args: string[]) => git(root, [...WITHOUT_HOOKS, "--literal-pathspecs", ...args]);
    const name = relative.replace(/\/$/, "");
    if ((await run("ls-files", "-s", "--", name)).stdout.startsWith("160000 ") || (await run("ls-tree", "HEAD", "--", name)).stdout.startsWith("160000 ")) {
      return { ok: false, detail: `${name} is a submodule, a separate Git repository. Discard its changes inside that folder, or run “git submodule update ${name}” in a terminal to return it to the recorded commit.` };
    }
    if (await lstat(path.join(root, name, ".git")).then(() => true, () => false)) {
      return { ok: false, detail: `${name} is a separate Git repository, so Capsule does not delete it. Remove the folder yourself if you no longer need it.` };
    }
    const linked = await linkRefusal(root, [name]);
    if (linked) return { ok: false, detail: linked };
    const untracked = await run("ls-files", "--others", "--exclude-standard", "-z", "--", relative);
    // `git rm --cached` leaves a committed file looking new: it is restored, not deleted.
    const committed = (await run("cat-file", "-e", `HEAD:${relative}`)).ok;
    if (!committed && untracked.ok && untracked.stdout.split("\0").includes(relative)) {
      const target = path.join(root, relative);
      const parent = await realpath(path.dirname(target));
      const top = await realpath(root);
      const actual = path.join(parent, path.basename(target));
      if (actual === top || !isPathContained(top, actual)) return { ok: false, detail: "Discard failed." };
      if (!options.trash) { await unlink(target); return { ok: true, detail: `Removed ${relative}.` }; }
      return await toTrash(target, options.trash) ? { ok: true, detail: `Moved ${relative} to the Trash.` } : { ok: false, detail: `${relative} could not be moved to the Trash, so it was left in place.` };
    }
    if (!(await run("rev-parse", "--verify", "--quiet", "HEAD")).ok) {
      // Nothing is committed yet, so a staged file has no earlier version to return to.
      return { ok: false, detail: `${relative} has never been committed. Unstage it instead.` };
    }
    // Bringing the file back would clear a folder made in its place, ignored files included.
    if (await readdir(path.join(root, relative)).then((names) => names.length > 0, () => false)) {
      return { ok: false, detail: `${relative} is a folder now. Move or delete the folder first, then discard.` };
    }
    const original = await renamedFrom(root, relative);
    // Staged but never committed: restoring deletes it, so its only copy goes to the Trash first.
    const onlyCopy = !committed && options.trash && await lstat(path.join(root, relative)).then((stat) => !stat.isDirectory(), () => false);
    if (onlyCopy && !(await toTrash(path.join(root, relative), options.trash!))) {
      return { ok: false, detail: `${relative} could not be moved to the Trash, so it was left in place.` };
    }
    if (original) {
      // A file written again under the old name is newer work: put back only its index entry.
      const recreated = Boolean(await linkRefusal(root, [original])) || await lstat(path.join(root, original)).then(() => true, () => false);
      const restored = await run("restore", "--staged", ...(recreated ? [] : ["--worktree"]), "--source=HEAD", "--", original);
      if (!restored.ok) return { ok: false, detail: restored.stderr || "Discard failed." };
    }
    const restored = await run("restore", "--staged", "--worktree", "--source=HEAD", "--", relative);
    if (restored.ok) return { ok: true, detail: `Restored ${relative}.` };
    return { ok: false, detail: restored.stderr || "Discard failed." };

  });
}

const toTrash = (file: string, trash: MoveToTrash) => trash(file).then(() => true, () => false);

/** The committed name of a file whose rename is staged. */
async function renamedFrom(root: string, relative: string): Promise<string | undefined> {
  const listing = await git(root, ["diff", "--cached", "--find-renames", "--name-status", "--diff-filter=R", "-z", "HEAD"]);
  const fields = listing.ok ? listing.stdout.split("\0") : [];
  for (let at = 0; at + 2 < fields.length; at += 3) if (fields[at + 2] === relative) return fields[at + 1];
  return undefined;
}

/** A commit runs hooks that can take minutes; thirty seconds stopped real ones. */
export const COMMIT_TIMEOUT = 10 * 60_000;

/**
 * Options that keep every line of a message where the repository asks Git to
 * strip comments (`commit.cleanup=strip`). A line that starts with “#” is one to
 * Git, though the person wrote it. Another character marks comments for that
 * commit alone: Git still strips the ones a hook adds after asking it which.
 */
async function keepingEveryLine(cwd: string, message: string): Promise<string[]> {
  if ((await git(cwd, ["config", "--get", "commit.cleanup"])).stdout.trim() !== "strip") return [];
  const set = (await git(cwd, ["config", "--get-regexp", "^core\\.comment(char|string)$"])).stdout.trim().split("\n").at(-1)!;
  const mark = set.slice(set.indexOf(" ") + 1).trim() || "#";
  const lines = message.split(/\r?\n/);
  const starts = (text: string) => lines.some((line) => line.startsWith(text));
  // “auto” already picks a character the message does not use.
  if (mark === "auto" || !starts(mark)) return [];
  const free = [..."#;@!$%^&|:"].find((character) => !starts(character));
  return free ? ["-c", `core.commentChar=${free}`] : ["-c", "commit.cleanup=whitespace"];
}

/**
 * Commits what the caller chose and nothing else. `staged` takes the index
 * exactly as Review left it. `paths` takes every change to those files,
 * untracked ones included, with `git commit --only` semantics: anything else
 * already staged stays staged and out of this commit.
 */
export async function commitChanges(
  workingDirectory: string,
  message: string,
  scope: GitCommitScope,
  options: { timeout?: number; } = {},
): Promise<{ ok: boolean; detail: string; }> {
  return inRepository(workingDirectory, async () => {

    const text = message.trim();
    if (!text) return { ok: false, detail: "Commit message is empty." };
    const timeout = options.timeout ?? COMMIT_TIMEOUT;
    const hooks = await readClientHooks(workingDirectory);
    const hook = hooks.find((name) => name !== "pre-push");
    const wording = await keepingEveryLine(workingDirectory, text);
    if (!("paths" in scope)) {
      const staged = await git(workingDirectory, ["diff", "--cached", "--quiet"]);
      if (staged.ok) return { ok: false, detail: "Nothing is staged. Choose the files to commit." };
      if (staged.exitCode !== 1) return { ok: false, detail: staged.stderr || "Could not read what is staged." };
      const head = await headCommit(workingDirectory);
      const result = await gitWaiting(workingDirectory, [...wording, "commit", "-m", text], { timeout });
      if (result.cancelled) return cancelledCommit(head !== await headCommit(workingDirectory));
      if (result.ok) return { ok: true, detail: result.stdout.trim() || "Committed." };
      return { ok: false, detail: commitFailure(result, hook) };
    }
    const paths = [...new Set(scope.paths.filter((item) => item.trim()))];
    if (paths.length === 0) return { ok: false, detail: "Choose at least one file to commit." };
    const operation = await readGitOperation(workingDirectory);
    if (operation) return { ok: false, detail: `A ${operationName(operation)} is in progress. Continue or abort it before you commit.` };
    const root = await repositoryRoot(workingDirectory);
    const alreadyStaged = await stagedEntries(root);
    const named = (command: string[], names: string[]) => git(root, ["--literal-pathspecs", ...command, ...PATHS_FROM_INPUT], process.env, FOLDER_WRITE_TIMEOUT, names.join("\0"));
    const added = await named(["add", "-A"], paths);
    if (!added.ok) return { ok: false, detail: added.stderr || "Stage failed; nothing committed." };
    const head = await headCommit(root);
    const result = await gitWaiting(root, ["--literal-pathspecs", ...wording, "commit", "--only", "-m", text, ...PATHS_FROM_INPUT], { timeout, input: paths.join("\0") });
    const landed = result.cancelled && head !== await headCommit(root);
    if (result.ok || landed) {
      // --only runs hooks on a temporary index; a hook's own `git add` reached the commit but not the real index.
      await named(["reset", "-q", "HEAD"], paths);
      return landed ? cancelledCommit(true) : { ok: true, detail: result.stdout.trim() || "Committed." };
    }
    // Leave the index as it was, so a retry after fixing what a hook flagged takes the fix too.
    const unstage = paths.filter((item) => !alreadyStaged.has(item));
    if (unstage.length) await named(["reset", "-q"], unstage);
    // `add -A` took later edits to files that were partly staged, so what was staged of them goes back.
    const restage = [...alreadyStaged].filter(([name, entry]) => entry && paths.some((item) => name === item || name.startsWith(`${item.replace(/\/$/, "")}/`)));
    if (restage.length) await git(root, ["update-index", "-z", "--index-info"], process.env, FOLDER_WRITE_TIMEOUT, restage.map(([name, entry]) => `${entry}\t${name}\0`).join(""));
    if (result.cancelled) return cancelledCommit(false);
    return { ok: false, detail: commitFailure(result, hook) };

  });
}

/** What is staged, as `update-index --index-info` takes it back. A path in conflict has no single entry. */
async function stagedEntries(root: string): Promise<Map<string, string | undefined>> {
  const listed = await git(root, ["diff", "--cached", "--raw", "--no-renames", "--no-abbrev", "-z"]);
  const fields = listed.stdout.split("\0");
  const entries = new Map<string, string | undefined>();
  for (let at = 0; at + 1 < fields.length; at += 2) {
    const [, mode, , object, status] = fields[at]!.split(" ");
    const name = fields[at + 1]!;
    entries.set(name, status === "U" || (entries.has(name) && !entries.get(name)) ? undefined : `${mode} ${object}`);
  }
  return entries;
}

const headCommit = async (cwd: string) => (await git(cwd, ["rev-parse", "--verify", "--quiet", "HEAD"])).stdout.trim();

/** A hook after the commit can be what was stopped, and then the commit is there. */
function cancelledCommit(landed: boolean): { ok: boolean; detail: string } {
  return landed ? { ok: true, detail: "Committed. The hook that runs after a commit was stopped." }
    : { ok: false, detail: "Commit cancelled. Nothing was committed, and your changes are still here." };
}

function commitFailure(result: { stdout: string; stderr: string; }, hook: string | undefined): string {
  const output = `${result.stderr}\n${result.stdout}`.trim();
  return hookFailure(output, hook, "commit") ?? (output || "Commit failed.");
}

export async function createBranch(workingDirectory: string, branch: string): Promise<{ ok: boolean; detail: string; }> {
  return inRepository(workingDirectory, async () => {

    const name = branch.trim();
    if (!name || name.startsWith("-")) return { ok: false, detail: "Choose a valid branch name." };
    const result = await switchBranch(workingDirectory, ["checkout", "-b", name], name);
    if (result.ok) return { ok: true, detail: `Created ${name}.${result.note}` };
    return { ok: false, detail: result.stderr || "Could not create branch." };

  });
}

export async function initializeRepository(workingDirectory: string): Promise<{ ok: boolean; detail: string; }> {
  return inRepository(workingDirectory, async () => {

    if (!workingDirectory || !fs.existsSync(workingDirectory)) {
      return { ok: false, detail: "Choose a project folder first." };
    }
    const existing = await git(workingDirectory, ["rev-parse", "--is-inside-work-tree"]);
    if (existing.ok && existing.stdout.trim() === "true") {
      return { ok: true, detail: "Git is already initialized." };
    }
    const result = await git(workingDirectory, ["init"]);
    if (result.ok) return { ok: true, detail: result.stdout.trim() || "Initialized Git." };
    return { ok: false, detail: result.stderr || "Could not initialize Git." };

  });
}
