import { DEFAULT_CAPSULE_SETTINGS } from "@capsule/shared";

export function assert(value: unknown, message: string): asserts value { if (!value) throw new Error(message); }
export const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
export const settle = () => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
export async function until<T>(read: () => T | null | undefined | false, message = String(read)): Promise<T> {
  const deadline = performance.now() + 4000;
  for (;;) {
    const value = read();
    if (value) return value;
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
export async function press(key: "Enter" | "Tab" | " ") {
  await new Promise<void>((resolve) => {
    window.addEventListener("keyup", () => resolve(), { capture: true, once: true });
    console.log(`press:${key}`);
  });
  await settle();
}

type Values = Record<string, unknown>;
/** The least a control needs from the workspace; each check adds what it reads. */
export function workspace(values: Values = {}, api: Values = {}) {
  return {
    settings: DEFAULT_CAPSULE_SETTINGS, projectSettings: DEFAULT_CAPSULE_SETTINGS, projects: [], sessions: [], approvals: [], harnesses: [], projectRuns: [], events: [], runs: [], allHarnesses: [], harnessSessions: [], doctors: {}, harnessStatuses: {},
    setNotice: () => {}, setView: () => {}, setProjectId: () => {}, setConfirm: () => {},
    ...values, api: { isDesktop: true, on: () => () => {}, ...api },
  } as never;
}
