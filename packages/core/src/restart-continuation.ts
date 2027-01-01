import { goalCommand, readWake, type FollowUpPrompt, type MessageAttachment, type Run, type Session } from "@capsule/shared";

export interface InterruptedTurn {
  run: Pick<Run, "id" | "sessionId" | "prompt" | "createdAt" | "skillId">;
  /** Who was carrying the turn when the app quit, read before the keys were cleared. */
  route: "direct" | "gateway" | "local";
  /** The agent reads this prompt as a command of its own. Without it, only `/compact` is known to be one. */
  command?: boolean;
  /** The turn before it was the same prompt, cut off the same way. */
  again?: boolean;
}

export const INTERRUPTED_ERROR = "Interrupted when Capsule last quit.";

/** Older than this, an interrupted turn is history, not work to pick up. */
export const CONTINUE_WITHIN_MS = 24 * 3_600_000;

export const RESTART_PREAMBLE =
  "Capsule restarted before you finished this turn. Pick up where you left off; anything you already changed is still on disk. Before you repeat a command that changes something, check whether it already took effect.";

/**
 * Which interrupted turns to send again after a restart, as queued
 * follow-ups the person can see and remove.
 *
 * One per thread: its latest interrupted turn. Gateway turns are left alone,
 * because the Gateway may still be running them and sending again would do
 * the work twice. Archived threads and old turns are left alone too.
 */
export function continuationsAfterRestart(
  turns: readonly InterruptedTurn[],
  sessions: readonly Pick<Session, "id" | "state">[],
  attachmentsFor: (runId: string) => MessageAttachment[],
  now = Date.now(),
): Array<{ sessionId: string; runId: string; prompt: FollowUpPrompt }> {
  const active = new Set(sessions.filter((session) => session.state === "active").map((session) => session.id));
  const latest = new Map<string, InterruptedTurn>();
  for (const turn of turns) {
    const previous = latest.get(turn.run.sessionId);
    if (!previous || turn.run.createdAt > previous.run.createdAt) latest.set(turn.run.sessionId, turn);
  }
  const out: Array<{ sessionId: string; runId: string; prompt: FollowUpPrompt }> = [];
  for (const [sessionId, turn] of latest) {
    if (turn.route === "gateway" || !active.has(sessionId)) continue;
    if (now - Date.parse(turn.run.createdAt) > CONTINUE_WITHIN_MS) continue;
    const original = turn.run.prompt.trim();
    // Its goal is on the conversation, paused. Hours of work are the person's to restart.
    if (goalCommand(original)) continue;
    // Already a continuation: whatever ended Capsule twice in this turn may do so again.
    if (original.includes(RESTART_PREAMBLE)) continue;
    // An agent's own command takes everything after its name as instructions, or is not recognised with anything there.
    const own = turn.command ?? /^\/compact(?:\s|$)/u.test(original);
    // It carries no note to tell that it was sent again already, so the turn before it does.
    if (own && turn.again) continue;
    // A command or wake header is only recognised at the start of a message, so there the note follows it.
    const parts = own ? [original] : original.startsWith("/") || readWake(original) ? [original, RESTART_PREAMBLE] : [RESTART_PREAMBLE, original];
    out.push({
      sessionId,
      runId: turn.run.id,
      prompt: { content: parts.filter(Boolean).join("\n\n"), attachments: attachmentsFor(turn.run.id), ...(turn.run.skillId ? { skillId: turn.run.skillId } : {}) },
    });
  }
  return out;
}
