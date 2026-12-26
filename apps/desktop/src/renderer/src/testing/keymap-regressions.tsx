import { useState } from "react";
import { createRoot } from "react-dom/client";
import { effectiveKeymap } from "../lib/keybindings";
import { useKeymap } from "../lib/use-keymap";
import { JUMP_HINT_DELAY_MS, useJumpHintsHeld } from "../features/shell/useJumpHints";
import { assert, pause, settle } from "./control-harness";

/** Off macOS Control is the shell's: Capsule takes from it only what a shell has no use for. */
export async function runTerminalKeyRegressions(host: HTMLElement) {
  const root = createRoot(host);
  const ran: string[] = [];
  const reached: string[] = [];
  const platform = Object.getOwnPropertyDescriptor(navigator, "platform");
  const custom = [{ context: "terminal", sequence: [{ key: "g", meta: true }], action: "search-files" }] as unknown as Parameters<typeof effectiveKeymap>[0];
  function Fixture() {
    const [bindings] = useState(() => effectiveKeymap(custom));
    useKeymap(bindings, (action) => ran.push(action));
    return <div data-hints={useJumpHintsHeld(true)} id="keys">
      <input aria-label="Elsewhere" />
      <div data-keymap-context="terminal"><textarea aria-label="Shell" onKeyDown={(event) => reached.push(event.key)} /></div>
    </div>;
  }
  const field = (name: string) => host.querySelector<HTMLElement>(`[aria-label="${name}"]`)!;
  const press = (name: string, key: string, init: KeyboardEventInit = {}) => {
    ran.length = 0; reached.length = 0;
    field(name).dispatchEvent(new KeyboardEvent("keydown", { key, code: /^[a-z]$/i.test(key) ? `Key${key.toUpperCase()}` : key, bubbles: true, cancelable: true, ...init }));
    return ran.join();
  };
  const ctrl = { ctrlKey: true };
  const hold = async (name: string) => {
    press(name, "Control", ctrl); await pause(JUMP_HINT_DELAY_MS + 60); await settle();
    const shown = host.querySelector<HTMLElement>("#keys")!.dataset.hints;
    field(name).dispatchEvent(new KeyboardEvent("keyup", { key: "Control", bubbles: true })); await settle();
    return shown;
  };
  try {
    Object.defineProperty(navigator, "platform", { value: "Win32", configurable: true });
    root.render(<Fixture />); await settle();
    for (const key of ["e", "p", "b", "f", "[", "1", "\\"]) {
      assert(press("Shell", key, ctrl) === "" && reached.join() === key, `Ctrl+${key} in a shell ran ${ran.join()}`);
    }
    assert(press("Shell", "j", ctrl) === "toggle-terminal", "Ctrl+J no longer hides the terminal from inside it");
    assert(press("Shell", "Tab", ctrl) === "next-conversation", "Ctrl+Tab stopped working in a shell");
    assert(press("Shell", "F", { ...ctrl, shiftKey: true }) === "search-in-files", "Ctrl+Shift+F stopped working in a shell");
    assert(press("Shell", "g", ctrl) === "search-files", "A shortcut someone gave the terminal stopped working there");
    assert(press("Elsewhere", "b", ctrl) === "toggle-sidebar", "Ctrl+B stopped working outside the terminal");
    assert(await hold("Shell") === "false", "Holding Control in a shell numbered the sidebar");
    assert(await hold("Elsewhere") === "true", "Holding Control elsewhere no longer numbers the sidebar");

    const held = { ...ctrl, repeat: true };
    assert(press("Elsewhere", "b", held) === "", "holding Ctrl+B went on opening and closing the sidebar");
    assert(press("Elsewhere", "Tab", held) === "next-conversation", "holding Ctrl+Tab stopped after one conversation");
    root.render(null); await settle();
    Object.defineProperty(navigator, "platform", { value: "MacIntel", configurable: true });
    root.render(<Fixture />); await settle();
    assert(press("Shell", "b", { metaKey: true }) === "toggle-sidebar", "⌘B stopped working in a shell on macOS");
    assert(press("Shell", "e", ctrl) === "" && reached.join() === "e", "Control+E did not reach the shell on macOS");
  } finally {
    root.unmount();
    if (platform) Object.defineProperty(navigator, "platform", platform);
    else delete (navigator as { platform?: string }).platform;
  }
}
