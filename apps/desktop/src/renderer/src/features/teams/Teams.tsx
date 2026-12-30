import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import type { TeamCandidate, TeamOp, TeamView } from "@capsule/shared";
import { formatUserError } from "../../lib/errors";
import { useWorkspace } from "../../lib/workspace";
import { useBoardReads } from "./use-board-reads";

/*
 * Teams in the renderer: the one list of them, and the writes, so the
 * composer, the panel and the command palette agree. A paired device reads
 * the board; `writable` is false there and no control is drawn.
 */

interface TeamsValue {
  writable: boolean;
  /** The team a conversation is on, the newest first. An ended one still shows its board. */
  of: (sessionId: string | undefined) => TeamView | undefined;
  start: (input: { projectId: string; goal: string; members: TeamCandidate[]; worktree: boolean; replaceSessionId?: string }) => Promise<boolean>;
  apply: (teamId: string, op: TeamOp) => Promise<boolean>;
}

const TeamsContext = createContext<TeamsValue>({ writable: false, of: () => undefined, start: async () => false, apply: async () => false });

export function useTeams(): TeamsValue {
  return useContext(TeamsContext);
}

export function TeamsProvider({ children }: { children: ReactNode }) {
  const { api, setDraft, setProjectId, setView, openInspector, refresh, setNotice, forgetDrafts } = useWorkspace();
  const [teams, setTeams] = useState<TeamView[]>([]);
  const writable = api.isDesktop !== false;

  useBoardReads(() => api.listTeams?.(), setTeams);

  const place = useCallback((view: TeamView) => setTeams((current) => [view, ...current.filter((item) => item.team.id !== view.team.id)]), []);

  const start = useCallback<TeamsValue["start"]>(async ({ replaceSessionId, ...input }) => {
    try {
      const view = await api.startTeam(input);
      // Text typed while the team was starting is the next message.
      setDraft((current) => current === input.goal ? "" : current);
      /* The untouched new conversation the goal was written in became the team; it would stay behind empty. */
      if (replaceSessionId && await api.deleteSession(replaceSessionId).then(() => true, () => false)) forgetDrafts({ sessionIds: [replaceSessionId] });
      await refresh();
      place(view);
      setProjectId(input.projectId, view.team.members[0]!.sessionId);
      setView("chat");
      openInspector("team");
      return true;
    } catch (error) {
      setNotice(`Could not start the team: ${formatUserError(error)}`);
      return false;
    }
  }, [api, setDraft, forgetDrafts, refresh, place, setProjectId, setView, openInspector, setNotice]);

  const apply = useCallback(async (teamId: string, op: TeamOp) => {
    try {
      const view = await api.updateTeam(teamId, op);
      setTeams((current) => current.map((item) => item.team.id === teamId ? view : item));
      if (op.type === "add") await refresh();
      return true;
    } catch (error) {
      setNotice(formatUserError(error));
      return false;
    }
  }, [api, refresh, setNotice]);

  const value = useMemo<TeamsValue>(() => ({
    writable, start, apply,
    of: (sessionId) => sessionId ? teams.find((view) => !view.team.endedAt && has(view, sessionId)) ?? teams.find((view) => has(view, sessionId)) : undefined,
  }), [teams, writable, start, apply]);
  return <TeamsContext.Provider value={value}>{children}</TeamsContext.Provider>;
}

const has = (view: TeamView, sessionId: string) => view.team.members.some((member) => member.sessionId === sessionId);
