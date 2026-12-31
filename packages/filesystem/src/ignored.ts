import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { appleGit } from "./apple-git.js";
import { git } from "./git-process.js";
import { assertGitAllowed, gitHeld } from "./git-trust.js";
import { FILE_INDEX_TTL_MS, UNINDEXED_DIRECTORIES } from "./file-index.js";

/*
 * Which entries of a folder listing the project ignores, so the Files tree can
 * dim them instead of hiding them.
 *
 * The tree polls every few seconds, and the same folder lists the same names
 * each time, so an answer is kept for as long as the file index keeps its own.
 * A new name changes the key and is asked about straight away.
 */

const TIMEOUT_MS = 5_000;
const cache = new Map<string, { ignored: ReadonlySet<string>; at: number }>();

async function checkIgnore(root: string, paths: readonly string[]): Promise<Set<string> | undefined> {
  if (await appleGit.missing() || await gitHeld(root)) return undefined;
  return new Promise((resolve) => {
    const child = execFile(
      "git",
      ["check-ignore", "--stdin", "-z"],
      { cwd: root, encoding: "utf8", timeout: TIMEOUT_MS, maxBuffer: 4 * 1024 * 1024, env: { ...process.env, GIT_OPTIONAL_LOCKS: "0" } },
      (error, stdout) => {
        // 1 means none of them is ignored; anything else is "not a repository" or a failure.
        const code = (error as { code?: unknown } | null)?.code;
        if (error && code !== 1) return resolve(undefined);
        resolve(new Set(stdout.split("\0").filter(Boolean)));
      },
    );
    // Outside a repository Git exits without reading, sometimes before this is written. The callback above has the answer.
    child.stdin?.on("error", () => undefined);
    child.stdin?.end(paths.join("\0"));
  });
}

/** Paths (relative to `root`) that are ignored. Outside a repository, the well-known build folders. */
export async function ignoredPaths(root: string, paths: readonly string[], now = Date.now()): Promise<ReadonlySet<string>> {
  if (paths.length === 0) return new Set();
  const key = `${root}\0${paths.join("\0")}`;
  const cached = cache.get(key);
  if (cached && now - cached.at < FILE_INDEX_TTL_MS) return cached.ignored;
  const fromGit = await checkIgnore(root, paths);
  const ignored = fromGit ?? new Set(paths.filter((item) => UNINDEXED_DIRECTORIES.has(item.slice(item.lastIndexOf("/") + 1))));
  if (cache.size > 500) cache.clear();
  cache.set(key, { ignored, at: now });
  return ignored;
}

/** Paths ignored under the rules on disk now, whether or not Git tracks them. Throws when Git cannot say. */
export async function checkIgnored(root: string, paths: readonly string[], env: NodeJS.ProcessEnv = process.env): Promise<string[]> {
  if (paths.length === 0) return [];
  await assertGitAllowed(root);
  return new Promise((resolve, reject) => {
    const child = execFile("git", ["check-ignore", "--no-index", "--stdin", "-z"],
      { cwd: root, encoding: "utf8", timeout: 30_000, maxBuffer: 64 * 1024 * 1024, env: { ...env, GIT_OPTIONAL_LOCKS: "0" } },
      (error, stdout, stderr) => {
        // 1 means none of them is ignored.
        if (error && error.code !== 1) return reject(new Error(stderr.trim() || "Could not read the ignore rules."));
        resolve(stdout.split("\0").filter(Boolean));
      });
    // A child that exits early reports through the callback, not as an unhandled pipe error.
    child.stdin?.on("error", () => undefined);
    child.stdin?.end(paths.join("\0"));
  });
}

/** The same question under the .gitignore files a tree holds, written to a scratch folder for Git to read. */
export async function ignoredByTree(root: string, tree: string, paths: readonly string[]): Promise<string[]> {
  if (paths.length === 0) return [];
  const [listing, gitDir] = await Promise.all([
    git(root, ["ls-tree", "-r", "-z", "--name-only", "--full-tree", tree]),
    git(root, ["rev-parse", "--absolute-git-dir"]),
  ]);
  if (!listing.ok || !gitDir.ok) throw new Error(listing.stderr || gitDir.stderr || "Could not read the ignore rules.");
  const scratch = await fs.mkdtemp(path.join(tmpdir(), "capsule-ignore-rules-"));
  try {
    for (const name of listing.stdout.split("\0")) {
      if (name !== ".gitignore" && !name.endsWith("/.gitignore")) continue;
      const rules = await git(root, ["cat-file", "blob", `${tree}:${name}`]);
      if (!rules.ok) throw new Error(rules.stderr || "Could not read the ignore rules.");
      await fs.mkdir(path.dirname(path.join(scratch, name)), { recursive: true });
      await fs.writeFile(path.join(scratch, name), rules.stdout);
    }
    return await checkIgnored(scratch, paths, { ...process.env, GIT_DIR: gitDir.stdout.trim(), GIT_WORK_TREE: scratch });
  } finally {
    await fs.rm(scratch, { recursive: true, force: true }).catch(() => undefined);
  }
}
