/*
 * A project action opens its page at once, before its server listens. That page
 * is asked for quietly until it answers, instead of showing a failure that is
 * only a matter of seconds.
 */
const WAIT_MS = 60_000;
let awaited: { origin: string; until: number } | undefined;

function localOrigin(address: string): string | undefined {
  try {
    const url = new URL(address);
    return /^(?:localhost|(?:.+\.)localhost|127(?:\.\d{1,3}){3}|\[::1\]|0\.0\.0\.0)$/.test(url.hostname) ? url.origin : undefined;
  } catch { return undefined; }
}

export function awaitServer(address: string): void {
  const origin = localOrigin(address);
  awaited = origin ? { origin, until: Date.now() + WAIT_MS } : undefined;
}

/** Whether a page that refused the connection is one an action is still starting. */
export function isAwaited(address: string): boolean {
  return Boolean(awaited && awaited.origin === localOrigin(address) && Date.now() < awaited.until);
}

export function stopAwaiting(): void { awaited = undefined; }
