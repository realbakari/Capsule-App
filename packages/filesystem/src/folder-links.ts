import fs from "node:fs/promises";
import path from "node:path";
import { git } from "./git-process.js";

/**
 * Links to folders that Git takes for plain folders.
 *
 * A Windows junction is one: Git reads and writes straight through it, so the
 * files behind it look like the project's own although they live elsewhere,
 * even outside the project. Node does tell a junction from a folder. Links Git
 * knows as links need none of this, because Git never lists a file behind one.
 */
export const folderLinks = {
  /** Whether Git here can take a link for a folder. */
  missed: process.platform === "win32",
  isLink: (file: string): Promise<boolean> => fs.lstat(file).then((stat) => stat.isSymbolicLink(), () => false),
};

/** The links that any of `names` lies behind, the first on each way. All are paths from `root`. */
export async function linksOnTheWay(root: string, names: Iterable<string>): Promise<string[]> {
  if (!folderLinks.missed) return [];
  const known = new Map<string, Promise<boolean>>();
  const found = new Set<string>();
  for (const name of names) {
    for (let end = name.indexOf("/"); end > 0; end = name.indexOf("/", end + 1)) {
      const folder = name.slice(0, end);
      let link = known.get(folder);
      if (!link) known.set(folder, link = folderLinks.isLink(path.join(root, folder)));
      if (!(await link)) continue;
      found.add(folder);
      break;
    }
  }
  return [...found];
}

/** The links in the folder that Git would read the files of, from `cwd`. */
export async function linksGitWouldFollow(cwd: string, timeout?: number): Promise<string[]> {
  if (!folderLinks.missed) return [];
  const listed = await git(cwd, ["ls-files", "--cached", "--others", "--exclude-standard", "-z", "--", "."], process.env, timeout);
  if (!listed.ok) throw new Error(listed.stderr || "Could not read the folder's files.");
  return linksOnTheWay(cwd, listed.stdout.split("\0"));
}

/** Why a change to `names` is refused, when it would go through a link. */
export async function linkRefusal(root: string, names: Iterable<string>): Promise<string | undefined> {
  const [link] = await linksOnTheWay(root, names);
  return link && `${link} is a link to another folder, so Capsule does not change the files behind it. Change them where they are.`;
}

/**
 * Takes the links out of a folder about to be removed, because some versions
 * of Git empty the folder a junction leads to. Links Git tracks stay, as Git
 * would call their absence a change. The answer puts them back.
 */
export async function cutLinks(folder: string): Promise<() => Promise<void>> {
  const cut: Array<{ file: string; target: string }> = [];
  const undo = async () => {
    // The folder one was in can be gone, when Git stopped part-way.
    for (const { file, target } of cut.splice(0)) await fs.symlink(target, file, path.isAbsolute(target) ? "junction" : "dir").catch(() => undefined);
  };
  if (!folderLinks.missed) return undo;
  const listed = await git(folder, ["ls-files", "-s", "-z"]);
  if (!listed.ok) throw new Error(listed.stderr || "Could not read the folder's files.");
  const tracked = new Set(listed.stdout.split("\0").filter((row) => row.startsWith("120000 ")).map((row) => path.join(folder, row.slice(row.indexOf("\t") + 1))));
  const walk = async (dir: string): Promise<void> => {
    for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
      const file = path.join(dir, entry.name);
      if (entry.isDirectory()) await walk(file);
      else if (entry.isSymbolicLink() && !tracked.has(file)) {
        const target = await fs.readlink(file);
        await fs.unlink(file);
        cut.push({ file, target });
      }
    }
  };
  try { await walk(folder); } catch (error) { await undo(); throw error; }
  return undo;
}
