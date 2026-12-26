import type { IpcScope } from "./ipc-scopes.js";

/*
 * The `capsule` command and the app speak over a private socket in the app's
 * own data folder: one JSON object per line, the same calls and events a
 * paired device gets. Both ends ship in one app, but a command left running
 * across an update can meet a newer app, so each says its revision first.
 */

/** Bump when a command from an older version would misread the app. */
export const LOCAL_PROTOCOL = 1;
export const LOCAL_SOCKET_NAME = "terminal.sock";
/** Longer than any prompt; a line past this is not from the command. */
export const LOCAL_MAX_LINE = 4 * 1024 * 1024;

export const LOCAL_SCOPES: readonly IpcScope[] = ["read", "control"];

/** What the command may ask for beyond a paired device's calls. Each is handled by name, never forwarded as given. */
export const LOCAL_EXTRA_CALLS = ["addFolder", "showInApp", "commandsExpand"] as const;
export type LocalExtraCall = (typeof LOCAL_EXTRA_CALLS)[number];

/** What Settings shows about the installed command. */
export interface TerminalCommandStatus {
  /** Where the command is, once it is installed. */
  path?: string;
  /** Whether the person's shell looks in that folder. */
  onPath?: boolean;
  /** Another program called capsule that the shell finds first. */
  hiddenBy?: string;
  error?: string;
  /** This system has no terminal command yet. */
  unavailable?: boolean;
}

export interface LocalReady { type: "ready"; protocol: number; version: string }

/** Splits a byte stream into lines without ever holding more than one oversized line. */
export function lineReader(onLine: (line: string) => void, onOverflow: () => void, limit = LOCAL_MAX_LINE): (chunk: string) => void {
  let rest = "";
  let over = false;
  return (chunk) => {
    if (over) return;
    rest += chunk;
    for (let end = rest.indexOf("\n"); end >= 0; end = rest.indexOf("\n")) {
      const line = rest.slice(0, end);
      rest = rest.slice(end + 1);
      if (line.length > limit) break;
      if (line) onLine(line);
    }
    if (rest.length > limit) { over = true; rest = ""; onOverflow(); }
  };
}
