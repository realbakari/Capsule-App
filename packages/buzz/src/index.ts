import type { ChannelBinding, ConnectionState } from "@capsule/shared";
export { SharedRelayClient } from "./relay.js";
export type { RelayCredentialStore } from "./relay.js";
export type { RelayCommand } from "./cli.js";
/** Whether an address is on the public internet. `@url` applies the same rule as profile images. */
export { publicAvatarAddress as publicNetworkAddress } from "./avatars.js";

export interface BuzzAdapter {
  getStatus(): Promise<ConnectionState>;
}

export function createBuzzAdapter(listChannels: () => Promise<ChannelBinding[]>): BuzzAdapter {
  return {
    async getStatus() {
      const channels = await listChannels();
      return channels.some((channel) => channel.channel === "buzz" && channel.status === "connected")
        ? "connected"
        : "disconnected";
    },
  };
}
