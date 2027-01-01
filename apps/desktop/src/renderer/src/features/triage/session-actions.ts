import { threadShelf, unreadWatermark, type Session } from "@capsule/shared";
import { buildSessionActionMenuItems, type ActionMenuItem } from "../../lib/action-menu";
import { formatUserError } from "../../lib/errors";
import { shortcutLabel } from "../../lib/keybindings";
import { pinnedPlace } from "../../lib/sidebar";
import { useThreadTriage } from "../../lib/thread-triage";
import { useToasts } from "../../lib/toasts";
import { useWorkspace } from "../../lib/workspace";
import { useApplyToLocal } from "../apply/ApplyToLocal";
import { useThreadShare } from "../share/ThreadShare";
import { copyText } from "../share/copy-text";
import { useHandoff } from "../handoff/Handoff";
import { useThreadActions } from "../threads/ThreadActions";

export const SNOOZE_THREAD_EVENT = "capsule:snooze-thread";

/** Opens the snooze dialog for a thread, or for several at once, from any surface. */
export function requestSnooze(sessionId: string | readonly string[]): void {
  window.dispatchEvent(new CustomEvent(SNOOZE_THREAD_EVENT, { detail: [sessionId].flat() }));
}

/**
 * One list of conversation actions and one way to run them, for the sidebar
 * row, its context menu, the titlebar menu and the palette.
 *
 * Rename is returned to the caller, because each surface edits in place.
 */
export function useSessionActions() {
  const { api, projects, sessions, pinSession, movePinnedSession, archiveSession, restoreSession, deleteSession, openPath, sessionId, keyBindings } = useWorkspace();
  const triage = useThreadTriage();
  const toasts = useToasts();
  const applyToLocal = useApplyToLocal();
  const share = useThreadShare();
  const handoff = useHandoff();
  const threadActions = useThreadActions();

  const folderOf = (session: Session) =>
    session.workingDirectory || projects.find((item) => item.id === session.projectId)?.workingDirectory;

  function items(session: Session): ActionMenuItem[] {
    const latest = triage.latest.get(session.id);
    // The order of pins belongs to the desktop, as dragging them does.
    const place = api.isDesktop === false ? undefined : pinnedPlace(sessions, session);
    return buildSessionActionMenuItems({
      ...(place?.up || place?.down ? { move: { up: Boolean(place.up), down: Boolean(place.down) } } : {}),
      desktop: api.isDesktop,
      pinned: Boolean(session.pinned),
      archived: session.state === "archived",
      hasFolder: Boolean(folderOf(session)),
      branch: session.worktreeBranch,
      thread: threadActions.menuState(session),
      // Apply works on the open conversation's worktree, so only its own menu offers it.
      ...(applyToLocal.offered && session.id === sessionId ? { applyToLocal: { disabledReason: applyToLocal.disabledReason } } : {}),
      share: { exportOffered: share.exportOffered, shareOffered: share.shareOffered },
      handoff: !handoff.disabledReason,
      readOnly: api.isDesktop === false && api.remoteMode !== "control",
      triage: triage.writable ? {
        unread: triage.isUnread(session),
        canMarkUnread: Boolean(unreadWatermark(latest)),
        markUnreadKeys: shortcutLabel("mark-unread", keyBindings),
        shelf: threadShelf(session),
        muted: session.muted,
      } : undefined,
    });
  }

  async function copy(text: string, what: string) {
    try {
      await copyText(text);
      toasts.show({ key: "copy", tone: "success", title: `Copied ${what}` });
    } catch (error) {
      toasts.show({ key: "copy", tone: "error", title: `Could not copy ${what}`, detail: formatUserError(error) });
    }
  }

  async function takeElsewhere(session: Session) {
    try {
      const saved = await api.saveConversation(session.id);
      if (!saved) return;
      const talkOnly = saved.work ? "" : " Its folder is not a Git repository, so only the conversation is in the file.";
      const missing = saved.missing ? ` ${saved.missing === 1 ? "1 file sent in it is" : `${saved.missing} files sent in it are`} no longer on this computer and not included.` : "";
      toasts.show({ key: "elsewhere", tone: "success", title: `Saved ${saved.name}`, detail: `On the other computer, open this project’s menu, choose Import sessions, then From a file.${talkOnly}${missing}` });
    } catch (error) {
      toasts.show({ key: "elsewhere", tone: "error", title: "Could not save the conversation", detail: formatUserError(error) });
    }
  }

  /** Runs an action; returns "rename" when the caller should start editing. */
  function run(session: Session, action: string): "rename" | undefined {
    const folder = folderOf(session);
    if (threadActions.run(action, session)) return undefined;
    switch (action) {
      case "rename": return "rename";
      case "pin": void pinSession(session.id, true); break;
      case "unpin": void pinSession(session.id, false); break;
      case "move-up":
      case "move-down": {
        const target = pinnedPlace(sessions, session)?.[action === "move-up" ? "up" : "down"];
        if (target) void movePinnedSession(session.projectId, session.id, target);
        break;
      }
      case "open-folder": if (folder) void openPath(folder); break;
      case "copy-path": if (folder) void copy(folder, "path"); break;
      case "copy-branch": if (session.worktreeBranch) void copy(session.worktreeBranch, "branch name"); break;
      case "copy-link": void copy(`capsule://thread/${session.id}`, "link"); break;
      case "copy-markdown": share.copyMarkdown(session.id); break;
      case "export-markdown": share.openExport(session.id); break;
      case "share-link": share.openShare(session.id); break;
      case "apply-to-local": if (session.id === sessionId) applyToLocal.apply(); break;
      case "elsewhere": void takeElsewhere(session); break;
      case "handoff": handoff.openHandoff(session.id); break;
      case "archive": void archiveSession(session.id); break;
      case "restore": void restoreSession(session.id); break;
      case "delete": deleteSession(session.id); break;
      case "mark-unread": void triage.markUnread(session.id); break;
      case "mark-read": void triage.markRead(session.id); break;
      case "settle": void triage.settle(session.id); break;
      case "unsettle": void triage.unsettle(session.id); break;
      case "wake": void triage.wake(session.id); break;
      case "mute":
      case "unmute": void triage.mute(session.id, action === "mute"); break;
      case "snooze": requestSnooze(session.id); break;
    }
    return undefined;
  }

  return { items, run };
}
