import type { CapsuleSettings } from "./runtime.js";
import type { ApprovalRequest, Run } from "./types.js";
import { reportsTarget, requestedTool, requestOperation } from "./request-operation.js";
import { isChannelTurn } from "./channels.js";
import { isTurnReview } from "./second-opinion.js";
import { detectUsageLimit, formatResetTime } from "./usage-limit.js";

/**
 * How Capsule tells you a thread did something while you were not looking.
 *
 * One table decides it for every way out of the app, so the window, the Dock
 * and the desktop notification agree:
 *
 *   on that thread     nothing; you are reading it
 *   elsewhere in app   a toast with Open, if in-app notifications are on
 *   app in background  a desktop notification that opens the thread, with
 *                      the system sound and a Dock bounce if those are on
 *
 * The per-kind switches in Settings gate only the desktop notification. A
 * toast is the window telling you, so it follows the one in-app switch.
 */
export type NoticeKind =
  | "finished"
  | "failed"
  | "usage-limit"
  | "needs-approval"
  | "question"
  | "long-command"
  | "message"
  | "snooze-ended";

/** Where the person is when it happens. */
export type NoticeFocus = "thread" | "app" | "background";

export interface NoticeChannels {
  toast: boolean;
  desktop: boolean;
  /** The system sound, played by the desktop notification so Focus modes can mute it. */
  sound: boolean;
  /** Bounce the Dock icon on macOS, flash the taskbar button on Windows. */
  attention: boolean;
}

export type NoticeSettings = Pick<
  CapsuleSettings,
  "notifyRunComplete" | "notifyApprovals" | "notifyLongCommands" | "inAppNotifications" | "notificationSound" | "bounceDockOnAttention"
>;

interface NoticeRule {
  /** The Settings switch that lets this kind out of the window. */
  setting: "notifyRunComplete" | "notifyApprovals" | "notifyLongCommands";
  /** Whether the window shows it as a toast; a woken thread already reappears in the list. */
  toast: boolean;
  /** Ranks a burst: lower is more urgent. A decision outranks a stop, which outranks a finish. */
  rank: 0 | 1 | 2;
  /** What it did, after the thread's name: "“Fix login” needs your approval". */
  verb: string;
}

const RULES: Record<NoticeKind, NoticeRule> = {
  question: { setting: "notifyApprovals", toast: true, rank: 0, verb: "has a question" },
  "needs-approval": { setting: "notifyApprovals", toast: true, rank: 0, verb: "needs your approval" },
  failed: { setting: "notifyRunComplete", toast: true, rank: 1, verb: "failed" },
  "usage-limit": { setting: "notifyRunComplete", toast: true, rank: 1, verb: "hit a usage limit" },
  "long-command": { setting: "notifyLongCommands", toast: true, rank: 1, verb: "is running a long command" },
  finished: { setting: "notifyRunComplete", toast: true, rank: 2, verb: "finished" },
  message: { setting: "notifyRunComplete", toast: true, rank: 2, verb: "has a message" },
  "snooze-ended": { setting: "notifyRunComplete", toast: false, rank: 2, verb: "is back from snooze" },
};

/**
 * `quiet` is a snoozed or settled thread. It asked to stay out of the way, so
 * only a decision it is blocked on gets through, as in the attention summary.
 */
export function noticeChannels(kind: NoticeKind, focus: NoticeFocus, settings: NoticeSettings, quiet = false): NoticeChannels {
  const rule = RULES[kind];
  if (quiet && rule.rank > 0) return { toast: false, desktop: false, sound: false, attention: false };
  const desktop = focus === "background" && settings[rule.setting];
  return {
    toast: focus === "app" && rule.toast && settings.inAppNotifications,
    desktop,
    sound: desktop && settings.notificationSound,
    attention: desktop && settings.bounceDockOnAttention && kind !== "snooze-ended",
  };
}

/** One thing to tell, before it is shaped for a toast or a desktop notification. */
export interface Notice {
  kind: NoticeKind;
  sessionId?: string;
  /** About the side chat beside that thread; opening it opens the side chat. */
  side?: boolean;
  /** A message in a channel; opening it opens the channel, at its thread. */
  channel?: { id: string; thread?: number };
  /** The conversation, or for a message who wrote it and where. */
  threadTitle: string;
  project?: string;
  /** The specifics: the question, what wants approving, why it failed, when a limit lifts. */
  detail?: string;
}

const DETAIL_LIMIT = 140;

function firstLine(text: string | undefined): string | undefined {
  const line = text?.split("\n").map((part) => part.trim()).find(Boolean);
  if (!line) return undefined;
  return line.length > DETAIL_LIMIT ? `${line.slice(0, DETAIL_LIMIT - 1)}…` : line;
}

