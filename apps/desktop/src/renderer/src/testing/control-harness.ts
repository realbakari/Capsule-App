import { DEFAULT_CAPSULE_SETTINGS } from "@capsule/shared";

export function assert(value: unknown, message: string): asserts value { if (!value) throw new Error(message); }
export const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const frame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
const turn = () => new Promise<void>((resolve) => { const { port1, port2 } = new MessageChannel(); port1.onmessage = () => { port1.close(); resolve(); }; port2.postMessage(0); });
/** The work React has queued: it draws, and runs its effects, from messages of its own. */
const queued = async () => { for (let count = 0; count < 4; count += 1) await turn(); };
/** Two frames and what React queued behind them. On a slow machine two frames can pass before it has drawn. */
export const settle = async () => { await frame(); await frame(); await queued(); };
/**
 * Waits for what `read` returns, then for the effects of the page it was found
 * on. A control is drawn before its effects run, and a click in between is lost.
 */
export async function until<T>(read: () => T | null | undefined | false, message = `Timed out: ${read}`): Promise<T> {
  const deadline = performance.now() + 10_000;
  for (;;) {
    const value = read();
    if (value) { await queued(); return value; }
    if (performance.now() > deadline) throw new Error(`${message}\n${document.body.innerText.slice(0, 1500)}`);
    await pause(10);
  }
}
/** Checks run one by one so a run against older code lists everything that is wrong, not only the first. */
export async function each(checks: Array<[string, () => Promise<void>]>, failures: string[]) {
  for (const [name, check] of checks) {
    try { await check(); }
    catch (error) { failures.push(`${name}: ${error instanceof Error ? error.message : String(error)}`); }
  }
}
export const button = (scope: ParentNode, text: string) => Array.from(scope.querySelectorAll<HTMLButtonElement>("button")).find((item) => item.textContent?.trim() === text);
/** Clicks the button with this text or accessible name. */
export function click(label: string) {
  const node = Array.from(document.querySelectorAll<HTMLButtonElement>("button")).find((item) => item.textContent?.trim() === label || item.getAttribute("aria-label") === label);
  assert(node, `No control called ${label}`);
  node.click();
}
export function fill(node: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, value: string) {
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(node), "value")!.set!.call(node, value);
  node.dispatchEvent(new Event(node instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }));
}
/** A real key press, delivered by the window that runs this page. */
export async function press(key: "Enter" | "Escape" | "Tab" | " ") {
  await new Promise<void>((resolve) => {
    window.addEventListener("keyup", () => resolve(), { capture: true, once: true });
    console.log(`press:${key}`);
  });
  await settle();
}

/** A key held down: the press, the repeats the keyboard sends after it, and the release. */
export async function hold(key: "Enter" | "Escape") {
  await new Promise<void>((resolve) => {
    window.addEventListener("keyup", () => resolve(), { capture: true, once: true });
    console.log(`hold:${key}`);
  });
  await settle();
}

type Values = Record<string, unknown>;
/** The least a control needs from the workspace; each check adds what it reads. */
export function workspace(values: Values = {}, api: Values = {}) {
  return {
    settings: DEFAULT_CAPSULE_SETTINGS, projectSettings: DEFAULT_CAPSULE_SETTINGS, projects: [], sessions: [], approvals: [], harnesses: [], projectRuns: [], events: [], runs: [], allHarnesses: [], harnessSessions: [], doctors: {}, harnessStatuses: {},
    setNotice: () => {}, setView: () => {}, setProjectId: () => {}, setConfirm: () => {},
    ...values, api: { isDesktop: true, quickTaskShortcut: async () => ({}), on: () => () => {}, ...api },
  } as never;
}
