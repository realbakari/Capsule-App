import fs from "node:fs";
import path from "node:path";
import { git } from "./git-process.js";

/** Names, in the project's checkout, the files Git ignores that a new worktree needs, such as `.env.local`. Written like `.gitignore`. */
const INCLUDE_FILE = ".worktreeinclude";
const MOST_FILES = 2_000;

/** Something of the branch is where a folder would go: a file, or a link that leads somewhere else. */
function blocked(worktree: string, file: string): boolean {
  const folders = file.split("/").slice(0, -1);
  return folders.some((_, index) => {
    try { return !fs.lstatSync(path.join(worktree, ...folders.slice(0, index + 1))).isDirectory(); }
    catch (error) { return (error as NodeJS.ErrnoException).code !== "ENOENT"; }
  });
}

/**
 * Copy those files into a worktree that was just made. Only what the worktree
 * itself ignores is copied, so nothing private can end up in a commit there,
 * and a file that is already there stays. Returns what the person should know.
 */
export async function copyIncludedFiles(root: string, worktree: string): Promise<string | undefined> {
  if (!fs.existsSync(path.join(root, INCLUDE_FILE))) return undefined;
  const listed = await git(root, ["ls-files", "--others", "--ignored", `--exclude-from=${INCLUDE_FILE}`, "-z"]);
  if (!listed.ok) return `Could not read ${INCLUDE_FILE}, so none of its files were copied.`;
  const named = listed.stdout.split("\0").filter((file) => file && !blocked(worktree, file));
  const ignored = named.length ? await git(worktree, ["check-ignore", "-z", "--stdin"], undefined, undefined, `${named.join("\0")}\0`) : undefined;
  // 1 is Git's answer when it ignores none of them.
  if (ignored && !ignored.ok && ignored.exitCode !== 1) return `Git could not check the files ${INCLUDE_FILE} names, so some were not copied.`;
  const files = (ignored?.stdout ?? "").split("\0").filter(Boolean);
  let failed = 0;
  for (const file of files.slice(0, MOST_FILES)) {
    const [from, to] = [path.join(root, file), path.join(worktree, file)];
    try {
      if (!fs.lstatSync(from).isFile()) continue;
      fs.mkdirSync(path.dirname(to), { recursive: true });
      await fs.promises.copyFile(from, to, fs.constants.COPYFILE_EXCL | fs.constants.COPYFILE_FICLONE);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") failed++;
    }
  }
  if (files.length > MOST_FILES) return `${INCLUDE_FILE} names more than ${MOST_FILES.toLocaleString("en-US")} files, so only the first were copied.`;
  return failed ? `Could not copy ${failed} of the files ${INCLUDE_FILE} names.` : undefined;
}
