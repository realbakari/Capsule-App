import { createRoot } from "react-dom/client";
import type { QuickTaskApi, QuickTaskGiven, QuickTaskInput, QuickTaskModel } from "@capsule/shared";
import { QuickTask } from "../features/quick-task/QuickTask";
import { assert, click, fill, settle, until } from "./control-harness";

/** The window for a task from any app: what arrives from outside, what it starts, and what is kept when that fails. */
export async function runQuickTaskRegressions(host: HTMLElement) {
  const model: QuickTaskModel = {
    projects: [{ id: "tide", name: "Tidebook", agentId: "codex" }, { id: "log", name: "Boat log", agentId: "claude" }],
    agents: [{ id: "claude", name: "Claude" }, { id: "codex", name: "Codex" }],
  };
  let hold: Promise<void> | undefined;
  const started: QuickTaskInput[] = [], opened: string[] = [], heights: number[] = [];
  let closed = 0, refusal: string | undefined = "The folder has moved.", give: (given: QuickTaskGiven) => void = () => undefined;
  const nothing = async () => undefined;
  const api: QuickTaskApi = {
    read: async () => ({ model, given: [{ text: "The total is wrong\nsince Monday", files: [] }, { files: [{ name: "totals.csv", path: "/totals.csv", size: 4 }], problem: "“big.zip” is too large." }] }),
    onModel: () => () => undefined, onGiven: (handler) => { give = handler; return () => undefined; },
    start: async (input) => { started.push(input); await hold; if (refusal) throw new Error(refusal); return { sessionId: "new" }; },
    open: (sessionId) => opened.push(sessionId), close: () => { closed += 1; }, height: (pixels) => heights.push(pixels),
    startDictation: async () => ({ kind: "cancelled" }), finishDictation: nothing, cancelDictation: nothing, openDictationSettings: nothing, on: () => () => undefined,
  };
  const root = createRoot(host);
  root.render(<div style={{ width: 640 }}><QuickTask api={api} /></div>);
  try {
    const page = await until(() => host.querySelector<HTMLElement>(".quick-task"), "The task window is empty");
    const field = () => page.querySelector("textarea")!, picks = () => Array.from(page.querySelectorAll("select"), (item) => item.value).join();
    const key = (name: string, more: KeyboardEventInit = {}) => (page.contains(document.activeElement) ? document.activeElement! : page).dispatchEvent(new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true, ...more }));
    await until(() => page.querySelector(".quote-block") && page.textContent?.includes("totals.csv"), "What came before the page was ready is missing");
    assert(field().value === "" && page.textContent?.includes("big.zip"), "The words sent are not a quote above the task, or a refused file is not named");
    assert(picks() === "tide,codex", `It starts on ${picks()}`);
    await until(() => heights.at(-1) === page.getBoundingClientRect().height, "Its height is not passed on");
    assert(page.scrollWidth <= page.clientWidth, `It is ${page.scrollWidth} wide in ${page.clientWidth}`);

    // Another project starts with its own agent.
    fill(page.querySelector("select")!, "log"); await settle();
    assert(picks() === "log,claude", `Another project kept the agent: ${picks()}`);

    field().focus(); fill(field(), "Find out why"); await settle();
    key("Enter", { shiftKey: true }); key("Enter", { isComposing: true });
    assert(!started.length, "A new line, or choosing a character, started the task");
    key("Enter"); await until(() => page.textContent?.includes("The folder has moved."), "A failed start is silent");
    assert(field().value === "Find out why" && page.querySelector(".quote-block") && page.textContent?.includes("totals.csv"), "A failed start lost what was written");

    // Words sent from another app while it starts are for the next task.
    let release = () => {};
    hold = new Promise((resolve) => { release = resolve; });
    refusal = undefined; key("Enter"); await settle();
    give({ text: "Meanwhile", files: [] }); release();
    await until(() => page.querySelectorAll(".quote-block").length === 1 && page.textContent?.includes("Meanwhile"), "What came while a task started is lost or joined it");
    assert(!started.at(-1)!.content.includes("Meanwhile") && picks() === "tide,codex", `The next task keeps ${picks()}`);
    fill(page.querySelector("select")!, "log"); field().focus(); await settle();
    key("Backspace"); await settle(); assert(!page.querySelector(".quote-block"), "⌫ leaves the quote");
    key("z", { metaKey: true }); await settle(); assert(page.textContent?.includes("Meanwhile"), "⌘Z does not put the quote back");
    key("Backspace"); await settle(); give({ text: "The total is wrong\nsince Monday", files: [{ name: "totals.csv", path: "/totals.csv", size: 4 }] });
    await settle(); fill(field(), "Find out why"); await settle(); key("Enter");
    await until(() => page.textContent?.includes("Claude started in Boat log"), "It does not say who started where");
    assert(started.at(-1)!.projectId === "log" && started.at(-1)!.content.startsWith("> The total is wrong\n> since Monday\n") && started.at(-1)!.content.endsWith("Find out why") && started.at(-1)!.attachments.length === 1, `It sent ${JSON.stringify(started.at(-1))}`);
    window.dispatchEvent(new Event("focus")); await settle();
    assert(!page.textContent?.includes("Claude started"), "Opened again, it still talks about the last task");
    fill(field(), "And then"); await settle(); key("Enter", { metaKey: true }); await until(() => opened.length, "⌘Return does not open the conversation");
    assert(opened.join() === "new" && field().value === "" && !page.querySelector(".quote-block"), "The last task is still there");

    give({ text: "Another", files: [] }); await settle();
    click("Remove quote"); await settle();
    key("Escape"); assert(closed === 1, "Escape does not close it");
  } finally { root.unmount(); }
}
