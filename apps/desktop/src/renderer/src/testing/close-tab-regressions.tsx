import { useRef } from "react";
import { createRoot } from "react-dom/client";
import { PersistentTerminals } from "../features/terminal/TerminalDock";
import { useCloseTab } from "../features/triage/useCloseTab";
import { topModal, useModalFocus } from "../lib/modal-focus";
import type { ConfirmState } from "../lib/workspace";
import { assert, settle, until } from "./control-harness";

function Question() {
  const ref = useRef<HTMLDivElement>(null);
  useModalFocus(ref, true, () => undefined);
  return <div ref={ref} role="dialog" aria-label="Question"><button>Close terminal</button></div>;
}

/** ⌘W closes what the keyboard is in, and the window only when that is neither a terminal nor the side panel. */
export async function runCloseTabRegressions(host: HTMLElement) {
  const previous = window.testWorkspace;
  const root = createRoot(host);
  const stopped: string[] = [];
  const panel: boolean[] = [];
  const idle = new Set<string>();
  let shells = 0;
  let asked: ConfirmState | undefined;
  const api = {
    platform: "darwin", on: () => () => {},
    terminalStart: async () => ({ id: `shell-${++shells}`, cwd: "/fixture/app", pid: 1 }),
    terminalIdle: async (id: string) => idle.has(id), terminalStop: async (id: string) => { stopped.push(id); },
    terminalInput: async () => {}, terminalReady: async () => true, terminalResize: async () => {},
  };
  window.testWorkspace = { api, setConfirm: (value?: ConfirmState) => { asked = value; }, setInspectorOpen: (open: boolean) => panel.push(open) };
  function Fixture({ question = false }) {
    useCloseTab();
    return <>
      <textarea aria-label="Message" />
      <aside data-keymap-context="panel"><button>In the panel</button></aside>
      <PersistentTerminals cwd="/fixture/app" visible onClose={() => {}} />
      {question ? <Question /> : null}
    </>;
  }
  /** What main asks the page: true means nothing here took it, so the window closes. */
  const closeTab = () => window.dispatchEvent(new Event("capsule:close-tab", { cancelable: true }));
  const tabs = () => host.querySelectorAll(".terminal-tab").length;
  const inShell = () => document.activeElement?.closest(".terminal-pane.active");
  try {
    root.render(<Fixture />);
    await until(() => tabs() === 1, "no shell opened");
    host.querySelector<HTMLButtonElement>('[aria-label="New terminal"]')!.click();
    await until(() => tabs() === 2 && inShell(), "a second shell did not take the keyboard");

    assert(!closeTab(), "⌘W in a terminal closed the window");
    await until(() => asked, "⌘W ended a busy shell without asking");
    assert(stopped.length === 0 && tabs() === 2, "The shell stopped before the answer");
    root.render(<Fixture question />); await until(topModal, "the question did not open");
    assert(!closeTab(), "⌘W while a question waited closed the window");
    assert(stopped.length === 0 && panel.length === 0, "⌘W reached past an open question");
    asked = undefined;
    root.render(<Fixture />); await until(() => !topModal(), "the question did not close");

    idle.add("shell-1").add("shell-2");
    host.querySelectorAll<HTMLButtonElement>(".terminal-tab > button:first-child")[1]!.click();
    await until(inShell, "choosing a tab did not focus its shell");
    closeTab();
    await until(() => stopped.join() === "shell-2" && tabs() === 1, "⌘W did not close an idle terminal tab");
    assert(!asked, "An idle shell asked first");

    // Off macOS the same key deletes a word in a shell, so an idle one asks too.
    api.platform = "win32";
    await until(inShell, "the remaining shell did not take the keyboard");
    closeTab();
    await until(() => asked, "Ctrl+W meant for a shell ended it without asking");
    assert(stopped.join() === "shell-2", "Ctrl+W ended a shell before the answer");

    host.querySelector<HTMLElement>("aside button")!.focus();
    assert(!closeTab() && panel.join() === "false", "⌘W in the side panel did not close it");
    host.querySelector<HTMLElement>("textarea")!.focus();
    assert(closeTab() && panel.join() === "false", "⌘W in the conversation no longer closes the window");
  } finally {
    root.unmount();
    window.testWorkspace = previous;
  }
}
