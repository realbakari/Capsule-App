/** What deleting a worktree conversation does to its folder, read before asking. */
export interface WorktreeRemoval {
  path: string;
  /** Why the folder stays. Absent, it is removed. */
  keeps?: string;
  /** Changed and new files Git would commit, the first few by name. */
  uncommitted: string[];
  uncommittedCount: number;
  /** Ignored files that may exist nowhere else, such as `.env`. They go to the Trash with the folder. */
  localFiles: string[];
  localCount: number;
  /** Ignored folders a build or install makes again. They are deleted. */
  rebuilt: string[];
  /** Terminals in the folder with a program running. */
  busyTerminals?: number;
}

/** What became of a deleted conversation's worktree. */
export interface SessionDeletion {
  /** The folder is still on disk, and why. */
  kept?: { path: string; reason: string };
  /** Ignored files were moved to the Trash, or to this folder when the Trash refused them. */
  localFiles?: { count: number; folder?: string };
}

const list = (names: readonly string[], total: number) => {
  const shown = names.slice(0, 3);
  const more = total - shown.length;
  if (more > 0) return `${shown.join(", ")} and ${more} more`;
  return shown.length > 1 ? `${shown.slice(0, -1).join(", ")} and ${shown.at(-1)}` : shown[0] ?? "";
};

/** What the delete question says about the folder: what stays, what can be got back, what is gone. */
export function worktreeRemovalSentences(removal: WorktreeRemoval | undefined): string[] {
  if (!removal) return [];
  const busy = removal.busyTerminals ? [`${removal.busyTerminals === 1 ? "A program is" : `Programs are`} still running in ${removal.busyTerminals === 1 ? "its terminal" : `${removal.busyTerminals} of its terminals`} and will be stopped.`] : [];
  if (removal.keeps) {
    const files = removal.uncommittedCount ? ` (${list(removal.uncommitted, removal.uncommittedCount)})` : "";
    return [`Its folder stays at ${removal.path}. ${removal.keeps.replace(/\.$/, "")}${files}.`];
  }
  return [
    "Its worktree folder is removed. Commits stay on its branch.",
    ...(removal.localCount ? [`${list(removal.localFiles, removal.localCount)} ${removal.localCount === 1 ? "is not in Git and moves" : "are not in Git and move"} to the Trash.`] : []),
    ...(removal.rebuilt.length ? [`${list(removal.rebuilt, removal.rebuilt.length)} ${removal.rebuilt.length === 1 ? "is" : "are"} deleted.`] : []),
    ...busy,
  ];
}

/** True when the question must be asked even by someone who turned delete questions off. */
export function removalNeedsAsking(removal: WorktreeRemoval | undefined): boolean {
  return Boolean(removal && (removal.keeps || removal.localCount || removal.busyTerminals));
}
