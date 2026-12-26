import { threadShelf, type Project, type Session } from "@capsule/shared";
import { adjacentSession } from "./session-cycle";

export const UNTITLED = "New conversation";
/** A worktree's branch starts from the project as it was then, so an old blank one is not a fresh start. */
const FRESH_WORKTREE_MS = 86_400_000;

/** What a new conversation would be made with. */
export interface NewConversation {
  projectId: string;
  agentId: string;
  mode: Session["mode"];
  workspaceMode: NonNullable<Session["workspaceMode"]>;
  permissionProfile?: string;
  turnMode?: Session["turnMode"];
}

/**
 * A blank conversation that is already what a new one would be, so asking
 * again does not pile up empty rows. Anything the person did to it, or that
 * was set up for it, makes it theirs and rules it out.
 */
export function blankConversation(
  sessions: readonly Session[],
  wanted: NewConversation,
  used: (session: Session) => boolean,
  now = Date.now(),
): Session | undefined {
  return sessions.find((item) => item.projectId === wanted.projectId && offerable(item, now)
    && item.title === UNTITLED
    && (item.harnessId ?? item.agentId) === wanted.agentId && item.mode === wanted.mode
    && (item.workspaceMode ?? "local") === wanted.workspaceMode
    && item.permissionProfile === wanted.permissionProfile
    && (item.turnMode ?? "act") === (wanted.turnMode ?? "act")
    && (wanted.workspaceMode === "local" || now - Date.parse(item.createdAt) < FRESH_WORKTREE_MS)
    && !item.pinned && !item.tags?.length && !item.pendingStart && !item.temporary && !item.modelOverride && !item.profileId
    && !item.origin && !item.forkedFrom && !item.groupId && !item.automationId && !item.goal && !item.paused && !item.doneAt && !item.pullRequest
    && !used(item));
}

type Selectable = Pick<Session, "id" | "projectId" | "state" | "settledAt" | "snoozedUntil">;

/** A thread Capsule may open on its own: never one the person archived, settled or snoozed. */
const offerable = (session: Selectable, now: number) => session.state === "active" && threadShelf(session, now) === "active";

/** Navigation hints are not proof that a project or thread still exists. */
export function resolveWorkspaceSelection(
  projects: readonly Pick<Project, "id">[],
  sessions: readonly Selectable[],
  projectId?: string,
  sessionId?: string,
  now = Date.now(),
): { projectId?: string; sessionId?: string } {
  const project = projects.find((item) => item.id === projectId) ?? projects[0];
  if (!project) return {};

  // Keep explicitly opened archived history, but never choose it as a fallback.
  const session = sessions.find((item) => item.id === sessionId && item.projectId === project.id)
    ?? sessions.find((item) => item.projectId === project.id && offerable(item, now));
  return { projectId: project.id, sessionId: session?.id };
}

/**
 * What opening a project, or a thread in it, selects: the named thread, else
 * the open thread when it is already in that project, else its first active one.
 */
export function selectionFor(
  sessions: readonly Selectable[],
  currentSessionId: string | undefined,
  projectId: string,
  sessionId?: string,
  now = Date.now(),
): { projectId: string; sessionId?: string } {
  if (sessionId) return { projectId, sessionId };
  const current = sessions.find((item) => item.id === currentSessionId && item.projectId === projectId);
  return { projectId, sessionId: (current ?? sessions.find((item) => item.projectId === projectId && offerable(item, now)))?.id };
}

/**
 * What opens once the open thread is archived or deleted: the next row of its
 * project in the sidebar, else the one above it, else the project's first
 * active thread. Undefined leaves the project open with no thread.
 */
export function selectionAfterLeaving(
  order: readonly string[],
  sessions: readonly Selectable[],
  leavingId: string,
  now = Date.now(),
): string | undefined {
  const projectId = sessions.find((item) => item.id === leavingId)?.projectId;
  const open = sessions.filter((item) => item.id !== leavingId && item.projectId === projectId && offerable(item, now));
  const rows = order.filter((id) => id === leavingId || open.some((item) => item.id === id));
  const at = rows.indexOf(leavingId);
  if (at < 0 || rows.length === 1) return open[0]?.id;
  return adjacentSession(rows, leavingId, at === rows.length - 1 ? -1 : 1);
}
