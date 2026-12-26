/**
 * What discarding one file asks, from Git's two-letter status for it. A file
 * Git has never stored goes to the Trash, the only place left to get it back.
 */
export function discardWording(path: string, code: string | undefined): { title: string; detail: string; confirmLabel: string } {
  if (code?.includes("?")) {
    return {
      title: `Delete “${path}”?`,
      detail: "Git has no copy of this file. Capsule moves it to the Trash, so you can still put it back.",
      confirmLabel: "Move to Trash",
    };
  }
  // Added but never committed: there is no earlier version, staged or not. A conflicted file (AA, AU) is in the last commit.
  if (code?.startsWith("A") && code !== "AA" && code !== "AU") {
    return {
      title: `Delete “${path}”?`,
      detail: "This file has never been committed. Capsule moves it to the Trash and removes its staged copy.",
      confirmLabel: "Move to Trash",
    };
  }
  const detail = code
    ? "The file goes back to its last commit. Staged edits are removed too. This cannot be undone."
    : "The file goes back to its last commit, and staged edits are removed too. This cannot be undone. A file Git has no copy of moves to the Trash instead.";
  return { title: `Discard changes to “${path}”?`, detail, confirmLabel: "Discard" };
}

/**
 * The changed files a path from a turn can mean. A turn reports paths from the
 * thread's folder and Git from the repository's root, so in a project that is
 * a subfolder one name can fit several files; the caller must not guess.
 */
export function changedFiles(files: readonly { path: string }[], path: string): string[] {
  const name = path.replaceAll("\\", "/").replace(/^\.\//, "");
  return files.map((file) => file.path).filter((file) => file === name || file.endsWith(`/${name}`));
}
