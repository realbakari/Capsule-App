/**
 * Windows ends an app with its last window. With agents working, a device
 * paired or an automation due, that would stop them without a word, so the
 * window hides and the tray icon keeps the way back.
 */
export function staysInTray(state: {
  platform: NodeJS.Platform;
  tray: boolean;
  /** Quitting, updating, or Windows itself signing out. */
  leaving: boolean;
  working: boolean;
  reachable: boolean;
  scheduled: boolean;
}): boolean {
  return state.platform === "win32" && state.tray && !state.leaving && (state.working || state.reachable || state.scheduled);
}
