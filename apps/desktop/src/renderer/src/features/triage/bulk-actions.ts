import { useRef } from "react";
import { threadShelf, type Session, type SessionDeletion, type ThreadTriageAction, type WorktreeRemoval } from "@capsule/shared";
import type { ActionMenuItem } from "../../lib/action-menu";
import { formatUserError } from "../../lib/errors";
import { sidebarOrder } from "../../lib/session-cycle";
import { bulkRemovalDetail, countThreads, type ThreadRemoval } from "../../lib/thread-selection";
import { formatWakeTime } from "../../lib/thread-triage";
import { useToasts } from "../../lib/toasts";
import { useWorkspace } from "../../lib/workspace";
import { selectionAfterLeaving } from "../../lib/workspace-selection";
import { useThreadActions } from "../threads/ThreadActions";
import { requestSnooze } from "./session-actions";

const BULK_KEY = "bulk-threads";

/**
 * What several picked conversations can do together: the menu of one, cut to
 * what makes sense for many. Each is one step with one Undo. They run one
 * after another, and one that fails is named without stopping the rest.
 */
export function useBulkActions() {
  const workspace = useWorkspace();
  const { api, setSessionId, settings, setConfirm } = workspace;
  /* The newest one: these finish, and are undone, after the open conversation has changed. */
  const live = useRef(workspace);
  live.current = workspace;
  const refresh = () => live.current.refresh();
  const toasts = useToasts();
  const threadActions = useThreadActions();

  async function each(targets: readonly Session[], step: (session: Session) => Promise<unknown>) {
    const done: Session[] = [];
    const failed: string[] = [];
    for (const session of targets) {
      try { await step(session); done.push(session); }
      catch (error) { failed.push(`“${session.title}”: ${formatUserError(error)}`); }
    }
    return { done, failed };
  }

  function report(verb: string, { done, failed }: Awaited<ReturnType<typeof each>>, undo?: () => Promise<void>, detail?: string) {
    const total = done.length + failed.length;
    toasts.show({
      key: BULK_KEY,
      tone: failed.length ? "error" : "success",
      title: failed.length ? `${verb} ${done.length} of ${countThreads(total)}` : `${verb} ${countThreads(total)}`,
      detail: failed.length ? failed.slice(0, 3).join(" ") : detail,
      ...(undo && done.length ? { action: { label: "Undo", undo: true, run: undo } } : {}),
    });
  }

  async function putBack(done: readonly Session[], step: (session: Session) => Promise<unknown>) {
    const { failed } = await each(done, step);
    if (failed.length) toasts.show({ key: BULK_KEY, tone: "error", title: `Could not undo for ${countThreads(failed.length)}`, detail: failed.slice(0, 3).join(" ") });
    await refresh();
  }

  /** The shelf a conversation was on before, so Undo returns each one to its own. */
  const former = (session: Session): ThreadTriageAction => threadShelf(session) === "snoozed" ? { kind: "snooze", until: session.snoozedUntil! }
    : threadShelf(session) === "settled" ? { kind: "settle" } : { kind: "unsettle" };

  async function settle(targets: readonly Session[]) {
    const result = await each(targets, (session) => api.triageSession(session.id, { kind: "settle" }));
    report("Settled", result, () => putBack(result.done, (session) => api.triageSession(session.id, former(session))));
  }

  async function snooze(targets: readonly Session[], until: Date | string) {
    const iso = typeof until === "string" ? until : until.toISOString();
    const result = await each(targets, (session) => api.triageSession(session.id, { kind: "snooze", until: iso }));
    const back = (session: Session): ThreadTriageAction => threadShelf(session) === "active" ? { kind: "wake" } : former(session);
    report("Snoozed", result, () => putBack(result.done, (session) => api.triageSession(session.id, back(session))),
      `Until ${formatWakeTime(iso, new Date(), settings?.timeFormat)}.`);
  }

  /** The open conversation is one of those leaving: open what the sidebar shows next to it that stays. */
  function leave(done: readonly Session[]): { from: string; to?: string } | undefined {
    const { sessionId, sessions } = live.current;
    if (!sessionId || !done.some((session) => session.id === sessionId)) return undefined;
    const gone = new Set(done.map((session) => session.id));
    const to = selectionAfterLeaving(sidebarOrder().filter((id) => id === sessionId || !gone.has(id)), sessions.filter((session) => session.id === sessionId || !gone.has(session.id)), sessionId);
    setSessionId(to);
    return { from: sessionId, to };
  }

  async function archive(targets: readonly Session[]) {
    const result = await each(targets, (session) => api.archiveSession(session.id));
    const left = leave(result.done);
    report("Archived", result, async () => {
      await putBack(result.done, (session) => api.restoreSession(session.id));
      // Back to where they were, unless they have opened something else since.
      if (left && live.current.sessionId === left.to) setSessionId(left.from);
    });
    await refresh();
  }

  async function remove(targets: readonly Session[]) {
    const kept: string[] = [];
    const result = await each(targets, async (session) => {
      const outcome = await api.deleteSession(session.id) as SessionDeletion | undefined;
      if (outcome?.kept) kept.push(`${outcome.kept.path}: ${outcome.kept.reason}`);
      if (outcome?.localFiles?.folder) kept.push(`Files that are not in Git are in ${outcome.localFiles.folder}.`);
    });
    live.current.forgetDrafts({ sessionIds: result.done.map((session) => session.id) });
    leave(result.done);
    report("Deleted", result);
    if (kept.length) toasts.show({ key: `${BULK_KEY}:kept`, title: "Some files were kept", detail: kept.join(" "), timeoutMs: 0 });
    await refresh();
  }

  async function askToRemove(targets: readonly Session[]) {
    const items: ThreadRemoval[] = [];
    for (const session of targets) {
      const worktree = session.workspaceMode === "worktree";
      const item: ThreadRemoval = { title: session.title, worktree };
      if (worktree) {
        try { item.removal = await api.inspectSessionRemoval(session.id) as WorktreeRemoval | undefined; }
        catch (error) { item.unread = formatUserError(error); }
      }
      items.push(item);
    }
    setConfirm({
      title: `Delete ${countThreads(targets.length)}?`, detail: bulkRemovalDetail(items), danger: true, confirmLabel: `Delete ${countThreads(targets.length)}`,
      onConfirm: () => { setConfirm(undefined); void remove(targets); },
    });
  }

  function askToArchive(targets: readonly Session[]) {
    if (!settings?.confirmArchive) { void archive(targets); return; }
    setConfirm({
      title: `Archive ${countThreads(targets.length)}?`, detail: "They leave the sidebar. Search for their names to read or restore them.", confirmLabel: "Archive",
      onConfirm: () => { setConfirm(undefined); void archive(targets); },
    });
  }

  /** `busy` names those at work or waiting on a decision: they are never settled or snoozed out of sight. */
  function items(targets: readonly Session[], busy: (session: Session) => boolean): ActionMenuItem[] {
    const quiet = targets.some((session) => !busy(session));
    return [
      { id: "settle", label: "Settle", icon: "check", enabled: quiet && targets.some((session) => !busy(session) && threadShelf(session) !== "settled") },
      { id: "snooze", label: "Snooze…", icon: "clock", enabled: quiet },
      { id: "tags", label: "Tags…", icon: "tag", separatorBefore: true },
      { id: "archive", label: "Archive", icon: "archive" },
      { id: "delete", label: `Delete ${countThreads(targets.length)}…`, icon: "trash", destructive: true, separatorBefore: true },
    ];
  }

  function run(targets: readonly Session[], action: string, busy: (session: Session) => boolean): void {
    const quiet = targets.filter((session) => !busy(session));
    switch (action) {
      case "settle": void settle(quiet.filter((session) => threadShelf(session) !== "settled")); break;
      case "snooze": requestSnooze(quiet.map((session) => session.id)); break;
      case "tags": threadActions.openTags(targets.map((session) => session.id)); break;
      case "archive": askToArchive(targets); break;
      case "delete": void askToRemove(targets); break;
    }
  }

  return { items, run, snooze };
}
