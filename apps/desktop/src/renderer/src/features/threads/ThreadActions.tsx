import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from "react";
import { collectTags, type Session } from "@capsule/shared";
import type { ThreadMenuState } from "../../lib/action-menu";
import { formatUserError } from "../../lib/errors";
import { applyTagEdit, type TagEdit } from "../../lib/tag-edits";
import { useToasts } from "../../lib/toasts";
import { useModalFocus } from "../../lib/modal-focus";
import { useWorkspace } from "../../lib/workspace";
import { TagEditor } from "./TagEditor";
import { IssuePicker } from "./IssuePicker";

/*
 * Thread lifecycle actions shared by the sidebar row menu, the titlebar menu,
 * the palette and Conversation details, so each offers the same thing and
 * hides it the same way on a paired device that may only read.
 */

interface ThreadActionsValue {
  /** False on a paired device: every action here changes the host. */
  writable: boolean;
  menuState: (session: Session) => ThreadMenuState;
  /** Runs a lifecycle menu action; false when the action is not one of these. */
  run: (action: string, session: Session) => boolean;
  pause: (sessionId: string) => Promise<void>;
  resume: (sessionId: string) => Promise<void>;
  /** Every tag in use, for suggestions. */
  allTags: string[];
  /** Adds or removes tags. Edits to one thread save in order, each on top of the last. */
  editTags: (session: Session, edit: TagEdit) => Promise<void>;
  openTags: (sessionIds: string | readonly string[]) => void;
  /** Persist a temporary thread. */
  keep: (sessionId: string) => Promise<void>;
  /** Pick an open issue of the project's repository to start a thread from. */
  openIssuePicker: (projectId?: string) => void;
}

const ThreadActionsContext = createContext<ThreadActionsValue>({
  writable: false,
  menuState: () => ({}),
  run: () => false,
  pause: async () => undefined,
  resume: async () => undefined,
  allTags: [],
  editTags: async () => undefined,
  openTags: () => undefined,
  keep: async () => undefined,
  openIssuePicker: () => undefined,
});

export function useThreadActions(): ThreadActionsValue {
  return useContext(ThreadActionsContext);
}

export function ThreadActionsProvider({ children }: { children: ReactNode }) {
  const { api, refresh, sessions, projectId, projects } = useWorkspace();
  const { show } = useToasts();
  const writable = api.isDesktop !== false;
  const [tagging, setTagging] = useState<readonly string[]>();
  const [picking, setPicking] = useState<string>();
  const openIssuePicker = useCallback((target?: string) => {
    const chosen = target ?? projectId ?? projects[0]?.id;
    if (writable && chosen) setPicking(chosen);
  }, [writable, projectId, projects]);
  const allTags = useMemo(() => collectTags(sessions).map((item) => item.tag), [sessions]);

  /* These act on a thread that is often not the one on screen, so they report in a toast that names what happened. */
  const failed = useCallback((title: string, error: unknown) => { show({ key: title, tone: "error", title, detail: formatUserError(error) }); }, [show]);

  const tagSaves = useRef(new Map<string, Promise<void>>());
  const editTags = useCallback((session: Session, edit: TagEdit) => {
    const save = async () => {
      try {
        const latest = (await api.listSessions(session.projectId) as Session[]).find((item) => item.id === session.id) ?? session;
        await api.setSessionTags(session.id, applyTagEdit(latest.tags ?? [], edit));
      } catch (error) { failed("Could not change the tags", error); }
      await refresh();
    };
    const next = (tagSaves.current.get(session.id) ?? Promise.resolve()).then(save, save);
    tagSaves.current.set(session.id, next);
    return next;
  }, [api, refresh, failed]);
  const openTags = useCallback((sessionIds: string | readonly string[]) => { if (writable) setTagging([sessionIds].flat()); }, [writable]);

  const keep = useCallback(async (sessionId: string) => {
    try {
      await api.keepSession(sessionId);
      show({ key: `keep:${sessionId}`, tone: "success", title: "Conversation kept", detail: "It is saved like any other." });
    } catch (error) { failed("Could not keep the conversation", error); }
    await refresh();
  }, [api, refresh, show, failed]);

  const pause = useCallback(async (sessionId: string) => {
    try {
      await api.pauseSession(sessionId);
      show({ key: `pause:${sessionId}`, tone: "success", title: "Conversation paused", detail: "The worktree is saved and its terminals and project actions are stopped." });
    } catch (error) { failed("Could not pause the conversation", error); }
    await refresh();
  }, [api, refresh, show, failed]);

  const resume = useCallback(async (sessionId: string) => {
    try {
      const result = await api.resumeSession(sessionId);
      show({ key: `pause:${sessionId}`, tone: "info", title: "Conversation resumed", detail: result.detail });
    } catch (error) { failed("Could not resume the conversation", error); }
    await refresh();
  }, [api, refresh, show, failed]);

  const menuState = useCallback((session: Session): ThreadMenuState => {
    if (!writable) return {};
    return {
      tags: true,
      ...(session.temporary ? { keep: true } : {}),
      ...(session.workspaceMode === "worktree" ? { pause: session.paused ? "resume" as const : "pause" as const } : {}),
    };
  }, [writable]);

  const run = useCallback((action: string, session: Session) => {
    if (action === "pause") { void pause(session.id); return true; }
    if (action === "resume") { void resume(session.id); return true; }
    if (action === "tags") { openTags(session.id); return true; }
    if (action === "keep") { void keep(session.id); return true; }
    return false;
  }, [pause, resume, openTags, keep]);

  const value = useMemo(() => ({ writable, menuState, run, pause, resume, allTags, editTags, openTags, keep, openIssuePicker }), [writable, menuState, run, pause, resume, allTags, editTags, openTags, keep, openIssuePicker]);
  return (
    <ThreadActionsContext.Provider value={value}>
      {children}
      {tagging && <TagsDialog sessionIds={tagging} onClose={() => setTagging(undefined)} />}
      {picking && <IssuePicker projectId={picking} onClose={() => setPicking(undefined)} />}
    </ThreadActionsContext.Provider>
  );
}

/** Tags for one thread from its menu, or for several picked together: the ones they share. Each change is saved as it is made. */
function TagsDialog({ sessionIds, onClose }: { sessionIds: readonly string[]; onClose: () => void }) {
  const { sessions } = useWorkspace();
  const { allTags, editTags } = useThreadActions();
  const chosen = sessions.filter((item) => sessionIds.includes(item.id));
  const dialog = useRef<HTMLDivElement>(null);
  useModalFocus(dialog, true, onClose, "input");
  const [first, ...rest] = chosen;
  if (!first) return null;
  const tags = (first.tags ?? []).filter((tag) => rest.every((item) => item.tags?.includes(tag)));
  return (
    <div className="palette-backdrop center" onClick={onClose}>
      <div className="dialog tags-dialog" ref={dialog} role="dialog" aria-modal="true" aria-labelledby="tags-title" tabIndex={-1} onClick={(event) => event.stopPropagation()}>
        <h3 id="tags-title">Tags</h3>
        <p className="tags-dialog-lede">{rest.length ? `The tags these ${chosen.length} conversations share. A change here is made to all of them.` : `For “${first.title}”.`} Group by tag in the sidebar, or search with #tag.</p>
        <TagEditor tags={tags} suggestions={allTags} autoFocus onEdit={(edit) => { for (const session of chosen) void editTags(session, edit); }} />
        <div className="actions">
          <button className="send" data-cancel onClick={onClose}>Done</button>
        </div>
      </div>
    </div>
  );
}
