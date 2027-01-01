import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import type { ChannelOp, ChannelView, CreateChannelInput, TeamMember } from "@capsule/shared";
import { formatUserError } from "../../lib/errors";
import { chooseReview, selectionValue, type ReviewSelection } from "../../lib/review-scope";
import { useWorkspace } from "../../lib/workspace";
import { useBoardReads } from "../teams/use-board-reads";

/*
 * Channels in the renderer: the one list of them and the writes, so the
 * sidebar's count, the page and a conversation's origin agree. A paired device
 * may only read them, or also talk there; the rest is `manages`, on this computer.
 */

interface ChannelsValue {
  /** Write, answer, pin, tick tasks, stop and continue. */
  writable: boolean;
  /** Create, delete, and change settings and agents. */
  manages: boolean;
  /** Undefined until they have been read. */
  channels: ChannelView[] | undefined;
  openId: string | undefined;
  /** Show a channel, at one of its threads if given, or the list. */
  open: (id: string | undefined, thread?: number) => void;
  /** The thread to open there, until it has been. */
  target: number | undefined;
  landed: () => void;
  /** Throws what went wrong, for the form to show. */
  create: (input: CreateChannelInput) => Promise<void>;
  apply: (id: string, op: ChannelOp) => Promise<boolean>;
  remove: (id: string) => Promise<void>;
}

export const ChannelsContext = createContext<ChannelsValue>({ writable: false, manages: false, channels: undefined, openId: undefined, open: () => undefined, target: undefined, landed: () => undefined, create: async () => undefined, apply: async () => false, remove: async () => undefined });
export const useChannels = () => useContext(ChannelsContext);

/** Go to the conversation a member works in, and there to some of its changes in Review. */
export function useOpenMember(): (member: Pick<TeamMember, "projectId" | "sessionId">, changes?: ReviewSelection) => void {
  const { openInspector, setProjectId, setView } = useWorkspace();
  return ({ projectId, sessionId }, changes) => {
    if (!projectId) return;
    setProjectId(projectId, sessionId);
    setView("chat");
    if (!changes) return;
    chooseReview(projectId, sessionId, selectionValue(changes));
    openInspector("changes");
  };
}

const OPEN_KEY = "capsule.channel";
function remembered(): string | undefined {
  try { return localStorage.getItem(OPEN_KEY) ?? undefined; } catch { return undefined; }
}

export function ChannelsProvider({ children }: { children: ReactNode }) {
  const { api, refresh, setNotice, setView } = useWorkspace();
  const [channels, setChannels] = useState<ChannelView[]>();
  const [openId, setOpenId] = useState(remembered);
  const manages = api.isDesktop !== false, writable = manages || (api.remoteMode === "control" && api.channelPosts === true);
  useBoardReads(() => api.listChannels?.(), setChannels);

  const [target, setTarget] = useState<number>();
  const landed = useCallback(() => setTarget(undefined), []);
  const open = useCallback((id: string | undefined, thread?: number) => {
    setOpenId(id);
    setTarget(thread);
    setView("channels");
    try { if (id) localStorage.setItem(OPEN_KEY, id); else localStorage.removeItem(OPEN_KEY); } catch { /* It is only where the page opens next time. */ }
  }, [setView]);
  /* A desktop notification was chosen. */
  useEffect(() => api.on("state", (payload) => {
    const { command, id, thread } = payload as { command?: string; id?: string; thread?: number };
    if (command === "open-channel" && id) open(id, thread);
  }), [api, open]);
  const place = useCallback((view: ChannelView) => setChannels((current = []) => current.some((item) => item.channel.id === view.channel.id)
    ? current.map((item) => item.channel.id === view.channel.id ? view : item) : [view, ...current]), []);

  const create = useCallback(async (input: CreateChannelInput) => {
    const view = await api.createChannel(input);
    place(view);
    open(view.channel.id);
    await refresh();
  }, [api, place, open, refresh]);
  const apply = useCallback(async (id: string, op: ChannelOp) => {
    try {
      place(await api.updateChannel(id, op));
      if (op.type === "add") await refresh();
      return true;
    } catch (error) {
      setNotice(formatUserError(error));
      return false;
    }
  }, [api, place, refresh, setNotice]);
  const remove = useCallback(async (id: string) => {
    try {
      await api.deleteChannel(id);
      setChannels((current) => current?.filter((item) => item.channel.id !== id));
      open(undefined);
    } catch (error) { setNotice(formatUserError(error)); }
  }, [api, open, setNotice]);

  const value = useMemo(() => ({ writable, manages, channels, openId, open, target, landed, create, apply, remove }), [writable, manages, channels, openId, open, target, landed, create, apply, remove]);
  return <ChannelsContext.Provider value={value}>{children}</ChannelsContext.Provider>;
}
