import { createRoot } from "react-dom/client";
import type { ProjectAction } from "@capsule/shared";
import type { ConfirmState } from "../lib/workspace";
import { PersistentTerminals } from "../features/terminal/TerminalDock";
import { ProjectActionsControl } from "../features/shell/ProjectActionsControl";
import { requestTerminalCommand } from "../lib/terminal-requests";
import { rememberLastAction } from "../lib/project-actions";
import { assert, until } from "./control-harness";

const dev: ProjectAction = { id: "dev", name: "dev", command: "pnpm dev" };
const test: ProjectAction = { id: "test", name: "test", command: "pnpm test" };
const run = (action: ProjectAction) => requestTerminalCommand({ kind: "run", command: action.command, tab: { key: `p:${action.id}`, label: action.name } });

/** Actions run in the dock: their own tab, taken back only while its shell sits idle. */
export async function runProjectActionRegressions(host: HTMLElement) {
  const previous = window.testWorkspace;
  const container = host.appendChild(document.createElement("div"));
  const root = createRoot(container);
  try {
    const shells: string[] = [];
    const inputs: Array<[string, string]> = [];
    const idle = new Set<string>();
    let stuck = "";
    const stopped: string[] = [];
    let asked: ConfirmState | undefined;
    const exits = new Set<(payload: unknown) => void>();
    window.testWorkspace = { setConfirm: (value?: ConfirmState) => { asked = value; }, api: {
      platform: "darwin",
      on: (event: string, listener: (payload: unknown) => void) => { if (event === "terminalExit") exits.add(listener); return () => { exits.delete(listener); }; },
      terminalStart: async () => { const id = `shell-${shells.length + 1}`; shells.push(id); return { id, cwd: "/fixture/app", pid: 1 }; },
      terminalInput: async (id: string, data: string) => { inputs.push([id, data]); },
      terminalIdle: async (id: string) => idle.has(id),
      terminalStop: async (id: string) => { stopped.push(id); }, terminalReady: async (id: string) => id !== stuck, terminalResize: async () => {},
    } };
    const tabs = () => Array.from(container.querySelectorAll<HTMLElement>(".terminal-tab")).map((tab) => tab.textContent ?? "");
    const activeTab = () => container.querySelector(".terminal-tab.active")?.textContent ?? "";
    const sent = (id: string) => inputs.filter(([shell]) => shell === id).map(([, data]) => data);

    run(dev);
    root.render(<PersistentTerminals cwd="/fixture/app" visible onClose={() => {}} />);
    await until(() => sent("shell-1").length === 1 && tabs().length === 1, "the dock did not run the action that opened it");
    assert(tabs().join() === "dev" && sent("shell-1")[0] === "\x15pnpm dev\r", `The opening shell was not the action's tab: ${tabs().join()}`);

    run(dev);
    await until(() => sent("shell-2").length === 1 && tabs().length === 2, "a busy action tab was not left alone");
    assert(tabs().join() === "dev,dev 2" && sent("shell-1").length === 1, `A busy action tab took the run: ${tabs().join()}`);

    idle.add("shell-1").add("shell-2");
    run(test);
    await until(() => sent("shell-3").length === 1 && tabs().length === 3, "another action took an idle tab that was not its own");
    assert(tabs().join() === "dev,dev 2,test", `Another action's run did not open its own tab: ${tabs().join()}`);

    run(dev);
    await until(() => sent("shell-1").length === 2, "an idle action tab was not reused");
    await until(() => activeTab() === "dev", "the reused tab was not brought to the front");
    assert(shells.length === 3 && sent("shell-2").length === 1, "Reusing an idle tab opened another shell or ran twice");

    requestTerminalCommand({ kind: "type", command: "codex login" });
    await until(() => sent("shell-4").length === 1 && tabs().length === 4, "a typed command did not get a fresh shell");
    assert(sent("shell-4")[0] === "codex login" && tabs().at(-1) === "Terminal 1", `A typed command ran, or its tab was misnamed: ${tabs().join()}`);

    const settled = () => new Promise((resolve) => setTimeout(resolve, 80));
    await until(() => document.activeElement?.closest(".terminal-dock"), "A shell opened on request did not take the keyboard");

    // A shell whose profile asks a question never gets the command as its answer.
    stuck = "shell-5";
    // Its frame is held back, as on a busy computer, so it ends before it was given the keyboard.
    const { requestAnimationFrame: nextFrame, cancelAnimationFrame: cancelFrame } = window;
    const held = new Map<number, FrameRequestCallback>();
    window.requestAnimationFrame = (callback) => { const id = -1 - held.size; held.set(id, callback); return id; };
    window.cancelAnimationFrame = (id) => { if (held.has(id)) held.set(id, () => {}); else cancelFrame.call(window, id); };
    run({ ...dev, id: "slow", name: "slow" });
    await until(() => container.textContent?.includes("“slow” was not run. Answer what it asks"), "a shell that never came to its prompt says nothing");
    assert(!sent("shell-5").length, "the command went to a shell that was not ready");
    await settled();
    for (const listener of [...exits]) listener({ id: "shell-5", code: 0 });
    await until(() => tabs().length === 4, "the tab did not close");
    window.requestAnimationFrame = nextFrame;
    window.cancelAnimationFrame = cancelFrame;
    for (const callback of held.values()) callback(performance.now());

    // Resizing the dock, or another tab ending, leaves the keyboard where the person is typing.
    const composer = container.parentElement!.appendChild(document.createElement("textarea"));
    await until(() => document.activeElement?.closest(".terminal-dock"), "A shell that ended before it had the keyboard left it nowhere");
    await settled();
    composer.focus();
    const dockRail = container.querySelector<HTMLElement>('[aria-label="Resize terminal"]')!;
    dockRail.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true, cancelable: true }));
    await settled();
    await until(() => document.activeElement === composer, "Resizing the terminal took the keyboard");
    for (const listener of [...exits]) listener({ id: "shell-4", code: 1 });
    await until(() => tabs().at(-1)?.includes("exited 1"), "a failed shell was not marked");
    await settled();
    await until(() => document.activeElement === composer, "Another tab ending took the keyboard");
    container.querySelectorAll<HTMLButtonElement>(".terminal-tab > button:first-child")[0]!.click();
    await settled();
    assert(document.activeElement?.closest(".terminal-pane.active"), "Choosing a tab did not give its shell the keyboard");
    composer.remove();

    // Closing a tab asks only while something holds its shell; an idle one closes at once.
    const close = (label: string) => container.querySelector<HTMLButtonElement>(`[aria-label="Close ${label}"]`)!.click();
    idle.delete("shell-2");
    close("dev 2");
    await until(() => asked, "a busy shell closed without asking");
    assert(asked!.title === "Close dev 2?" && asked!.danger && !stopped.includes("shell-2") && tabs().length === 4, `The question was wrong, or the shell stopped before the answer: ${asked!.title}`);
    asked!.onConfirm();
    await until(() => stopped.includes("shell-2") && tabs().length === 3, "confirming did not close the tab");
    assert(!asked, "The question stayed open after its answer");
    await until(() => document.activeElement?.closest(".terminal-pane.active"), "closing a tab left the keyboard nowhere");
    idle.add("shell-3");
    close("test");
    await until(() => stopped.includes("shell-3") && tabs().length === 2, "an idle shell did not close");
    assert(!asked, "An idle shell asked before closing");
    // Windows cannot tell an idle shell from a busy one, so it never asks.
    (window.testWorkspace as { api: { platform: string } }).api.platform = "win32";
    requestTerminalCommand({ kind: "type", command: "claude login" });
    await until(() => sent("shell-6").length === 1 && tabs().length === 3, "a Windows shell did not open");
    close("Terminal 2");
    await until(() => stopped.includes("shell-6") && tabs().length === 2, "a Windows shell did not close");
    assert(!asked, "A Windows shell asked without knowing whether anything runs");
    root.render(<></>);

    const ran: string[] = [];
    const base = {
      project: { id: "p", name: "App", workingDirectory: "/fixture/app", actions: [dev, test] },
      settings: {}, saveProjectActions: async () => ({ saved: true }), setConfirm: () => {},
      runProjectAction: (action: ProjectAction) => ran.push(action.id),
    };
    window.testWorkspace = base;
    root.render(<ProjectActionsControl />);
    const primary = () => container.querySelector<HTMLButtonElement>(".project-action-split > .session-details-action")!;
    await until(() => primary(), "the split button did not render");
    assert(primary().getAttribute("aria-label") === "Run dev" && primary().textContent === "dev", `The first action was not the one-click button: ${primary().textContent}`);
    primary().click();
    assert(ran.join() === "dev", "The one-click button did not run its action");
    rememberLastAction("p", "test");
    await until(() => primary().textContent === "test", "the last action run did not become the one-click button");
    container.querySelector<HTMLButtonElement>('[aria-label="All project actions"]')!.click();
    await until(() => document.querySelectorAll(".project-actions-menu .project-action-run").length === 2, "the chevron did not list every action");
    document.querySelectorAll<HTMLButtonElement>(".project-actions-menu .project-action-run")[0]!.click();
    assert(ran.join() === "dev,dev", "Choosing an action from the list did not run it");

    window.testWorkspace = { ...base, settings: { sandbox: "strict" } };
    root.render(<ProjectActionsControl key="strict" />);
    await until(() => primary()?.disabled, "strict sandbox left the action runnable");
    assert(primary().title.includes("Strict sandbox"), "A blocked action did not say why");
    console.log("Project action regressions passed");
  } finally {
    root.unmount();
    container.remove();
    window.testWorkspace = previous;
  }
}