/** What a settled run has to say, or nothing: stopping a turn yourself is not news, a channel's turn ends in a message that is, and a turn's review shows on that turn. */
export function runNotice(run: Pick<Run, "status" | "error"> & { prompt?: string; reply?: string }, now = new Date()): Pick<Notice, "kind" | "detail"> | undefined {
  switch (run.status) {
    case "completed":
      return isChannelTurn(run.prompt) || isTurnReview(run.prompt) ? undefined : { kind: "finished", detail: firstLine(run.reply) };
    case "failed": {
      const limit = detectUsageLimit(run.error, now);
      if (limit.limited) return { kind: "usage-limit", detail: limit.resetsAt ? `Resets at ${formatResetTime(limit.resetsAt, now)}` : undefined };
      return { kind: "failed", detail: firstLine(run.error) };
    }
    case "blocked":
      return { kind: "failed", detail: firstLine(run.error) ?? "A rule stopped it before it ran." };
    default:
      return undefined;
  }
}

/** A pending approval is a question when the agent asked one, and an approval otherwise. */
export function approvalNotice(approval: Pick<ApprovalRequest, "agentName" | "action" | "target" | "details">): Pick<Notice, "kind" | "detail"> {
  const question = approval.details?.questions?.[0]?.question;
  if (question) return { kind: "question", detail: firstLine(question) };
  const tool = requestedTool(approval.action);
  if (tool === approval.action) return { kind: "needs-approval", detail: firstLine(`${approval.agentName} wants to ${tool}${reportsTarget(approval) ? ` ${approval.target}` : ""}`) };
  // A title that is already a question, "Allow Bash?", says the rest by itself.
  const operation = requestOperation(approval);
  return { kind: "needs-approval", detail: firstLine(operation === approval.action ? `${approval.agentName}: ${approval.action}` : `${approval.agentName}: ${approval.action} ${operation}`) };
}

export function longCommandNotice(command: { title: string; seconds: number }): Pick<Notice, "kind" | "detail"> {
  return { kind: "long-command", detail: firstLine(`${command.title} has run for ${command.seconds} seconds without approval`) };
}

export function toastText(notice: Notice): { title: string; detail?: string } {
  if (notice.kind === "message") return { title: notice.threadTitle, detail: notice.detail };
  return { title: `“${notice.threadTitle}” ${RULES[notice.kind].verb}`, detail: notice.detail };
}

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** The thread's name leads, because "Finished" alone does not say which of a dozen threads it was. */
export function desktopText(notice: Notice): { title: string; body: string } {
  if (notice.kind === "message") return { title: notice.threadTitle, body: notice.detail ?? "New message" };
  const what = notice.detail ? `${capitalize(RULES[notice.kind].verb)}: ${notice.detail}` : capitalize(RULES[notice.kind].verb);
  return { title: notice.threadTitle, body: notice.project ? `${notice.project} · ${what}` : what };
}

/**
 * A burst of notices as one desktop notification. Five threads finishing in
 * the same second is one thing to read, not five banners. Each thread keeps
 * its latest notice, since an approval followed by a finish was answered, and
 * clicking opens the most urgent thread.
 */
export function coalesceNotices(notices: readonly Notice[]): { title: string; body: string } & Pick<Notice, "sessionId" | "side" | "channel"> & { reply?: true } | undefined {
  const byThread = new Map<string, Notice>();
  notices.forEach((notice, index) => {
    const key = notice.sessionId ? `${notice.sessionId}${notice.side ? ":side" : ""}` : `notice:${index}`;
    byThread.delete(key);
    byThread.set(key, notice);
  });
  const ordered = [...byThread.values()].sort((left, right) => RULES[left.kind].rank - RULES[right.kind].rank);
  const [first] = ordered;
  if (!first) return undefined;
  const target = { sessionId: first.sessionId, ...(first.side ? { side: true } : {}), ...(first.channel ? { channel: first.channel } : {}) };
  // An answer can be typed into it only when one conversation is waiting for the next message.
  const reply = first.sessionId && !first.side && (first.kind === "finished" || first.kind === "failed") ? { reply: true as const } : {};
  if (ordered.length === 1) return { ...desktopText(first), ...target, ...reply };
  const needYou = ordered.filter((notice) => RULES[notice.kind].rank < 2).length;
  const woke = ordered.filter((notice) => notice.kind === "snooze-ended").length;
  const messages = ordered.filter((notice) => notice.kind === "message").length;
  const finished = ordered.length - woke - messages;
  const parts = [
    finished && `${finished} conversation${finished === 1 ? "" : "s"} finished`,
    messages && `${messages} new message${messages === 1 ? "" : "s"}`,
    woke && `${woke} ${finished || messages ? woke === 1 ? "is" : "are" : "conversations are"} back from snooze`,
  ].filter(Boolean);
  const title = needYou > 0
    ? `${needYou} conversation${needYou === 1 ? " needs" : "s need"} you`
    : parts.join(", ");
  const body = ordered.map((notice) => toastText(notice).title).join(" · ");
  return { title, body, ...target };
}
