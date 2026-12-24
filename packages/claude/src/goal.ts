import { open, readdir } from "node:fs/promises";
import path from "node:path";
import type { SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import type { ReportedGoal } from "@capsule/shared";
import { configFolder } from "./saved-session.js";

/** A goal Claude works toward. It checks after each stop and carries on while the goal is not met. */
export interface ClaudeGoal {
  objective: string;
  setAt: number;
  checks: number;
  lastCheck?: string;
  /** Claude gave the goal up over an error, in its words. */
  dropped?: string;
}

const SET = "Goal set: ";
const DROPPED = "Goal cleared after an unrecoverable error (";
const FEEDBACK = "Stop hook feedback:\n";
/** The outcome is among the last things written; this bounds the read of a long conversation. */
const TAIL_BYTES = 1024 * 1024;

/** The words of a reply Claude Code wrote itself, without the model. */
export function localReply(message: SDKMessage): string | undefined {
  if (message.type !== "assistant" || message.parent_tool_use_id !== null || message.message.model !== "<synthetic>") return undefined;
  return message.message.content.flatMap((block) => block.type === "text" ? [block.text] : []).join("").trim();
}

/** Claude Code confirming the goal, which the conversation shows in its own way. */
export function confirmsGoal(message: SDKMessage): boolean {
  return localReply(message)?.startsWith(SET) === true;
}

/** What this message says about the goal; undefined when it says nothing. */
export function goalProgress(goal: ClaudeGoal, message: SDKMessage): ClaudeGoal | undefined {
  if (message.type === "system" && message.subtype === "informational" && message.content.startsWith(DROPPED)) {
    return { ...goal, dropped: message.content };
  }
  if (message.type !== "user" || message.parent_tool_use_id !== null || message.isSynthetic !== true) return undefined;
  const { content } = message.message;
  const text = typeof content === "string" ? content : content.flatMap((block) => block.type === "text" ? [block.text] : []).join("");
  const opening = `${FEEDBACK}[${goal.objective}]: `;
  if (!text.startsWith(opening)) return undefined;
  return { ...goal, checks: goal.checks + 1, lastCheck: text.slice(opening.length).trim().slice(0, 2_000) || undefined };
}

export function reportedGoal(goal: ClaudeGoal, status: ReportedGoal["status"], lastCheck = goal.lastCheck): ReportedGoal {
  return { objective: goal.objective, status, ...(goal.checks ? { checks: goal.checks } : {}), ...(lastCheck ? { lastCheck } : {}) };
}

/**
 * How Claude judged the goal. The connection says only that Claude stopped
 * working on it; whether it was met or given up on is in the saved
 * conversation. Undefined when that can't be read.
 */
export async function savedOutcome(goal: ClaudeGoal, sessionId: string, cwd: string, env: NodeJS.ProcessEnv): Promise<{ met: boolean; reason?: string } | undefined> {
  const projects = path.join(configFolder(env, cwd), "projects");
  // The conversation may be written a moment after the reply that ends it.
  for (let attempt = 0; attempt < 5; attempt += 1) {
    if (attempt) await new Promise((resolve) => setTimeout(resolve, 100));
    for (const folder of await readdir(projects).catch(() => [])) {
      const text = await readTail(path.join(projects, folder, `${sessionId}.jsonl`));
      const outcome = text && lastOutcome(goal, text);
      if (outcome) return outcome;
    }
  }
  return undefined;
}

async function readTail(file: string): Promise<string | undefined> {
  const handle = await open(file).catch(() => undefined);
  if (!handle) return undefined;
  try {
    const { size } = await handle.stat();
    const length = Math.min(size, TAIL_BYTES);
    const { buffer, bytesRead } = await handle.read(Buffer.alloc(length), 0, length, size - length);
    return buffer.toString("utf8", 0, bytesRead);
  } catch { return undefined; }
  finally { await handle.close(); }
}

function lastOutcome(goal: ClaudeGoal, text: string): { met: boolean; reason?: string } | undefined {
  for (const line of text.split("\n").reverse()) {
    if (!line.includes('"goal_status"')) continue;
    try {
      const { attachment, timestamp } = JSON.parse(line) as { attachment?: Record<string, unknown>; timestamp?: string };
      // `sentinel` marks a goal set or cleared, not one judged.
      if (attachment?.type !== "goal_status" || attachment.sentinel || attachment.condition !== goal.objective) continue;
      if (Date.parse(timestamp ?? "") < goal.setAt) return undefined;
      if (attachment.met !== true && attachment.failed !== true) continue;
      return { met: attachment.met === true, ...(typeof attachment.reason === "string" && attachment.reason.trim() ? { reason: attachment.reason.trim().slice(0, 2_000) } : {}) };
    } catch { /* The first line of a tail is usually half a line. */ }
  }
  return undefined;
}
