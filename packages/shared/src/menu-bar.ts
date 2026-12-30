import type { AttentionState, AttentionSummary } from "./attention.js";
import type { ProviderSubscriptionUsage } from "./provider-usage.js";
import type { TimeFormat } from "./runtime.js";
import type { RunEvent } from "./types.js";
import { record } from "./values.js";

/* The Mac's menu bar panel. It has its own small bridge, so it can reach nothing else in Capsule. */
/** Tells the preload which bridge a window gets. One file holds both, since a sandboxed preload cannot load a second. */
export const MENU_BAR_ARGUMENT = "--capsule-menu-bar";

export const MENU_BAR_CHANNELS = {
  read: "capsule:menuBar:read",
  model: "capsule:menuBar:model",
  act: "capsule:menuBar:act",
  height: "capsule:menuBar:height",
} as const;

export interface MenuBarThread {
  id: string;
  title: string;
  project?: string;
  harnessId?: string;
  /** Left out for a conversation that is only recent. */
  state?: AttentionState;
  at: string;
  /** What it asks for. */
  asks?: string;
  /** The end of the turn under way, for the step it is on. */
  events?: RunEvent[];
}

export interface MenuBarModel {
  /** False while the window cannot open yet. */
  ready: boolean;
  counts: AttentionSummary["counts"];
  threads: MenuBarThread[];
  /** Threads that want something and are not listed. */
  more: number;
  recent: MenuBarThread[];
  /** The last report from each agent, however long ago. */
  limits: ProviderSubscriptionUsage[];
  timeFormat?: TimeFormat;
}

/** What the panel asks of Capsule. */
export type MenuBarCommand =
  | { kind: "open-session"; sessionId: string }
  | { kind: "new-conversation" | "show" | "settings" | "usage" };
export type MenuBarAction = MenuBarCommand | { kind: "close" };

export interface MenuBarApi {
  read(): Promise<MenuBarModel>;
  onModel(handler: (model: MenuBarModel) => void): () => void;
  act(action: MenuBarAction): void;
  height(pixels: number): void;
}

export function readMenuBarAction(value: unknown): MenuBarAction | undefined {
  const { kind, sessionId } = record(value);
  if (kind === "open-session") return typeof sessionId === "string" && /^[\w-]{1,80}$/u.test(sessionId) ? { kind, sessionId } : undefined;
  return kind === "new-conversation" || kind === "show" || kind === "settings" || kind === "usage" || kind === "close" ? { kind } : undefined;
}
