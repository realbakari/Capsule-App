import { useCallback, useEffect, useRef, useState } from "react";
import { approvalNotice, isThreadQuiet, noticeChannels, queueGoesOn, runNotice, saidBy, threadShelf, toastText, type ChannelNews, type Notice, type Run } from "@capsule/shared";
import { settledRuns } from "../../lib/background-activity";
import { useToasts } from "../../lib/toasts";
import { useWorkspace } from "../../lib/workspace";
import { useChannels } from "../channels/Channels";

const TONE: Record<Notice["kind"], "info" | "success" | "error"> = {
  finished: "success",
  failed: "error",
  "usage-limit": "error",
  "needs-approval": "info",
  question: "info",
  "long-command": "info",
  message: "info",
  "snooze-ended": "info",
};

/**
 * Another thread's news, while you are in the app: a toast you can open. The
 * toast's live region is also what a screen reader announces. With the window
 * in the background, the desktop notification carries it instead; the shared
 * notice policy decides which.
 *
 * When the policy draws no toast (in-app notifications off, a settled thread,
 * the window in the background) a screen reader still hears another thread's
 * news through a polite live region. A snoozed thread stays quiet, and the
 * thread on screen announces its own.
 */
export function BackgroundActivity() {
  const { api, approvals, projectRuns, sessions, sessionId, view, setProjectId, setView, settings } = useWorkspace();
  const toasts = useToasts();
  const seenRuns = useRef<Map<string, Pick<Run, "status">> | undefined>(undefined);
  const seenApprovals = useRef<Set<string> | undefined>(undefined);
  const since = useRef(new Date().toISOString());
  const mountedAt = useRef(since.current);
  const { channels, open, openId } = useChannels();
  /* The thread on screen, or the ones whose work the channel on screen shows. One string, so it only changes when they do. */
  const onScreen = (view === "chat" ? [sessionId] : view === "channels" ? channels?.find((item) => item.channel.id === openId)?.channel.members.map((member) => member.sessionId) ?? [] : []).filter(Boolean).join();
  const [announcement, setAnnouncement] = useState<{ id: number; texts: string[] }>({ id: 0, texts: [] });
  /* News since the last render: one update can bring several, and all of them are read. */
  const unread = useRef<string[]>([]);
  useEffect(() => { unread.current = []; }, [announcement]);

  /** Read by a screen reader when nothing is drawn. A new node each time, so the same words twice are still read twice. */
  const announce = (text: { title: string; detail?: string }) => {
    const texts = [...unread.current, text.detail ? `${text.title}. ${text.detail}` : text.title];
    unread.current = texts;
    setAnnouncement((previous) => ({ id: previous.id + 1, texts }));
  };

  const tell = useCallback((threadId: string | undefined, notice: Pick<Notice, "kind" | "detail">) => {
    const session = sessions.find((entry) => entry.id === threadId);
    if (!session || session.state !== "active" || !settings) return;
    const seen = onScreen.split(",").includes(session.id);
    const focus = !document.hasFocus() ? "background" : seen ? "thread" : "app";
    const shelf = threadShelf(session);
    const text = toastText({ ...notice, threadTitle: session.title });
    if (!noticeChannels(notice.kind, focus, settings, isThreadQuiet(session)).toast) {
      if (!seen && !session.muted && shelf !== "snoozed") announce(text);
      return;
    }
    toasts.show({
      key: `activity:${session.id}`,
      tone: TONE[notice.kind],
      title: text.title,
      detail: text.detail,
      timeoutMs: notice.kind === "needs-approval" || notice.kind === "question" ? 15_000 : undefined,
      action: { label: "Open", run: () => { setProjectId(session.projectId, session.id); setView("chat"); } },
    });
  }, [onScreen, sessions, setProjectId, setView, settings, toasts]);
  /* An agent wrote in a channel that is not on screen: its words, in a bubble that opens the thread. */
  const hear = (said: ChannelNews) => {
    const seen = onScreen.split(",").includes(said.sessionId);
    const text = { title: saidBy(said), detail: said.text };
    if (!settings || seen) return;
    if (!noticeChannels("message", document.hasFocus() ? "app" : "background", settings).toast) return announce(text);
    toasts.show({
      ...text, key: `activity:${said.sessionId}`, timeoutMs: said.asks ? 15_000 : 8_000,
      from: { name: said.from, harnessId: said.harnessId, place: `#${said.channel}`, asks: said.asks },
      action: { label: said.thread ? "Open the thread" : "Open the channel", run: () => open(said.channelId, said.thread) },
    });
  };
  // Read through a ref, so a renamed thread or a settings change is not mistaken for news.
  const tellRef = useRef(tell);
  tellRef.current = tell;
  const hearRef = useRef(hear);
  hearRef.current = hear;

  useEffect(() => {
    const previous = seenRuns.current;
    seenRuns.current = new Map(projectRuns.map((run) => [run.id, { status: run.status }]));
    const checkpoint = since.current;
    since.current = new Date().toISOString();
    if (!previous) return;
    for (const run of settledRuns(previous, projectRuns, checkpoint)) {
      const notice = runNotice(run);
      if (!notice) continue;
      if (notice.kind !== "finished") { tellRef.current(run.sessionId, notice); continue; }
      // With another message queued the thread goes on by itself, so this is not its end.
      void api.getFollowUps(run.sessionId).catch(() => undefined).then((next) => { if (!next || !queueGoesOn(next)) tellRef.current(run.sessionId, notice); });
    }
  }, [projectRuns]);

  useEffect(() => {
    const pending = approvals.filter((approval) => approval.status === "pending");
    const previous = seenApprovals.current;
    seenApprovals.current = new Set(pending.map((approval) => approval.id));
    if (!previous) return;
    for (const approval of pending) {
      // The first load lists approvals already waiting; the sidebar shows those, they are not news.
      if (previous.has(approval.id) || approval.createdAt <= mountedAt.current) continue;
      tellRef.current(approval.sessionId, approvalNotice(approval));
    }
  }, [approvals]);

  useEffect(() => {
    const off = api.on("state", (payload) => {
      const event = payload as { command?: string; sessionId?: string; detail?: string; said?: ChannelNews } | undefined;
      if (event?.said) hearRef.current(event.said);
      if (event?.command === "long-command") tellRef.current(event.sessionId, { kind: "long-command", detail: event.detail });
    });
    return () => { off(); };
  }, [api]);

  // Opening the thread is reading the news; its toast has nothing left to say.
  useEffect(() => {
    if (onScreen) for (const id of onScreen.split(",")) toasts.dismissKey(`activity:${id}`);
  }, [onScreen, toasts]);

  return (
    <div className="sr-only" role="status" aria-live="polite" data-background-announcer="">
      {announcement.texts.map((text, index) => <p key={`${announcement.id}:${index}`}>{text}</p>)}
    </div>
  );
}
