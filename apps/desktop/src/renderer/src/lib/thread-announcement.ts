import type { RunStatus } from "@capsule/shared";
import { spokenText } from "./spoken-text";

/** What a screen reader is told about the open thread: its latest turn and what waits on the user. */
export interface ThreadActivity {
  threadId?: string;
  /** The thread's newest run. */
  run?: { id: string; status: RunStatus };
  /** That run's answer, when the person wants it read out. */
  reply?: string;
  /** Requests waiting on the user, each with the sentence that names it. */
  requests: ReadonlyArray<{ id: string; question: boolean; agent: string; action: string }>;
}

export interface ThreadAnnouncementMemory {
  threadId?: string;
  run?: { id: string; status: RunStatus };
  requests: ReadonlySet<string>;
}

const OUTCOME: Partial<Record<RunStatus, string>> = {
  completed: "Reply finished.",
  failed: "The turn failed.",
  cancelled: "The turn stopped.",
  blocked: "The turn was blocked.",
};

/** About a minute of speech. The rest is in the conversation. */
const REPLY_LIMIT = 900;

/** A finished reply as one passage, cut at a sentence when it is long. */
export function spokenReply(markdown: string): string {
  const text = spokenText(markdown).replace(/\s*\n\s*/g, " ");
  if (text.length <= REPLY_LIMIT) return text;
  const start = text.slice(0, REPLY_LIMIT);
  const end = Math.max(start.lastIndexOf(". "), start.lastIndexOf("? "), start.lastIndexOf("! "));
  return `${end > REPLY_LIMIT / 2 ? start.slice(0, end + 1) : `${start.slice(0, start.lastIndexOf(" "))}…`} The reply goes on.`;
}

/**
 * The next sentence for the thread's live region, or none. Only changes are
 * spoken: a turn that settles while watched, a request that newly waits. The
 * first look at a thread is a silent baseline, so opening one says nothing.
 */
export function nextThreadAnnouncement(previous: ThreadAnnouncementMemory | undefined, next: ThreadActivity): { memory: ThreadAnnouncementMemory; text?: string } {
  const memory: ThreadAnnouncementMemory = { threadId: next.threadId, run: next.run, requests: new Set(next.requests.map((request) => request.id)) };
  if (!previous || previous.threadId !== next.threadId) return { memory };
  const said: string[] = [];
  const run = next.run;
  // A run seen working that has now settled. One first seen settled is history loading in.
  const outcome = run && OUTCOME[run.status];
  if (outcome && previous.run?.id === run.id && !OUTCOME[previous.run.status]) said.push(run.status === "completed" && next.reply ? `${outcome} ${spokenReply(next.reply)}` : outcome);
  const fresh = next.requests.filter((request) => !previous.requests.has(request.id));
  if (fresh.length === 1) {
    const request = fresh[0]!;
    if (request.question) said.push(`${request.agent} asked a question.`);
    else if (request.action.trimEnd().endsWith("?")) said.push(`${request.agent} needs approval. ${request.action}`);
    else said.push(`${request.agent} needs approval to ${request.action}.`);
  } else if (fresh.length > 1) said.push(`${fresh.length} requests are waiting for you.`);
  return { memory, text: said.length ? said.join(" ") : undefined };
}
