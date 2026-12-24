/** What to do about a workspace renderer that has gone. */
export type RecoveryStep = "none" | "reload" | "ask";

const REPEAT_MS = 60_000;

/** Reload once by itself; one that dies again within a minute is asked about instead of looping. */
export class RendererRecovery {
  private lastReload: number | undefined;

  constructor(private readonly now: () => number = Date.now) {}

  gone(reason: string): RecoveryStep {
    if (reason === "clean-exit") return "none";
    const at = this.now();
    if (this.lastReload !== undefined && at - this.lastReload < REPEAT_MS) return "ask";
    this.lastReload = at;
    return "reload";
  }
}
