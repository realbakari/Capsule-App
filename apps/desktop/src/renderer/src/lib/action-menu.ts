import type { PopupMenuItem } from "@capsule/shared";

export type ActionMenuIcon =
  | "pencil"
  | "pin"
  | "pin-off"
  | "refresh"
  | "archive"
  | "trash"
  | "plus"
  | "folder"
  | "copy"
  | "settings"
  | "star"
  | "star-off"
  | "bell"
  | "bell-off"
  | "branch"
  | "folder-plus"
  | "file"
  | "eye"
  | "message"
  | "history"
  | "merge"
  | "link"
  | "external"
  | "pause"
  | "play"
  | "volume"
  | "tag"
  | "bookmark"
  | "check"
  | "clock"
  | "dot"
  | "up"
  | "down";

export interface ActionMenuItem extends PopupMenuItem {
  icon?: ActionMenuIcon;
  shortcut?: string;
  /** Why a disabled item is disabled. */
  title?: string;
  /** One of a set of which one is chosen, and whether it is this one. */
  checked?: boolean;
  /** A second line under the label: what the choice covers, or why it is off. */
  detail?: string;
  /** The exact text the choice would save, shown as code. */
  code?: string;
}

export interface MenuAnchor {
  left: number;
  top: number;
  right: number;
  bottom: number;
  /** A menu lines up with the right of its button. "start" is for a button on the left of what it acts on. */
  align?: "start";
}

export function copyAnchor(rect: MenuAnchor): MenuAnchor {
  return {
    left: rect.left,
    top: rect.top,
    right: rect.right,
    bottom: rect.bottom,
  };
}

/** Which ways a pinned conversation or a project can still move; the keyboard's way to what dragging does. */
export interface MenuMoves { up: boolean; down: boolean }

const moveItems = (move: MenuMoves | undefined): ActionMenuItem[] => move ? [
  { id: "move-up", label: "Move up", icon: "up", enabled: move.up },
  { id: "move-down", label: "Move down", icon: "down", enabled: move.down },
] : [];

/** Thread lifecycle entries; each is absent where it does not apply or the device may only read. */
export interface ThreadMenuState {
  pause?: "pause" | "resume";
  tags?: boolean;
  /** A temporary thread can be kept. */
  keep?: boolean;
}

/** What an archived conversation still offers: reading it and copying from it. */
const ARCHIVED_READS = new Set(["export-markdown", "copy-markdown", "copy-link", "copy-branch", "open-folder", "copy-path"]);
/** The part of those a device that may only read is offered too. */
const VIEWER_READS = new Set(["copy-path", "copy-markdown", "copy-branch"]);

