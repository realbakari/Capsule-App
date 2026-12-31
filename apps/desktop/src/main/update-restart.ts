import { coalesce } from "./coalesce";

export interface UpdateRestartHost {
  /** An update is downloaded and can be installed. */
  ready(): boolean;
  /** What a restart would cut short, in the words that follow "when". */
  blocker(): string | undefined;
  /** How many terminals run a program. They never finish by themselves, so nothing waits for them. */
  programs(): Promise<number>;
  mayEndPrograms(): Promise<boolean>;
  install(): Promise<unknown>;
  changed(): void;
}

/** One press on Restart is enough: it installs at once, or when what is running ends. */
export class UpdateRestart {
  /** What a restart someone asked for is waiting on. */
  waiting: string | undefined;
  /** They chose to restart now, and to stop what is running. */
  anyway = false;
  private programsMayEnd = 0;
  private quiet = false;
  private readonly look: ReturnType<typeof coalesce>;

  constructor(private readonly host: UpdateRestartHost, delay = 2_000) {
    this.look = coalesce(() => this.lookAgain(), delay);
  }

  /** `"now"` does not wait, and `false` takes the request back. */
  async request(when?: unknown): Promise<void> {
    this.anyway = when === "now";
    let wanted = when !== false && this.host.ready();
    if (wanted && !this.anyway) {
      // Asked at the press, not when it is quiet and nobody may be there to answer.
      const programs = await this.host.programs();
      if (programs > this.programsMayEnd) wanted = await this.host.mayEndPrograms();
      this.programsMayEnd = wanted ? programs : 0;
    }
    this.waiting = wanted && !this.anyway ? this.host.blocker() : undefined;
    this.quiet = false;
    this.host.changed();
    if (this.waiting) this.look();
    else if (wanted) await this.host.install();
  }

  stop(): void { this.waiting = undefined; this.look.cancel(); }

  /* A queued follow-up starts right after a turn ends, so it has to be quiet twice in a row. */
  private lookAgain(): void {
    if (!this.waiting) return;
    const blocker = this.host.blocker();
    if (!blocker && this.quiet) { void this.request(); return; }
    this.quiet = !blocker;
    if (blocker && blocker !== this.waiting) { this.waiting = blocker; this.host.changed(); }
    this.look();
  }
}
