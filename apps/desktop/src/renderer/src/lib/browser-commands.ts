import type { BrowserAppearance, BrowserDeviceId } from "@capsule/shared";
import { heldRequest } from "./held-request";

/** A palette request for the Browser page, kept until a mounted page takes it. */
export type BrowserCommand = { type: "inspect" } | { type: "device"; device: BrowserDeviceId } | { type: "appearance"; appearance: BrowserAppearance } | { type: "allow-agent" };

export const BROWSER_COMMAND_EVENT = "capsule:browser-command";
export const { request: requestBrowserCommand, take: takeBrowserCommand } = heldRequest<BrowserCommand>(BROWSER_COMMAND_EVENT);
