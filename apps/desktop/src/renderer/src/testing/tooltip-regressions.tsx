import { createRoot } from "react-dom/client";
import { TooltipLayer } from "../features/shell/TooltipLayer";
import { assert, settle } from "./control-harness";

/** A tip holds the control's `title` aside while it shows; what the title told a screen reader has to stay. */
export async function runTooltipRegressions(host: HTMLElement) {
  const root = createRoot(host);
  const find = (name: string) => host.querySelector<HTMLElement>(`#${name}`)!;
  const described = (node: HTMLElement) => (node.getAttribute("aria-describedby") ?? "").split(/\s+/).filter(Boolean)
    .map((id) => document.getElementById(id)?.textContent ?? `missing ${id}`).join(" | ");
  const focus = async (name: string) => { const node = find(name); node.focus({ focusVisible: true } as FocusOptions); await settle(); return node; };
  try {
    root.render(<>
      <span id="hint">Saved</span>
      <button id="reason" title="Attach a folder first">Commit</button>
      <button id="hinted" title="Opens in a new window" aria-describedby="hint">Docs</button>
      <button id="same" title="Hide sidebar" aria-label="Hide sidebar" />
      <button id="keyed" title="Hide sidebar (⌘B)" aria-label="Hide sidebar" />
      <button id="bare" title="Close" />
      <span id="whole" tabIndex={0} style={{ display: "block", width: 400 }} title="Ask a quick question">Ask a quick question</span>
      <span id="cut" tabIndex={0} style={{ display: "block", width: 40, overflow: "hidden", whiteSpace: "nowrap" }} title="Ask a quick question">Ask a quick question</span>
      <TooltipLayer />
    </>); await settle();

    const reason = await focus("reason");
    assert(document.querySelector('[role="tooltip"]')?.textContent === "Attach a folder first" && !reason.title, "Focus did not show the tip");
    assert(described(reason) === "Attach a folder first", `The reason was lost to a screen reader: ${described(reason)}`);
    const hinted = await focus("hinted");
    assert(!reason.hasAttribute("aria-describedby") && reason.title === "Attach a folder first", "The tip left its description behind");
    assert(described(hinted) === "Saved | Opens in a new window", `The control's own description was replaced: ${described(hinted)}`);
    const same = await focus("same");
    assert(hinted.getAttribute("aria-describedby") === "hint", "The control's own description did not come back");
    assert(!same.hasAttribute("aria-describedby"), "A tip that repeats the name would be read twice");
    const keyed = await focus("keyed");
    assert(described(keyed) === "⌘B", `The key was not described, or the name was read twice: ${described(keyed)}`);
    const bare = await focus("bare");
    assert(bare.getAttribute("aria-label") === "Close", "A control named only by its title lost its name while the tip showed");
    bare.blur(); await settle();
    assert(!bare.hasAttribute("aria-label") && bare.title === "Close", "The borrowed name stayed after the tip went");
    await focus("whole");
    assert(!document.querySelector('[role="tooltip"]'), "A tip repeated words that were already there in full");
    await focus("cut");
    assert(document.querySelector('[role="tooltip"]')?.textContent === "Ask a quick question", "Words cut short had no tip");
    document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "a", bubbles: true })); await settle();
    assert(!document.querySelector('[role="tooltip"]'), "A tip stayed over the page while typing elsewhere");
    // A menu closed from the keyboard hands focus back. A tip then covers what was opened, under the name it had before.
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    await focus("reason");
    assert(!document.querySelector('[role="tooltip"]'), "Focus coming back from a menu opened a tip");
  } finally {
    root.unmount();
  }
}
