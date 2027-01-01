import type { MessageAttachment } from "./types.js";
import { boundedText as text } from "./values.js";

/**
 * Follow-ups belong to a conversation, not to whatever the window shows.
 *
 * A prompt sent while a turn runs waits in its conversation's queue, and a
 * turn stopped by a usage limit can be scheduled to go again when the limit
 * lifts. The engine keeps both and sends them when the conversation is free,
 * so they go out in a thread nobody is looking at, or with the window closed.
 */

export interface QueuedPrompt {
  id: string;
  content: string;
  attachments: MessageAttachment[];
  skillId?: string;
  /** Queued from a paired device; see `AgentMessage.outside`. */
  outside?: true;
  /** Queued by Capsule or a hook, not by a person; see `AgentMessage.automatic`. */
  automatic?: true;
  createdAt: string;
  /** Set by the engine on a scheduled resume: the stopped run it continues. It goes even while the queue is held. */
  resumeOf?: string;
}

export interface ScheduledResume {
  /** The run that stopped on the limit, so the same stop is not scheduled twice. */
  runId: string;
  prompt: string;
  /** The stopped turn's files, so the resumed prompt is the same turn again. */
  attachments?: MessageAttachment[];
  skillId?: string;
  /** Epoch milliseconds. */
  at: number;
}

/** Whether the next queued message goes out by itself once a turn has finished. */
export const queueGoesOn = (state: Pick<FollowUps, "queue" | "held">): boolean => state.queue.length > 0 && !state.held;

export interface FollowUps {
  queue: QueuedPrompt[];
  resume?: ScheduledResume;
  /** Chosen while a turn runs: the model the agent takes on before the next message goes, queued or not. */
  model?: string;
  /** Why the next queued prompt could not be sent; it stays first in line and is retried. */
  blocked?: string;
  /**
   * Why the queue waits for the person: the last turn was stopped or did not
   * finish, so sending the next prompt on its own could build on a broken
   * turn. Only the person's own send or a release lets it go.
   */
  held?: string;
  /** The turn these were written for is gone, or one was typed on a locked computer, so a new prompt does not let them go; only a release does. */
  orphaned?: boolean;
}

export type FollowUpPrompt = Pick<QueuedPrompt, "content" | "attachments" | "skillId" | "outside" | "automatic">;

export type FollowUpOp =
  /** `before` puts it ahead of that queued prompt, or at the end once that one has gone. */
  | { type: "add"; prompt: FollowUpPrompt; before?: string }
  | { type: "remove"; id: string }
  | { type: "move"; id: string; direction: "up" | "down" }
  | { type: "schedule"; resume: ScheduledResume }
  | { type: "cancel-resume" }
  /** Rewrite a queued prompt where it stands in line. */
  | { type: "replace"; id: string; prompt: FollowUpPrompt }
  /** Let a held queue go. With an id, that prompt moves to the front and goes first. */
  | { type: "release"; id?: string }
  /** The model for the next message. Without one, it stays as it is. */
  | { type: "model"; model?: string };

export const FOLLOW_UP_LIMIT = 20;
export const EMPTY_FOLLOW_UPS: FollowUps = { queue: [] };

export function enqueuePrompt(queue: QueuedPrompt[], prompt: FollowUpPrompt, now = new Date()): { queue: QueuedPrompt[]; accepted: boolean } {
  if (queue.length >= FOLLOW_UP_LIMIT) return { queue, accepted: false };
  return { queue: [...queue, queuedPrompt(prompt, now)], accepted: true };
}

/** A prompt for the queue. The limit is on what the person adds, never on what comes back to it. */
export function queuedPrompt(prompt: FollowUpPrompt, now = new Date()): QueuedPrompt {
  return { ...prompt, id: `queued-${now.getTime()}-${Math.random().toString(36).slice(2, 8)}`, createdAt: now.toISOString() };
}

export function removeQueued(queue: QueuedPrompt[], id: string): QueuedPrompt[] {
  return queue.filter((item) => item.id !== id);
}

export function moveQueued(queue: QueuedPrompt[], id: string, direction: "up" | "down"): QueuedPrompt[] {
  const index = queue.findIndex((item) => item.id === id);
  const target = direction === "up" ? index - 1 : index + 1;
  if (index < 0 || target < 0 || target >= queue.length) return queue;
  const next = [...queue];
  [next[index], next[target]] = [next[target]!, next[index]!];
  return next;
}

