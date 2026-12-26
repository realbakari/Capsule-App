import type { RemoteAccess } from "@capsule/shared";

/** Owns a single listener. A superseded start is stopped before it is exposed. */
export class RemoteAccessLifecycle<T extends { stop(): Promise<void> }> {
  handle: T | undefined;
  reach: RemoteAccess = "off";
  error: string | undefined;
  pairingUrl: string | undefined;
  private generation = 0;
  private pending = Promise.resolve();
  private followed: RemoteAccess | undefined;
  /** The HTTPS address asked for, and the one the running listener was started with. */
  private address: string | undefined;
  private startedAddress: string | undefined;
  /** Turned off by the person, with paired devices still to forget. Held until that has worked. */
  private forgetPending = false;

  /*
   * Settings are applied on every save. Only a change to the remote setting
   * itself moves the listener, so a listener started from the command line
   * (`--remote`) survives saving an unrelated setting such as the theme. The
   * HTTPS address is part of how the listener starts, so a new one restarts it.
   */
  follow(setting: RemoteAccess, address?: string): Promise<void> {
    // The same setting again is a no-op, unless it wants a listener and has
    // none (a start that failed, say on a port in use): then it retries.
    // Off also retries while its listener or its pairings are still there.
    if (setting === this.followed && address === this.address && !this.forgetPending && (setting === "off" || this.handle)) return this.pending;
    // Starting with access off, and quitting, are not somebody turning it off:
    // neither may forget phones that expect to reconnect.
    if (setting === "off" && this.followed !== undefined && this.followed !== "off") this.forgetPending = true;
    this.followed = setting;
    this.address = address;
    return this.set(setting);
  }

  constructor(
    private readonly start: (reach: Exclude<RemoteAccess, "off">, address?: string) => Promise<T>,
    private readonly changed: () => void,
    /** Ends every stored pairing. Throws when it could not, which stays visible as `error`. */
    private readonly forget: () => void = () => {},
  ) {}

  set(reach: RemoteAccess): Promise<void> {
    const generation = ++this.generation;
    this.pending = this.pending.then(async () => {
      if (generation !== this.generation) return;
      if (!this.forgetPending && reach === this.reach && (reach === "off" || this.handle && this.address === this.startedAddress)) return;
      this.error = undefined;
      this.pairingUrl = undefined;
      try {
        // Keep ownership if stopping fails. Reporting Off while an owned
        // listener is still alive would be a false security guarantee.
        await this.handle?.stop();
        this.handle = undefined;
        this.reach = "off";
        // After the stop, so a closing listener cannot save them again, and
        // before a start, so the next one cannot load them.
        if (this.forgetPending) {
          this.forget();
          this.forgetPending = false;
        }
        if (reach !== "off" && generation === this.generation) {
          const address = this.address;
          const started = await this.start(reach, address);
          this.startedAddress = address;
          this.handle = started;
          this.reach = reach;
          if (generation !== this.generation) {
            await started.stop();
            this.handle = undefined;
            this.reach = "off";
          }
        }
      } catch (error) {
        this.error = error instanceof Error ? error.message : String(error);
      }
      this.changed();
    });
    return this.pending;
  }
}
