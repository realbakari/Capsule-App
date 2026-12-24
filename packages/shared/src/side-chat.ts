import { finalMessages } from "./composer-context.js";
import { toolLines } from "./thread-markdown.js";
import type { ChatMessage, Run, RunEvent, Session } from "./types.js";

/*
 * A side chat: a question asked beside a conversation while its agent works.
 *
 * It is a temporary thread with a parent. It reads the parent and never writes
 * to it, it asks before any edit or command, and it is in no list of
 * conversations. Keeping it saves the thread, which makes it an ordinary one.
 */

export const SIDE_CHAT_TITLE = "Side chat";

/** A temporary thread beside another. One that was kept is an ordinary conversation. */
export function isSideChat(session: Pick<Session, "origin" | "temporary"> | undefined): boolean {
  return session?.origin?.kind === "side" && session.temporary === true;
}

/** `/side` or `/btw`, and the question after it; undefined when the text is anything else. */
export function sideChatCommand(text: string): { question: string } | undefined {
  const match = /^\/(?:side|btw)(?=\s|$)\s*([\s\S]*)$/iu.exec(text.trim());
  return match ? { question: match[1]!.trim() } : undefined;
}

const FIRST_LIMIT = 32_000;
const UPDATE_LIMIT = 12_000;
/** The work under way is a list of steps; the newest say what is happening now. */
const STEP_LIMIT = 30;

const RULES = [
  "You are answering in a side chat beside a main conversation. Another agent works in that conversation, perhaps right now and in this same folder.",
  "Answer the question. Read whatever you need, but do not edit files or run commands that change anything unless the person asks for exactly that here, and do not continue or redo the main conversation's work.",
].join(" ");

export interface SideChatParent {
  title: string;
  messages: readonly ChatMessage[];
  /** The parent's turn in progress, if one is, with its events. */
  active?: { run: Pick<Run, "id" | "status">; events: readonly RunEvent[] };
}

/** The newest entries that fit, in their own order; one entry too long on its own keeps its end. */
function newestThatFit(entries: readonly string[], limit: number): { text: string; omitted: boolean } {
  const kept: string[] = [];
  let room = limit;
  for (let index = entries.length - 1; index >= 0; index -= 1) {
    const entry = entries[index]!;
    if (entry.length > room) {
      if (!kept.length) kept.unshift(`…${entry.slice(entry.length - room)}`);
      return { text: kept.join("\n\n"), omitted: true };
    }
    kept.unshift(entry);
    room -= entry.length + 2;
  }
  return { text: kept.join("\n\n"), omitted: false };
}

/**
 * What a side chat's agent is told about the main conversation ahead of a
 * question: all of it the first time, and from then on what happened since the
 * last question. Empty when there is nothing new to say.
 */
export function sideChatContext(parent: SideChatParent, since?: string): string {
  const first = since === undefined;
  // A turn answers after it starts, so a reply counts by its own time, not its prompt's.
  const messages = finalMessages(parent.messages.filter((message) => message.role !== "system"))
    .filter((message) => message.content.trim() && (first || message.createdAt > since));
  const entries = messages.map((message) => `${message.role === "user" ? (message.kind === "steer" ? "User (steering)" : "User") : "Agent"}: ${message.content.trim()}`);
  const { text, omitted } = newestThatFit(entries, first ? FIRST_LIMIT : UPDATE_LIMIT);
  const steps = parent.active ? toolLines(parent.active.run.id, parent.active.events).slice(-STEP_LIMIT) : [];
  const now = !parent.active ? "Its agent is not working right now."
    : parent.active.run.status === "approval_required" ? "Its agent is waiting for the person to answer a request."
      : steps.length ? "Its agent is working right now. Its latest steps, oldest first:" : "Its agent is working right now.";
  if (!first && !text && !parent.active) return "";
  return [
    `<main-conversation title=${JSON.stringify(parent.title)}>`,
    ...(first ? [RULES, ""] : ["What happened in the main conversation since the last question here:", ""]),
    ...(omitted ? ["Earlier messages were left out for length.", ""] : []),
    ...(text ? [text, ""] : []),
    now,
    ...steps.map((step) => `- ${step.title}${step.status === "failed" ? " (failed)" : step.status === "completed" ? "" : " (in progress)"}`),
    "</main-conversation>",
    "",
    "",
  ].join("\n");
}