/** Apply one change. Throws with a message a person can act on when it cannot apply. */
export function applyFollowUpOp(state: FollowUps, op: FollowUpOp, now = new Date()): FollowUps {
  switch (op.type) {
    case "add": {
      const result = enqueuePrompt(state.queue, op.prompt, now);
      if (!result.accepted) throw new Error("The follow-up queue is full. Wait for the running turn or remove a queued message.");
      const at = op.before === undefined ? -1 : result.queue.findIndex((item) => item.id === op.before);
      if (at < 0) return { ...state, queue: result.queue };
      const added = result.queue.at(-1)!;
      return { ...state, queue: [...result.queue.slice(0, at), added, ...result.queue.slice(at, -1)] };
    }
    case "remove": {
      const queue = removeQueued(state.queue, op.id);
      // Removing the prompt that was stuck clears the reason it was stuck.
      return { ...state, queue, ...(state.queue[0]?.id === op.id ? { blocked: undefined } : {}), ...(queue.length === 0 ? { held: undefined, orphaned: undefined } : {}) };
    }
    case "move":
      return { ...state, queue: moveQueued(state.queue, op.id, op.direction) };
    case "schedule":
      return { ...state, resume: op.resume };
    case "cancel-resume":
      // Dismissing the plan also dismisses why it stopped.
      return { ...state, resume: undefined, blocked: undefined };
    case "replace": {
      if (!state.queue.some((item) => item.id === op.id)) throw new Error("That queued message has already been sent.");
      return { ...state, queue: state.queue.map((item) => item.id === op.id ? { ...item, ...op.prompt, skillId: op.prompt.skillId, outside: op.prompt.outside, automatic: op.prompt.automatic } : item) };
    }
    case "release": {
      const chosen = op.id === undefined ? undefined : state.queue.find((item) => item.id === op.id);
      if (op.id !== undefined && !chosen) throw new Error("That queued message has already been sent.");
      return { ...state, queue: chosen ? [chosen, ...state.queue.filter((item) => item !== chosen)] : state.queue, held: undefined, orphaned: undefined };
    }
    case "model":
      return { ...state, model: op.model };
  }
}

/** At most 8 files, each with a name and a path. Whether they exist is for the host to check. Undefined for anything malformed. */
export function readAttachments(value: unknown): MessageAttachment[] | undefined {
  if (!Array.isArray(value) || value.length > 8) return undefined;
  const out: MessageAttachment[] = [];
  for (const item of value) {
    const row = item as Partial<MessageAttachment> | null;
    if (!row || typeof row.path !== "string" || typeof row.name !== "string") return undefined;
    out.push(row as MessageAttachment);
  }
  return out;
}

function readPrompt(value: unknown): FollowUpPrompt | undefined {
  const prompt = value as Record<string, unknown> | null;
  const content = text(prompt?.content, 2_000_000);
  const files = readAttachments(prompt?.attachments ?? []);
  const skillId = prompt?.skillId === undefined ? undefined : text(prompt.skillId, 512);
  if (content === undefined || !files || (prompt?.skillId !== undefined && skillId === undefined)) return undefined;
  if (!content.trim() && files.length === 0) return undefined;
  return { content, attachments: files, ...(skillId ? { skillId } : {}), ...(prompt?.outside === true ? { outside: true as const } : {}) };
}

/** Validate an op that arrived over IPC. Returns undefined for anything malformed. */
export function readFollowUpOp(value: unknown): FollowUpOp | undefined {
  const op = value as Record<string, unknown> | null;
  if (!op || typeof op !== "object") return undefined;
  switch (op.type) {
    case "add": {
      const prompt = readPrompt(op.prompt);
      const before = text(op.before, 256);
      return prompt ? { type: "add", prompt, ...(before ? { before } : {}) } : undefined;
    }
    case "remove": {
      const id = text(op.id, 256);
      return id ? { type: "remove", id } : undefined;
    }
    case "move": {
      const id = text(op.id, 256);
      return id && (op.direction === "up" || op.direction === "down") ? { type: "move", id, direction: op.direction } : undefined;
    }
    case "schedule": {
      const resume = op.resume as Record<string, unknown> | null;
      const runId = text(resume?.runId, 256);
      const prompt = text(resume?.prompt, 2_000_000);
      const files = readAttachments(resume?.attachments ?? []);
      const skillId = text(resume?.skillId, 512);
      const at = resume?.at;
      if (!runId || !prompt?.trim() || !files || typeof at !== "number" || !Number.isFinite(at)) return undefined;
      return { type: "schedule", resume: { runId, prompt, attachments: files, ...(skillId ? { skillId } : {}), at } };
    }
    case "cancel-resume":
      return { type: "cancel-resume" };
    case "replace": {
      const id = text(op.id, 256);
      const prompt = readPrompt(op.prompt);
      return id && prompt ? { type: "replace", id, prompt } : undefined;
    }
    case "release": {
      if (op.id === undefined) return { type: "release" };
      const id = text(op.id, 256);
      return id ? { type: "release", id } : undefined;
    }
    case "model": {
      if (op.model === undefined) return { type: "model" };
      const model = text(op.model, 4096)?.trim();
      return model ? { type: "model", model } : undefined;
    }
    default:
      return undefined;
  }
}

/** Parse a stored record, dropping anything that is not a follow-up. */
export function readFollowUps(raw: string | undefined): FollowUps {
  if (!raw) return { queue: [] };
  try {
    const parsed = JSON.parse(raw) as Partial<FollowUps> | null;
    const queue = Array.isArray(parsed?.queue)
      ? parsed.queue.filter((item): item is QueuedPrompt => Boolean(item && typeof item.id === "string" && typeof item.content === "string" && Array.isArray(item.attachments) && typeof item.createdAt === "string"))
      : [];
    const resume = parsed?.resume && typeof parsed.resume.runId === "string" && typeof parsed.resume.prompt === "string" && typeof parsed.resume.at === "number" ? parsed.resume : undefined;
    return { queue, ...(resume ? { resume } : {}), ...(typeof parsed?.model === "string" ? { model: parsed.model } : {}), ...(typeof parsed?.blocked === "string" ? { blocked: parsed.blocked } : {}), ...(typeof parsed?.held === "string" ? { held: parsed.held, ...(parsed.orphaned === true ? { orphaned: true } : {}) } : {}) };
  } catch {
    return { queue: [] };
  }
}
