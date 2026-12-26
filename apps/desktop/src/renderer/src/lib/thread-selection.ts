import { removalNeedsAsking, worktreeRemovalSentences, type WorktreeRemoval } from "@capsule/shared";

/** Conversations picked in the sidebar to act on together. Empty most of the time. */
export interface ThreadSelection {
  ids: readonly string[];
  /** Where a Shift-click or Shift-arrow measures from. */
  anchor?: string;
}

export const NO_THREADS: ThreadSelection = { ids: [] };

/** ⌘-click: adds a row, or takes it out again. The first one joins the open conversation, which already looks chosen. */
export function toggleThread(selection: ThreadSelection, id: string, openId?: string): ThreadSelection {
  const ids = selection.ids.length || !openId || openId === id ? selection.ids : [openId];
  return { ids: ids.includes(id) ? ids.filter((item) => item !== id) : [...ids, id], anchor: id };
}

/**
 * Shift-click: every row from where the selection started to this one, as the
 * sidebar shows them. With nothing picked yet it starts from the open conversation.
 */
export function extendThreads({ anchor }: ThreadSelection, order: readonly string[], id: string, openId?: string): ThreadSelection {
  const start = [anchor, openId].find((item) => item !== undefined && order.includes(item)) ?? id;
  const [from, to] = [order.indexOf(start), order.indexOf(id)];
  if (to < 0) return { ids: [id], anchor: id };
  return { ids: order.slice(Math.min(from, to), Math.max(from, to) + 1), anchor: start };
}

/** Drops what is no longer in the list, so an action never reaches a row nobody can see. */
export function keepThreads(selection: ThreadSelection, has: (id: string) => boolean): ThreadSelection {
  const ids = selection.ids.filter(has);
  return ids.length === selection.ids.length ? selection : ids.length ? { ...selection, ids } : NO_THREADS;
}

export const countThreads = (count: number) => `${count} conversation${count === 1 ? "" : "s"}`;

const NAMED = 3;

export interface ThreadRemoval { title: string; worktree: boolean; removal?: WorktreeRemoval; unread?: string }

/** What deleting several conversations takes with it: the usual in one line, and by name whatever needs a second look. */
export function bulkRemovalDetail(items: readonly ThreadRemoval[]): string {
  const worktrees = items.filter((item) => item.worktree);
  const notable = worktrees.filter((item) => item.unread || removalNeedsAsking(item.removal));
  const plain = worktrees.length - notable.length;
  const more = notable.length - NAMED;
  return [
    "Their messages and runs are removed. This cannot be undone.",
    ...(worktrees.length ? ["Work saved when one was set aside or paused is deleted too."] : []),
    ...(plain ? [`${plain} worktree folder${plain === 1 ? " is" : "s are"} removed. Commits stay on ${plain === 1 ? "its branch" : "their branches"}.`] : []),
    ...notable.slice(0, NAMED).map((item) => `“${item.title}”: ${item.unread ? `its folder could not be checked. ${item.unread}` : worktreeRemovalSentences(item.removal).join(" ")}`),
    ...(more > 0 ? [`${more} more ${more === 1 ? "has" : "have"} a folder that stays, files that are not in Git, or a program running.`] : []),
  ].join(" ");
}
