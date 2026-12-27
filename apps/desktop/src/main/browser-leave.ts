import type { MessageBoxSyncOptions, WebContents } from "electron";

/** Pages an agent is taking elsewhere. What the person typed is theirs to give up, so nobody is asked and the page stays. */
const agentLeaving = new WeakMap<WebContents, () => void>();

/** Loads an address for an agent, and says so when the page would not let go. */
export async function leaveForAgent<T>(contents: WebContents, load: () => Promise<T>): Promise<T> {
  let stay!: (reason: Error) => void;
  const stayed = new Promise<never>((_resolve, reject) => { stay = reject; });
  agentLeaving.set(contents, () => stay(new Error("The page has changes that would be lost, so it stayed open. Ask the person to save or leave it in Capsule's Browser panel.")));
  const loading = load();
  loading.catch(() => undefined);
  stayed.catch(() => undefined);
  try { return await Promise.race([loading, stayed]); }
  finally { agentLeaving.delete(contents); }
}

export const LEAVE_PAGE: MessageBoxSyncOptions = {
  type: "question",
  buttons: ["Leave page", "Stay"],
  defaultId: 1,
  cancelId: 1,
  message: "Leave this page?",
  detail: "The page has changes that may not be saved.",
};

/**
 * Asks before a page with unsaved changes goes away. Electron keeps such a page
 * without a word when nobody answers for it, so a tab, Reload and a new address
 * all seemed to do nothing. Chromium wants the answer at once, so the question waits.
 */
export function askBeforeLeaving(contents: WebContents, on: { ask(): boolean; stayed(): void }): void {
  contents.on("will-prevent-unload", (event) => {
    const agent = agentLeaving.get(contents);
    if (agent) agent();
    else if (on.ask()) { event.preventDefault(); return; }
    on.stayed();
  });
}
