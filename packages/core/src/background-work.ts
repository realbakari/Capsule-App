import type { CapsuleRepositories } from "@capsule/database";

/*
 * What an agent left running after its reply: a build, a subagent. It lives in
 * the agent's process, so it ends when that does, and neither the person nor
 * the agent would hear of it. The names are kept as they change. When the
 * process is gone, the conversation says once what stopped, and so does the
 * next message to the agent.
 */

export interface BackgroundWorkHost {
  repos: Pick<CapsuleRepositories, "getBackgroundWork" | "setBackgroundWork" | "listBackgroundWork">;
  /** Adds a line to the conversation's last turn. */
  note(sessionId: string, text: string): void;
}

const NAMES_KEPT = 20;
const NAMES_SAID = 5;
/** Kept on the name of work whose agent never says when it ends, so that nothing claims it was unfinished. */
const UNSURE = "\u0000unsure";

function listed(names: readonly string[]): string {
  const rest = names.length - NAMES_SAID;
  return `${names.slice(0, NAMES_SAID).join("; ")}${rest > 0 ? `; and ${rest} more` : ""}`;
}

/** What was certainly running, and what may already have been over. */
function sorted(names: readonly string[]): { sure: string[]; unsure: string[] } {
  return { sure: names.filter((name) => !name.endsWith(UNSURE)), unsure: names.filter((name) => name.endsWith(UNSURE)).map((name) => name.slice(0, -UNSURE.length)) };
}

export class BackgroundWork {
  constructor(private readonly host: BackgroundWorkHost) {}

  /** What the agent says it runs now, and what one that does not say has put in the background, latest last. */
  changed(sessionId: string, names: readonly string[], launched: readonly string[] = []): void {
    const kept = this.host.repos.getBackgroundWork(sessionId);
    const running = [...names.slice(0, NAMES_KEPT), ...launched.slice(-NAMES_KEPT).map((name) => name + UNSURE)].slice(0, NAMES_KEPT);
    if (JSON.stringify(kept?.running ?? []) === JSON.stringify(running)) return;
    this.host.repos.setBackgroundWork(sessionId, { running, stopped: kept?.stopped ?? [] });
  }

  /** The agent's process is gone, and what it ran with it. */
  ended(sessionId: string, why = "the agent closed"): void {
    const kept = this.host.repos.getBackgroundWork(sessionId);
    if (!kept?.running.length) return;
    this.host.repos.setBackgroundWork(sessionId, { running: [], stopped: [...kept.stopped, ...kept.running].slice(-NAMES_KEPT) });
    const { sure, unsure } = sorted(kept.running);
    if (sure.length) this.host.note(sessionId, `Work still running in the background stopped when ${why}: ${listed(sure)}`);
    if (unsure.length) this.host.note(sessionId, `Work put in the background may have been cut off when ${why}. The agent had not said whether it finished: ${listed(unsure)}`);
  }

  /** No agent outlives Capsule. */
  recover(): void {
    for (const sessionId of this.host.repos.listBackgroundWork()) this.ended(sessionId, "Capsule closed");
  }

  /** What the next message tells the agent, until one has reached it. */
  brief(sessionId: string): { text: string; told: () => void } | undefined {
    const stopped = this.host.repos.getBackgroundWork(sessionId)?.stopped;
    if (!stopped?.length) return undefined;
    const { sure, unsure } = sorted(stopped);
    return {
      text: [
        ...(sure.length ? [`[Note from Capsule: this work you had running in the background stopped before it finished, and will not report back: ${listed(sure)}. Start it again only if it is still needed.]\n\n`] : []),
        ...(unsure.length ? [`[Note from Capsule: this work you put in the background may have stopped before it finished, because your process ended: ${listed(unsure)}. Check what it left before you start it again.]\n\n`] : []),
      ].join(""),
      told: () => {
        const now = this.host.repos.getBackgroundWork(sessionId);
        // More may have stopped since this was written.
        if (now) this.host.repos.setBackgroundWork(sessionId, { ...now, stopped: now.stopped.slice(stopped.length) });
      },
    };
  }
}
