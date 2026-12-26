import { IPC_EVENTS } from "@capsule/shared";

export interface WindowCommand { command: string; [key: string]: unknown }

export interface WindowCommandHost {
  canOpen(): boolean;
  /** Shows the workspace window, creating it when it is closed. */
  reveal(): void;
  /** Delivers to this computer's window only, never to a paired device. */
  toWindow(channel: string, payload: unknown): void;
}

/**
 * A command for the window that waits until it can be heard. With the window
 * closed, still loading or restarted after a crash, a command sent straight
 * away reaches nobody and shows nothing.
 */
export class WindowCommands {
  /** The workspace has painted and is listening. */
  ready = false;
  private pending: WindowCommand | undefined;

  constructor(private readonly host: WindowCommandHost) {}

  run(command: WindowCommand): void {
    this.pending = command;
    this.host.reveal();
    this.deliver();
  }

  rendererReady(): void {
    this.ready = true;
    this.deliver();
  }

  clear(): void { this.pending = undefined; }

  private deliver(): void {
    if (!this.host.canOpen() || !this.ready || !this.pending) return;
    const command = this.pending;
    this.pending = undefined;
    this.host.toWindow(IPC_EVENTS.state, command);
  }
}

export const APP_SCHEME = "capsule";

/** Views a link may open. Each is a command the renderer handles, named as the menu names it. */
const LINK_ROUTES = ["settings", "skills", "approvals", "harness", "palette", "about"];

/** Undefined when it is not Capsule's link; no command when it names nothing Capsule can open. */
export function readAppLink(raw: string): { command?: WindowCommand } | undefined {
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return undefined;
  }
  if (parsed.protocol !== `${APP_SCHEME}:`) return undefined;
  // A conversation on this computer. It opens and nothing more: a link can never write or send.
  if (parsed.hostname === "thread") {
    const sessionId = /^\/([\w-]{1,80})\/?$/u.exec(parsed.pathname)?.[1];
    return sessionId ? { command: { command: "open-session", sessionId } } : {};
  }
  const route = (parsed.hostname || parsed.pathname.replace(/^\/+/, "")).toLowerCase();
  return LINK_ROUTES.includes(route) ? { command: { command: route } } : {};
}

/**
 * Whether a Dock click should bring the window forward. One that exists but
 * has not painted yet shows itself when it has; showing it now is a blank frame.
 */
export function revealOnActivate(window: { isVisible(): boolean } | undefined, ready: boolean): boolean {
  return !window || ready || window.isVisible();
}
