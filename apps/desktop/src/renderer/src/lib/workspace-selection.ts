import type { Project, Session } from "@capsule/shared";

/** Navigation hints are not proof that a project or thread still exists. */
export function resolveWorkspaceSelection(
  projects: readonly Pick<Project, "id">[],
  sessions: readonly Pick<Session, "id" | "projectId" | "state">[],
  projectId?: string,
  sessionId?: string,
): { projectId?: string; sessionId?: string } {
  const project = projects.find((item) => item.id === projectId) ?? projects[0];
  if (!project) return {};

  // Keep explicitly opened archived history, but never choose it as a fallback.
  const session = sessions.find((item) => item.id === sessionId && item.projectId === project.id)
    ?? sessions.find((item) => item.projectId === project.id && item.state === "active");
  return { projectId: project.id, sessionId: session?.id };
}

/**
 * What opening a project, or a thread in it, selects: the named thread, else
 * the open thread when it is already in that project, else its first active one.
 */
export function selectionFor(
  sessions: readonly Pick<Session, "id" | "projectId" | "state">[],
  currentSessionId: string | undefined,
  projectId: string,
  sessionId?: string,
): { projectId: string; sessionId?: string } {
  if (sessionId) return { projectId, sessionId };
  const current = sessions.find((item) => item.id === currentSessionId && item.projectId === projectId);
  return { projectId, sessionId: (current ?? sessions.find((item) => item.projectId === projectId && item.state === "active"))?.id };
}