export function buildSessionActionMenuItems(state: {
  pinned: boolean;
  /** Put away: it is read only until Restore. */
  archived?: boolean;
  /** Present for a pinned conversation with other pins to move among. */
  move?: MenuMoves;
  thread?: ThreadMenuState;
  hasFolder?: boolean;
  /** Present for a worktree thread on the desktop; the reason disables it. */
  applyToLocal?: { disabledReason?: string };
  /** Export writes a file and a link opens a listener: both belong to the desktop. */
  share?: { exportOffered: boolean; shareOffered: boolean };
  /** Hand off to a new conversation; absent where it is unavailable. */
  handoff?: boolean;
  /** A read-only paired device: only the items that copy or read remain. */
  readOnly?: boolean;
  /** Triage needs the desktop; a paired viewer reads but never writes it. */
  triage?: { unread: boolean; canMarkUnread: boolean; markUnreadKeys?: string; shelf: "active" | "settled" | "snoozed"; muted?: boolean };
  branch?: string;
  /** This computer's own window, whose conversations a link can open. */
  desktop?: boolean;
}): ActionMenuItem[] {
  const triage = state.triage;
  const triageItems: ActionMenuItem[] = triage ? [
    triage.unread
      ? { id: "mark-read", label: "Mark as read", icon: "check" }
      : { id: "mark-unread", label: "Mark unread", icon: "dot", enabled: triage.canMarkUnread, shortcut: triage.markUnreadKeys },
    triage.shelf === "settled"
      ? { id: "unsettle", label: "Return to active", icon: "refresh" }
      : { id: "settle", label: "Settle", icon: "check" },
    triage.shelf === "snoozed"
      ? { id: "wake", label: "Wake now", icon: "bell" }
      : { id: "snooze", label: "Snooze…", icon: "clock" },
    triage.muted
      ? { id: "unmute", label: "Unmute", icon: "bell" }
      : { id: "mute", label: "Mute", icon: "bell-off" },
  ] : [];
  const items: ActionMenuItem[] = [
    ...triageItems,
    { id: "rename", label: "Rename", icon: "pencil", separatorBefore: triageItems.length > 0 },
    {
      id: state.pinned ? "unpin" : "pin",
      label: state.pinned ? "Unpin" : "Pin",
      icon: state.pinned ? "pin-off" : "pin",
    },
    ...moveItems(state.move),
    ...(state.share?.exportOffered ? [{ id: "export-markdown" as const, label: "Export as Markdown…", icon: "file" as const, separatorBefore: true }] : []),
    { id: "copy-markdown", label: "Copy as Markdown", icon: "copy", separatorBefore: !state.share?.exportOffered },
    ...(state.desktop ? [{ id: "copy-link" as const, label: "Copy link", icon: "link" as const }] : []),
    ...(state.share?.shareOffered ? [{ id: "share-link" as const, label: "Share read-only link…", icon: "link" as const }] : []),
    ...(state.branch ? [{ id: "copy-branch" as const, label: "Copy branch name", icon: "copy" as const }] : []),
    ...(state.thread?.keep ? [{ id: "keep" as const, label: "Keep this conversation", icon: "bookmark" as const, separatorBefore: true }] : []),
    ...(state.thread?.tags ? [{ id: "tags" as const, label: "Tags…", icon: "tag" as const, separatorBefore: !state.thread.keep }] : []),
    ...(state.thread?.pause ? [{
      id: state.thread.pause,
      label: state.thread.pause === "pause" ? "Pause" : "Resume",
      icon: state.thread.pause === "pause" ? "pause" as const : "play" as const,
      separatorBefore: !state.thread.keep && !state.thread.tags,
    }] : []),
    ...(state.hasFolder
      ? [
          {
            id: "open-folder" as const,
            label: "Open folder",
            icon: "folder" as const,
          },
          { id: "copy-path" as const, label: "Copy path", icon: "copy" as const },
        ]
      : []),
    ...(state.applyToLocal
      ? [{
          id: "apply-to-local" as const,
          label: "Apply to local checkout",
          icon: "merge" as const,
          separatorBefore: true,
          enabled: !state.applyToLocal.disabledReason,
          title: state.applyToLocal.disabledReason,
        }]
      : []),
    ...(state.handoff ? [{ id: "handoff" as const, label: "Hand off to a new conversation…", icon: "message" as const, separatorBefore: true }] : []),
    ...(state.desktop ? [{ id: "elsewhere" as const, label: "Continue on another computer…", icon: "external" as const, separatorBefore: !state.handoff }] : []),
    { id: "archive", label: "Archive", icon: "archive", separatorBefore: true },
    { id: "delete", label: "Delete", icon: "trash", destructive: true },
  ];
  const only = (ids: ReadonlySet<string>) => items.filter((item) => ids.has(item.id))
    .map((item, index) => ({ ...item, separatorBefore: index > 0 && item.separatorBefore }));
  if (state.readOnly) return only(VIEWER_READS);
  if (!state.archived) return items;
  return [
    { id: "restore", label: "Restore", icon: "refresh" },
    ...only(ARCHIVED_READS).map((item, index) => index ? item : { ...item, separatorBefore: true }),
    { id: "delete", label: "Delete", icon: "trash", destructive: true, separatorBefore: true },
  ];
}

export function buildProjectActionMenuItems(state: {
  hasFolder: boolean;
  canDelete: boolean;
  canRename: boolean;
  /** Import from the agents' own histories; absent where it is unavailable. */
  canImport?: boolean;
  /** The folder's trust, when known and when its settings files hold something that waits for it. */
  trust?: "trusted" | "untrusted";
  /** Present when there are other projects to move among and the whole list is on screen. */
  move?: MenuMoves;
}): ActionMenuItem[] {
  return [
    { id: "settings", label: "Project settings", icon: "settings" },
    { id: "rename", label: "Rename", icon: "pencil", enabled: state.canRename },
    { id: "new-conversation", label: "New conversation", icon: "plus" },
    ...moveItems(state.move),
    ...(state.canImport ? [{ id: "import-sessions" as const, label: "Import sessions…", icon: "history" as const, enabled: state.hasFolder, title: state.hasFolder ? undefined : "Attach a folder first. Sessions are matched to the folder they ran in." }] : []),
    {
      id: "change-folder",
      label: state.hasFolder ? "Change folder" : "Attach folder",
      icon: "folder",
      separatorBefore: true,
    },
    { id: "add-folder", label: "Add folder", icon: "folder" },
    {
      id: "open-folder",
      label: "Reveal folder",
      icon: "folder",
      enabled: state.hasFolder,
    },
    { id: "copy-path", label: "Copy path", icon: "copy", enabled: state.hasFolder },
    ...(state.trust === "trusted"
      ? [{ id: "revoke-trust", label: "Revoke trust", separatorBefore: true }]
      : state.trust === "untrusted"
        ? [{ id: "trust", label: "Trust this project", separatorBefore: true }]
        : []),
    {
      id: "delete",
      label: "Delete project",
      icon: "trash",
      destructive: true,
      enabled: state.canDelete,
      separatorBefore: true,
    },
  ];
}

