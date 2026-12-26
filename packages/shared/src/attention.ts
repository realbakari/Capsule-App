import type { Run, Session } from "./types.js";
import { threadShelf } from "./thread-state.js";

/**
 * What is waiting for you, across every thread.
 *
 * The states are the ones that matter to a person who has looked away, in the
 * order they matter:
 *
 *   needs-input  a decision is blocking the turn — nothing moves until you act
 *   blocked      it stopped and will not resume on its own
 *   ready        it finished while you were elsewhere
 *   running      it is working; nothing is required of you
 *
 * Kept here so the menu bar, the Dock badge and the window title agree.
 */

export type AttentionState = "needs-input" | "blocked" | "ready" | "running";

/** Highest need first. */
const RANK: Record<AttentionState, number> = {
  "needs-input": 0,
  blocked: 1,
  ready: 2,
  running: 3,
};

export interface AttentionItem {
  sessionId: string;
  title: string;
  state: AttentionState;
  /** When the run last changed, for ordering within a state. */
  at: string;
}

export interface AttentionSummary {
  /** Threads wanting something, most urgent first. */
  items: AttentionItem[];
  counts: Record<AttentionState, number>;
}

function stateOf(run: Pick<Run, "status">): AttentionState | undefined {
  switch (run.status) {
    case "approval_required":
      return "needs-input";
    case "failed":
    case "blocked":
      return "blocked";
    case "completed":
      return "ready";
    case "running":
    case "queued":
    case "waiting":
      return "running";
    default:
      // cancelled and stopped are settled and asked nothing of anyone.
      return undefined;
  }
}

export interface AttentionInput {
  sessions: Session[];
  runs: Array<Pick<Run, "id" | "sessionId" | "status" | "createdAt" | "updatedAt" | "completedAt">>;
  /** Threads the person is looking at, which are not waiting for them. */
  activeSessionId?: string;
}

/**
 * The threads wanting attention, most urgent first.
 *
 * One entry per thread: a thread with three finished runs is one thing to look
 * at, not three. Where a thread is in more than one state, the most urgent
 * wins — a completed run does not cancel out an approval sitting behind it.
 */
export function summariseAttention(input: AttentionInput): AttentionSummary {
  const { sessions, runs, activeSessionId } = input;
  const byId = new Map(sessions.map((session) => [session.id, session]));
  const now = Date.now();

  const best = new Map<string, AttentionItem>();
  for (const run of runs) {
    const state = stateOf(run);
    if (!state) continue;
    const session = byId.get(run.sessionId);
    if (session?.state === "archived") continue;
    /*
     * The thread on screen is not waiting for you — you are looking at it.
     * A finished run there is news you already have.
     */
    if (run.sessionId === activeSessionId && state !== "needs-input") continue;
    // A finish or a failure is news until it is read; once seen it is history, and the row still says Failed.
    const at = run.completedAt ?? run.updatedAt;
    if ((state === "ready" || run.status === "failed") && session?.lastViewedAt && at <= session.lastViewedAt) continue;
    // Settled and snoozed threads asked to stay quiet; only a decision gets through.
    if (state !== "needs-input" && state !== "running" && session && threadShelf(session, now) !== "active") continue;

    const existing = best.get(run.sessionId);
    if (!existing || RANK[state] < RANK[existing.state] || (RANK[state] === RANK[existing.state] && at > existing.at)) {
      best.set(run.sessionId, {
        sessionId: run.sessionId,
        title: session?.title ?? "Untitled conversation",
        state,
        at,
      });
    }
  }

  const items = [...best.values()].sort(
    (left, right) => RANK[left.state] - RANK[right.state] || right.at.localeCompare(left.at),
  );
  const counts: Record<AttentionState, number> = {
    "needs-input": 0,
    blocked: 0,
    ready: 0,
    running: 0,
  };
  for (const item of items) counts[item.state] += 1;

  return { items, counts };
}

/** One line for a menu bar or a tooltip, or nothing when nothing is waiting. */
export function attentionLabel(summary: AttentionSummary): string | undefined {
  const { counts } = summary;
  const parts: string[] = [];
  if (counts["needs-input"] > 0) parts.push(`${counts["needs-input"]} needs input`);
  if (counts.blocked > 0) parts.push(`${counts.blocked} blocked`);
  if (counts.ready > 0) parts.push(`${counts.ready} ready`);
  if (parts.length === 0 && counts.running > 0) parts.push(`${counts.running} running`);
  return parts.length > 0 ? parts.join(" · ") : undefined;
}
