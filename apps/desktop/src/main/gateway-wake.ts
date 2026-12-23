/**
 * Whether waking the computer should reconnect the Gateway. A socket does not
 * survive a closed lid, but a Gateway nobody was using, or one the person
 * disconnected, stays that way.
 */
export class GatewayWake {
  private connected = false;
  private wanted = false;

  /** Every connection status the engine reports. The mock runtime is not a Gateway. */
  observe(status: { state: string; kind: string }): void {
    if (status.kind !== "openclaw") return;
    this.connected = status.state === "connected";
    if (this.connected) this.wanted = false;
  }

  /** Synchronous: the socket is about to drop, and there may be no time to ask. */
  suspend(): void { if (this.connected) this.wanted = true; }

  /** The person pressed Disconnect. */
  disconnected(): void { this.connected = false; this.wanted = false; }

  /** True until a connection succeeds, so a wake with no network yet does not use up the attempt. */
  get shouldReconnect(): boolean { return this.wanted; }
}
