import { useCallback, useEffect, useMemo, useRef } from "react";
import { isThreadUnread, threadShelf, type Run, type Session, type ThreadTriageAction } from "@capsule/shared";
import { formatUserError } from "./errors";
import { latestSidebarRuns, threadActivityAt } from "./sidebar";
import { useToasts } from "./toasts";
import { useWorkspace } from "./workspace";

type RunSummary = Pick<Run, "status" | "createdAt" | "completedAt" | "updatedAt">;

/**
 * Where "Settle and next" goes: what wants the person most, after this one.
 *
 * A decision first, then an unread finish, then a failure, newest turn first
 * in each. Shelved threads are not next. Nothing waiting returns undefined and
 * the caller stays put rather than jumping somewhere arbitrary.
 */
export function waitingThreads(
  sessions: readonly Session[],
  latest: ReadonlyMap<string, RunSummary>,
  now = Date.now(),
): Session[] {
  const rank = (session: Session): number | undefined => {
    const run = latest.get(session.id);
    if (run?.status === "approval_required" || run?.status === "blocked") return 0;
    if (threadShelf(session, now) !== "active") return undefined;
    if (isThreadUnread(session, run)) return run?.status === "failed" ? 2 : 1;
    return undefined;
  };
  return sessions.flatMap((session) => {
    const value = session.state === "active" ? rank(session) : undefined;
    return value === undefined ? [] : [{ session, value, at: threadActivityAt(session, latest.get(session.id)) }];
  }).sort((a, b) => a.value - b.value || b.at.localeCompare(a.at)).map(({ session }) => session);
}

/** The one after the open thread, so asking again goes through all that wait. */
export function afterThread(waiting: readonly Session[], openId: string | undefined): Session | undefined {
  const next = waiting[(waiting.findIndex((session) => session.id === openId) + 1) % waiting.length];
  return next?.id === openId ? undefined : next;
}

/** When a conversation wakes, to read after "until". `compact` gives the weekday for "tomorrow", to stand on its own. */
export function formatWakeTime(iso: string, now = new Date(), timeFormat?: "system" | "12h" | "24h", compact = false): string {
  const at = new Date(iso);
  const hour12 = timeFormat === "12h" ? true : timeFormat === "24h" ? false : undefined;
  const time = at.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit", hour12 });
  if (at.toDateString() === now.toDateString()) return time;
  const tomorrow = new Date(now);
  tomorrow.setDate(now.getDate() + 1);
  if (!compact && at.toDateString() === tomorrow.toDateString()) return `tomorrow ${time}`;
  const withinWeek = at.getTime() - now.getTime() < 6 * 86_400_000;
  const day = at.toLocaleDateString(undefined, withinWeek ? { weekday: "short" } : { month: "short", day: "numeric" });
  return `${day} ${time}`;
}

/** The person's triage of threads, as one set of actions every surface shares. */
export function useThreadTriage() {
  const { api, sessions, projectRuns, setProjectId, setView, setNotice, settings } = useWorkspace();
  const toasts = useToasts();
  const writable = api.isDesktop !== false || api.remoteMode === "control";
  const latest = useMemo(() => latestSidebarRuns(projectRuns ?? []), [projectRuns]);

  const apply = useCallback(async (id: string, action: ThreadTriageAction): Promise<Session | undefined> => {
    if (!writable) return undefined;
    try {
      return await api.triageSession(id, action);
    } catch (error) {
      setNotice(formatUserError(error));
      return undefined;
    }
  }, [api, writable, setNotice]);

  const titleOf = useCallback((id: string) => sessions.find((item) => item.id === id)?.title ?? "conversation", [sessions]);

  const open = useCallback((target: Session) => {
    setProjectId(target.projectId, target.id);
    setView("chat");
  }, [setProjectId, setView]);

  const settle = useCallback(async (id: string, options: { advance?: boolean } = {}) => {
    const next = options.advance ? waitingThreads(sessions, latest).find((session) => session.id !== id) : undefined;
    if (!(await apply(id, { kind: "settle" }))) return;
    toasts.show({
      key: `triage:${id}`,
      tone: "success",
      title: `Settled “${titleOf(id)}”`,
      detail: options.advance && !next ? "Nothing else is waiting for you." : undefined,
      action: { label: "Undo", undo: true, run: () => void apply(id, { kind: "unsettle" }) },
    });
    if (next) open(next);
  }, [apply, latest, open, sessions, titleOf, toasts]);

  const openNext = useCallback((from: string | undefined) => {
    const next = afterThread(waitingThreads(sessions, latest), from);
    if (next) open(next);
    else toasts.show({ key: "triage:none", title: "Nothing else is waiting for you." });
  }, [latest, open, sessions, toasts]);

  const snooze = useCallback(async (id: string, until: Date | string) => {
    const iso = typeof until === "string" ? until : until.toISOString();
    if (!(await apply(id, { kind: "snooze", until: iso }))) return;
    toasts.show({
      key: `triage:${id}`,
      tone: "success",
      title: `Snoozed until ${formatWakeTime(iso, new Date(), settings?.timeFormat)}`,
      detail: titleOf(id),
      action: { label: "Undo", undo: true, run: () => void apply(id, { kind: "wake" }) },
    });
  }, [apply, settings?.timeFormat, titleOf, toasts]);

  return {
    writable,
    latest,
    settle,
    openNext,
    unsettle: (id: string) => apply(id, { kind: "unsettle" }),
    snooze,
    wake: (id: string) => apply(id, { kind: "wake" }),
    mute: (id: string, muted: boolean) => apply(id, { kind: muted ? "mute" : "unmute" }),
    markUnread: (id: string) => apply(id, { kind: "unread" }),
    markRead: (id: string) => apply(id, { kind: "viewed" }),
    isUnread: (session: Session) => isThreadUnread(session, latest.get(session.id)),
  };
}

/**
 * Marks the thread on screen read while the window has focus: on opening it,
 * on focus returning, and when one of its turns finishes in front of you.
 * A read-only viewer never writes; it only reads the desktop's state.
 */
export function useMarkThreadViewed(visible: boolean) {
  const { api, session, projectRuns } = useWorkspace();
  const writable = api.isDesktop !== false || api.remoteMode === "control";
  const run = useMemo(() => session && projectRuns ? latestSidebarRuns(projectRuns).get(session.id) : undefined, [projectRuns, session]);
  const latestFinish = run ? `${run.id}:${run.status}` : "";
  const sent = useRef<string>("");
  // Leaving and coming back is a fresh visit, so one marked unread meanwhile is read again.
  useEffect(() => { sent.current = ""; }, [session?.id]);
  useEffect(() => {
    if (!writable || !visible || !session) return;
    const mark = () => {
      if (!document.hasFocus() || document.visibilityState !== "visible") return;
      if (!isThreadUnread(session, run)) return;
      const key = `${session.id}:${latestFinish}`;
      if (sent.current === key) return;
      sent.current = key;
      void api.triageSession(session.id, { kind: "viewed" }).catch(() => { sent.current = ""; });
    };
    mark();
    window.addEventListener("focus", mark);
    document.addEventListener("visibilitychange", mark);
    return () => {
      window.removeEventListener("focus", mark);
      document.removeEventListener("visibilitychange", mark);
    };
  }, [api, latestFinish, run, session, visible, writable]);
}
