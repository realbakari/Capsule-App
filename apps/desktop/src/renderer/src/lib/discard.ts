/**
 * What discarding one file asks, from Git's two-letter status for it. A file
 * Git has never stored cannot come back, so that is said outright.
 */
export function discardWording(path: string, code: string | undefined): { title: string; detail: string; confirmLabel: string } {
  if (code?.includes("?")) {
    return {
      title: `Delete “${path}”?`,
      detail: "Git is not tracking this file, so discarding it deletes it permanently. This cannot be undone.",
      confirmLabel: "Discard and delete",
    };
  }
  // Added but never committed: there is no earlier version, staged or not.
  if (code?.startsWith("A")) {
    return {
      title: `Delete “${path}”?`,
      detail: "This file has never been committed, so discarding it deletes the file and its staged copy permanently. This cannot be undone.",
      confirmLabel: "Discard and delete",
    };
  }
  const detail = code
    ? "The file goes back to its last commit. Staged edits are removed too. This cannot be undone."
    : "The file goes back to its last commit, and staged edits are removed too. A file Git is not tracking is deleted permanently. This cannot be undone.";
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
