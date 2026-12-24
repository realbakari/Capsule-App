import { useCallback, useEffect, useRef, useSyncExternalStore } from "react";
import type { ChatMessage, Run, RunEvent } from "@capsule/shared";
import { sideChatsFor, workingRun, type SideChatState } from "../../lib/side-chats";
import { requestsFor } from "../../lib/thread-waiting";
import { useToasts } from "../../lib/toasts";
import { useWorkspace } from "../../lib/workspace";

/** The side chat beside a conversation, as it changes. */
export function useSideChat(parentId: string | undefined): SideChatState {
  const { api } = useWorkspace();
  const store = sideChatsFor(api);
  return useSyncExternalStore(store.subscribe, () => store.get(parentId), () => store.get(parentId));
}

/** Focus the panel's field once it is there. */
export function focusSideChat(): void {
  requestAnimationFrame(() => requestAnimationFrame(() => document.querySelector<HTMLTextAreaElement>(".side-chat-field")?.focus()));
}

/** Opens the side chat, and asks or drafts there what it is given. */
export function useAskOnTheSide() {
  const { api, session, openInspector, setNotice } = useWorkspace();
  const parentId = session?.id;
  return useCallback((text = "", options: { send?: boolean } = {}) => {
    if (!parentId) { setNotice("Send a message first, then ask beside the conversation."); return false; }
    const store = sideChatsFor(api);
    const { draft, asking } = store.get(parentId);
    openInspector("side");
    focusSideChat();
    if (!text.trim()) return true;
    if (options.send && asking === undefined && !workingRun(store.get(parentId))) void store.ask(parentId, text);
    // Something is already typed or being answered there: the new text joins the draft.
    else store.write(parentId, draft.trim() ? `${draft.trimEnd()}\n\n${text}` : text);
    return true;
  }, [api, openInspector, parentId, setNotice]);
}

/** Keeps the open conversation's side chat current, and says so when it needs a look while the panel shows something else. */
export function SideChatWatch() {
  const { api, session, approvals, inspectorOpen, inspectorTab, openInspector } = useWorkspace();
  const { show, dismissKey } = useToasts();
  const store = sideChatsFor(api);
  const parentId = session?.id;
  const state = useSideChat(parentId);
  const showing = inspectorOpen && inspectorTab === "side";
  useEffect(() => {
    const off = [
      api.on("message", (payload) => store.onMessage(payload as ChatMessage)),
      api.on("run", (payload) => store.onRun(payload as Run | RunEvent)),
      api.on("connection", () => { if (parentId) void store.load(parentId); }),
    ];
    if (parentId) void store.load(parentId);
    return () => off.forEach((stop) => stop());
  }, [api, store, parentId]);

  // Opening the panel answers what the note was about.
  useEffect(() => {
    if (showing) dismissKey(`side-chat:${parentId}`);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the note's own changes are not a reason to look again
  }, [showing, parentId]);

  const waiting = requestsFor(approvals, state.runs, state.side?.id)[0]?.id;
  useEffect(() => {
    if (!waiting || showing) return;
    show({ key: `side-chat:${parentId}`, tone: "info", title: "The side chat needs an answer", timeoutMs: 0, action: { label: "Open", run: () => openInspector("side") } });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- announced once per request
  }, [waiting, showing]);

  const working = workingRun(state)?.id;
  const last = useRef<{ parentId?: string; run?: string }>({});
  useEffect(() => {
    const ended = last.current.parentId === parentId && last.current.run && last.current.run !== working ? last.current.run : undefined;
    last.current = { parentId, run: working };
    const run = state.runs.find((item) => item.id === ended);
    if (!run || showing || run.status === "cancelled") return;
    show({ key: `side-chat:${parentId}`, tone: run.status === "completed" ? "info" : "error", title: run.status === "completed" ? "Answered in the side chat" : "The side chat could not answer",
      action: { label: "Open", run: () => openInspector("side") } });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a turn's end is one event
  }, [working, parentId]);
  return null;
}
