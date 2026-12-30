import { createRoot } from "react-dom/client";
import type { MenuBarAction, MenuBarModel } from "@capsule/shared";
import { MenuBar } from "../features/menu-bar/MenuBar";
import { assert, settle, until } from "./control-harness";

const HOUR = 3_600_000;

/** The Mac's menu bar panel: what it says, and what each press asks of Capsule. */
export async function runMenuBarRegressions(host: HTMLElement) {
  const now = Date.now(), at = new Date(now).toISOString(), acts: MenuBarAction[] = [], heights: number[] = [];
  const model: MenuBarModel = {
    ready: true, counts: { "needs-input": 1, blocked: 0, ready: 0, running: 1 }, more: 2,
    threads: [
      { id: "ask", title: "Tide alerts", harnessId: "claude", state: "needs-input", at, asks: "Which store should it use?" },
      { id: "work", title: "Sort the table", harnessId: "codex", state: "running", at, events: [{ id: "e", runId: "r", timestamp: at, type: "message", message: "Sorting by station" }] },
    ],
    recent: [{ id: "old", title: "Boat log", project: "Tidebook", at }],
    limits: [
      { providerId: "claude", observedAtMs: now, window: { usedPercent: 85, resetsAtMs: now + HOUR, windowDurationMins: 300 }, weekly: { usedPercent: 100, resetsAtMs: now + 50 * HOUR } },
      { providerId: "codex", observedAtMs: now - 9 * HOUR, window: { usedPercent: 60, resetsAtMs: now - HOUR, windowDurationMins: 300 } },
    ],
  };
  let push: (next: MenuBarModel) => void = () => undefined;
  const root = createRoot(host);
  root.render(<div style={{ width: 360 }}><MenuBar api={{ read: async () => model, onModel: (handler) => { push = handler; return () => undefined; }, act: (action) => acts.push(action), height: (pixels) => heights.push(pixels) }} /></div>);
  try {
    const panel = await until(() => host.querySelector<HTMLElement>(".menu-bar"), "The panel is empty");
    assert(panel.querySelector("h1")?.textContent === "1 needs you", `The headline says ${panel.querySelector("h1")?.textContent}`);
    assert(panel.textContent?.includes("Which store should it use?"), "It does not say what is asked");
    const meters = Array.from(panel.querySelectorAll<HTMLElement>('[role="progressbar"]')), said = meters.map((meter) => meter.getAttribute("aria-valuetext"));
    assert(meters.map((meter) => meter.dataset.tone).join() === "near,over,ok", `The limits are toned ${meters.map((meter) => meter.dataset.tone).join()}`);
    assert(said[0]?.startsWith("85% used. Resets in ") && said[2] === "Has reset since" && !meters[2]!.textContent?.includes("60%"), `An allowance past its reset still shows a figure: ${said.join()}`);
    assert(panel.textContent?.includes("as of "), "An old report does not say when it was made");

    // The window waits for a height after every change, even one that leaves it the same.
    const told = heights.length; push({ ...model }); await until(() => heights.length > told, "A change was not answered with a height");
    assert(heights.at(-1)! > 200 && panel.scrollWidth <= panel.clientWidth, "The panel is not measured, or is wider than its window");

    const press = (key: string, more: KeyboardEventInit = {}) => (document.activeElement && panel.contains(document.activeElement) ? document.activeElement : panel).dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...more }));
    press("ArrowDown"); press("ArrowDown");
    assert(document.activeElement?.textContent?.includes("Tide alerts"), "The arrow keys do not reach the first conversation");
    (document.activeElement as HTMLElement).click(); press("n", { metaKey: true }); press("Escape");
    assert(JSON.stringify(acts) === JSON.stringify([{ kind: "open-session", sessionId: "ask" }, { kind: "new-conversation" }, { kind: "close" }]), `The panel asked for ${JSON.stringify(acts)}`);

    push({ ...model, ready: false, counts: { "needs-input": 0, blocked: 0, ready: 0, running: 0 }, threads: [], recent: [], limits: [], more: 0 }); await settle();
    assert(panel.querySelector("h1")?.textContent === "Capsule is starting" && panel.querySelectorAll("button:not(:disabled)").length === 0, "It offers what cannot open yet");
  } finally { root.unmount(); }
}