export function selectableMenuItems(items: readonly ActionMenuItem[]): ActionMenuItem[] {
  return items.filter((item) => item.enabled !== false);
}

export function nextSelectableIndex(
  items: readonly ActionMenuItem[],
  currentId: string | undefined,
  direction: 1 | -1,
): number {
  const selectable = selectableMenuItems(items);
  if (selectable.length === 0) return -1;
  const current = currentId ? selectable.findIndex((item) => item.id === currentId) : -1;
  if (current < 0) return direction > 0 ? 0 : selectable.length - 1;
  return (current + direction + selectable.length) % selectable.length;
}

export function typeaheadMenuIndex(
  items: readonly ActionMenuItem[],
  query: string,
  currentId?: string,
): number {
  const needle = query.trim().toLowerCase();
  if (!needle) return -1;
  const selectable = selectableMenuItems(items);
  const start = currentId ? selectable.findIndex((item) => item.id === currentId) : -1;
  // The first letter moves on from the current row; the letters after it narrow the same search, so that row still counts.
  const from = start < 0 ? 0 : needle.length > 1 ? start : start + 1;
  for (let offset = 0; offset < selectable.length; offset += 1) {
    const index = (from + offset) % selectable.length;
    if (selectable[index]?.label.toLowerCase().startsWith(needle)) return index;
  }
  return -1;
}

export function estimateMenuSize(items: readonly ActionMenuItem[]): { width: number; height: number } {
  let height = 8;
  let width = 196;
  for (const item of items) {
    if (item.separatorBefore) height += 9;
    height += 28;
    width = Math.max(width, 44 + item.label.length * 7.4);
  }
  return { width: Math.min(320, width), height };
}

export function placeActionMenu(input: {
  menuWidth: number;
  menuHeight: number;
  viewportWidth: number;
  viewportHeight: number;
  pointerX: number;
  pointerY: number;
  anchor?: MenuAnchor;
}): { left: number; top: number } {
  const margin = 8;
  const maxLeft = Math.max(margin, input.viewportWidth - input.menuWidth - margin);
  const maxTop = Math.max(margin, input.viewportHeight - input.menuHeight - margin);
  if (input.anchor) {
    let left = input.anchor.align === "start" ? input.anchor.left : input.anchor.right - input.menuWidth;
    let top = input.anchor.bottom + 4;
    if (top + input.menuHeight > input.viewportHeight - margin) {
      top = input.anchor.top - input.menuHeight - 4;
    }
    left = Math.min(Math.max(margin, left), maxLeft);
    top = Math.min(Math.max(margin, top), maxTop);
    return { left, top };
  }
  let left = input.pointerX;
  let top = input.pointerY;
  if (left + input.menuWidth > input.viewportWidth - margin) left = input.pointerX - input.menuWidth;
  if (top + input.menuHeight > input.viewportHeight - margin) top = input.pointerY - input.menuHeight;
  left = Math.min(Math.max(margin, left), maxLeft);
  top = Math.min(Math.max(margin, top), maxTop);
  return { left, top };
}

/**
 * Whether scrolling `scroller` moves the thing a menu was opened from: the
 * page itself, or a box around the trigger. A transcript following a reply
 * scrolls all the time and must not close a menu in the sidebar.
 */
export function scrollMovesAnchor(
  scroller: { left: number; right: number; top: number; bottom: number } | undefined,
  point: { x: number; y: number },
  anchor?: MenuAnchor,
): boolean {
  if (!scroller) return true;
  const at = anchor ? { x: (anchor.left + anchor.right) / 2, y: (anchor.top + anchor.bottom) / 2 } : point;
  return at.x >= scroller.left && at.x <= scroller.right && at.y >= scroller.top && at.y <= scroller.bottom;
}
