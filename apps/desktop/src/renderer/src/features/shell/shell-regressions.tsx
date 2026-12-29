import { type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { DEFAULT_CAPSULE_SETTINGS, type FileEntry, type HarnessStatus, type Run, type RunEvent, type Simulator, type SimulatorAction, type SimulatorFrame } from "@capsule/shared";
import { effectiveKeymap } from "../../lib/keybindings";
import { ToastProvider } from "../../lib/toasts";
import { OPEN_BRANCH_MENU_EVENT } from "../../lib/git-palette";
import { OPEN_IN_EVENT, SHOW_SHORTCUTS_EVENT } from "../../lib/shortcuts-event";
import { SIDEBAR_GROUPING_KEY } from "../../lib/sidebar";
import { useKeymap } from "../../lib/use-keymap";
import { assert, button, click, each, fill, press, settle, until, workspace } from "../../testing/control-harness";
import { ContextChip } from "../conversation/ComposerContext";
import { Conversation } from "../conversation/Conversation";
import { TurnOutcome } from "../conversation/TurnOutcome";
import { SignInDialog } from "../harness/SignInDialog";
import { ProcessMonitor } from "../settings/ProcessMonitor";
import { ShareSettings } from "../share/ShareSettings";
import { FileTreePane } from "./FileTree";
import { Inspector } from "./Inspector";
import { ProjectPullRequests } from "./ProjectPullRequests";
import { SearchDialog } from "./SearchDialog";
import { ShortcutsSheet } from "./ShortcutsSheet";
import { Sidebar } from "./Sidebar";
import { SimulatorPane } from "./SimulatorPane";
import { SimulatorTools } from "./SimulatorTools";
import { SurfaceBar } from "./SurfaceBar";

type Values = Record<string, unknown>;
type Render = (node: ReactNode, values?: Values, api?: Values) => Promise<void>;
type Body = (scope: HTMLElement, render: Render) => Promise<void>;

const at = "2026-11-01T00:00:00Z";
const key = (target: EventTarget, name: string, init: KeyboardEventInit = {}) => {
  const event = new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(event);
  return event;
};

/* A plain picture, enough for an image to lay out. */
const picture = (color: string) => {
  const canvas = document.createElement("canvas");
  canvas.width = 20; canvas.height = 40;
  const context = canvas.getContext("2d")!;
  context.fillStyle = color; context.fillRect(0, 0, 20, 40);
  return canvas.toDataURL("image/png");
};

const device = (udid: string, name: string): Simulator => ({ udid, name, runtime: "iOS 26.4", family: "iPhone", state: "Booted", touch: { state: "ready", width: 440, height: 956 }, recording: false });

/** The simulator pane with device A attached and touch input ready, beside a text field like the composer's. */
async function simulator(scope: HTMLElement, render: Render, act: (action: SimulatorAction) => Promise<unknown> = async () => undefined) {
  localStorage.setItem("capsule.simulator.udid", "a");
  localStorage.setItem("capsule.simulator.attached:s", "a");
  const actions: SimulatorAction[] = [];
  const notices: string[] = [];
  const frames: Record<string, string> = { a: picture("red"), b: picture("blue") };
  scope.style.cssText = "display:flex;width:600px;height:640px";
  await render(<ToastProvider><SimulatorPane /><textarea aria-label="Message" /></ToastProvider>, {
    session: { id: "s" }, activeRun: undefined, toggleInspector: () => {}, openPath: async () => {}, attachImage: async () => true, setNotice: (notice: string) => notices.push(notice),
  }, {
    platform: "darwin", attachSimulator: async () => {},
    listSimulators: async () => ({ supported: true, devices: [device("a", "Phone A"), device("b", "Phone B")] }),
    listSimulatorApps: async () => [{ bundleId: "com.example.Demo", name: "Demo", type: "User" }],
    readSimulatorSettings: async () => ({ appearance: "light", contentSize: "medium", increaseContrast: false, recording: false }),
    simulatorScreen: async (udid: string): Promise<SimulatorFrame> => ({ udid, dataUrl: frames[udid]!, pixelWidth: 1320, pixelHeight: 2868, pointWidth: 440, pointHeight: 956, capturedAt: at }),
    simulatorAction: async (_udid: string, action: SimulatorAction) => { actions.push(action); return act(action); },
  });
  await until(() => scope.querySelector(".simulator-screen img"), "No device screen");
  const menu = async (name: string, item: string) => {
    Array.from(scope.querySelectorAll<HTMLButtonElement>(".simulator-menu-trigger")).find((node) => node.textContent?.trim() === name)!.click(); await settle();
    button(scope.querySelector(".simulator-menu-list")!, item)!.click(); await settle();
  };
  const canvas = () => scope.querySelector<HTMLCanvasElement>(".simulator-annotate-canvas");
  const undo = () => scope.querySelector<HTMLButtonElement>('.simulator-annotate-bar [aria-label="Undo"]')!;
  const markUp = async () => {
    click("Mark up the screen");
    const node = await until(canvas, "Marking up did not start");
    const box = node.getBoundingClientRect();
    for (const [type, move] of [["pointerdown", 10], ["pointermove", 30], ["pointerup", 30]] as const) {
      node.dispatchEvent(new PointerEvent(type, { bubbles: true, button: 0, pointerId: 1, clientX: box.left + move, clientY: box.top + move }));
    }
    await until(() => !undo().disabled, "The mark was not drawn");
  };
  return { actions, notices, frames, menu, canvas, undo, markUp, field: scope.querySelector("textarea")! };
}

const run = { id: "r", sessionId: "s", projectId: "p", agentId: "claude", status: "running", prompt: "Tidy up", createdAt: at, updatedAt: at } as Run;

const thread = (id: string, extra: Values = {}) => ({ id, projectId: "p", title: `Title ${id}`, state: "active", createdAt: at, updatedAt: at, ...extra });

/** The real sidebar with a rename open and part of the title selected. `change` replaces what the workspace holds. */
async function renaming(scope: HTMLElement, render: Render, grouping: string, sessions: Values[], projectRuns: Values[] = [], extra: Values = {}) {
  localStorage.setItem(SIDEBAR_GROUPING_KEY, grouping);
  const saved: string[] = [];
  let values: Values = {
    ready: true, view: "chat", projects: [{ id: "p", name: "Site" }], projectId: "p", sessionId: "b", sessions, projectRuns, keyBindings: [], promptStashes: [], sidebarWidth: 264,
    renameSession: async (id: string, title: string) => { saved.push(`${id}:${title}`); return true; }, ...extra,
  };
  const api = { updateStatus: async () => ({ state: "current" }), listThreadGroups: async () => [], search: async () => ({ projects: [], sessions: [], runs: [], messages: [] }) };
  await render(<ToastProvider><Sidebar /></ToastProvider>, values, api);
  const field = () => scope.querySelector<HTMLInputElement>('input[aria-label="Conversation title"]');
  const row = await until(() => scope.querySelector<HTMLElement>('[data-thread-id="a"]'), "No row to rename");
  row.focus();
  key(row, "F2"); await settle();
  const input = await until(field, "F2 did not open the title");
  fill(input, "Half typed"); input.setSelectionRange(2, 4); await settle();
  return {
    saved, field,
    change: async (next: Values) => { values = { ...values, ...next }; await render(<ToastProvider><Sidebar /></ToastProvider>, values, api); },
    kept: (why: string) => {
      assert(field(), `${why} took the title away`);
      assert(field() === input, `${why} drew the title again`);
      assert(input.value === "Half typed" && document.activeElement === input && input.selectionStart === 2 && input.selectionEnd === 4,
        `${why} left "${input.value}", selected ${input.selectionStart} to ${input.selectionEnd}, focus on ${document.activeElement?.tagName}`);
      assert(!saved.length, `${why} saved ${saved.join()}`);
    },
  };
}

const checks: Record<string, Body> = {
  "a result list stays where it was scrolled while the workspace updates": async (scope, render) => {
    const show = (query: string) => render(<SearchDialog title="Commands" placeholder="" query={query} onQueryChange={() => {}} empty="" onClose={() => {}}
      items={Array.from({ length: 80 }, (_, index) => ({ id: `row-${index}`, label: `Command ${index}`, group: "All", onSelect: () => {} }))} />);
    await show("");
    const list = scope.querySelector<HTMLElement>(".palette-list")!;
    assert(list.scrollHeight > list.clientHeight + 300, "The list does not scroll");
    // It shows its selection once more when it is first measured.
    await settle();
    list.scrollTop = 300; await settle();
    assert(list.scrollTop === 300, "The list did not scroll");
    await show("");
    assert(list.scrollTop === 300, `An update scrolled the list from 300 to ${list.scrollTop}`);
    key(scope.querySelector("input")!, "ArrowDown"); await settle();
    const row = scope.querySelector('[aria-selected="true"]')!.getBoundingClientRect(), box = list.getBoundingClientRect();
    assert(row.top >= box.top - 1 && row.bottom <= box.bottom + 1, "An arrow key left the selected row out of view");
    list.scrollTop = 300; await settle();
    await show("c");
    assert(list.scrollTop < 100, "A new search did not show its first result");
  },
  "a rename stays put while its conversation starts to wait on an answer": async (scope, render) => {
    const page = await renaming(scope, render, "recent", [thread("a"), thread("b")], [{ id: "r1", sessionId: "a", projectId: "p", status: "running", createdAt: at }]);
    await page.change({ projectRuns: [{ id: "r1", sessionId: "a", projectId: "p", status: "approval_required", createdAt: at }] });
    page.kept("A request for approval");
    key(page.field()!, "Enter"); await settle();
    assert(page.saved.join() === "a:Half typed", `Enter saved ${page.saved.join()}`);
    assert(!page.field() && scope.querySelector('.sidebar-waiting [data-thread-id="a"]'), "The row did not take its place once named");
  },
  "a rename stays put while its turn finishes under By status": async (scope, render) => {
    const page = await renaming(scope, render, "status", [thread("a"), thread("b")], [{ id: "r1", sessionId: "a", projectId: "p", status: "running", createdAt: at }]);
    await page.change({ projectRuns: [{ id: "r1", sessionId: "a", projectId: "p", status: "completed", hasResult: true, createdAt: at, completedAt: at }] });
    page.kept("A finished turn");
    key(page.field()!, "Escape"); await settle();
    assert(!page.saved.length && scope.querySelector('[aria-label="Ready for review"] [data-thread-id="a"]'), "The row did not move once the rename was cancelled");
  },
  "a rename stays put while its conversation is settled from elsewhere": async (scope, render) => {
    const page = await renaming(scope, render, "project", [thread("a"), thread("b")]);
    await page.change({ sessions: [thread("a", { settledAt: at }), thread("b")] });
    page.kept("Settling");
  },
  "a rename stays put while newer conversations push it past the cut": async (scope, render) => {
    const page = await renaming(scope, render, "project", [thread("a"), thread("b")]);
    const newer = ["c", "d", "e", "f"].map((id) => thread(id, { createdAt: "2026-11-02T00:00:00Z" }));
    await page.change({ sessions: [thread("a"), thread("b"), ...newer] });
    page.kept("Newer conversations");
  },
  "a rename ends when its conversation leaves the list": async (scope, render) => {
    const page = await renaming(scope, render, "recent", [thread("a"), thread("b")]);
    await page.change({ sessions: [thread("a", { state: "archived" }), thread("b")] });
    assert(!page.field(), "The title of an archived conversation is still open");
    await page.change({ sessions: [thread("a"), thread("b")] });
    assert(!page.field(), "The rename came back with the conversation");
    assert(!page.saved.length, `It saved ${page.saved.join()}`);
  },
  "the shortcuts sheet closes on the shortcut that opened it": async (scope, render) => {
    const keyBindings = effectiveKeymap([]);
    const Keys = () => { useKeymap(keyBindings, (action) => { if (action === "show-shortcuts") window.dispatchEvent(new CustomEvent(SHOW_SHORTCUTS_EVENT)); }); return null; };
    await render(<><Keys /><ShortcutsSheet /></>, { keyBindings, setSettingsTab: () => {} });
    const chord = async () => {
      const mac = /Mac/.test(navigator.userAgent);
      key(document.activeElement ?? document.body, "/", { code: "Slash", metaKey: mac, ctrlKey: !mac }); await settle();
    };
    await chord();
    assert(scope.querySelector(".shortcuts-sheet"), "The shortcut did not open the sheet");
    await chord();
    assert(!scope.querySelector(".shortcuts-sheet"), "The shortcut did not close the sheet");
    await chord();
    assert(scope.querySelector(".shortcuts-sheet"), "The shortcut did not open the sheet again");
    key(document.activeElement!, "Escape"); await settle();
    assert(!scope.querySelector(".shortcuts-sheet"), "Escape did not close the sheet");
  },
  "one open pull request is counted as one": async (scope, render) => {
    await render(<ProjectPullRequests projectId="one" projectName="Site" />, {}, { listPullRequests: async () => ({ items: [{ number: 4, title: "Rate limit" }] }) });
    const control = scope.querySelector<HTMLButtonElement>(".project-pulls")!;
    control.click();
    await until(() => control.classList.contains("has-count"), "No count");
    assert(control.title === "1 open pull request" && control.getAttribute("aria-label") === "1 open pull request in Site", `It says ${control.title} and ${control.getAttribute("aria-label")}`);
  },
  "a read that failed is announced": async (scope, render) => {
    const fails = async () => { throw new Error("Nothing answered"); };
    const alert = () => document.querySelector('[role="alert"]')?.textContent ?? "";
    const announced = async (what: string) => { await until(() => alert().includes("Nothing answered"), `${what} does not announce its error`); await render(null); };
    await render(<ProjectPullRequests projectId="failing" projectName="Site" />, {}, { listPullRequests: fails });
    scope.querySelector<HTMLButtonElement>(".project-pulls")!.click();
    await announced("The pull request list");
    await render(<SimulatorTools udid="a" apps={[]} touchReady agentAccess={false} onDetach={() => {}} act={async () => undefined} onClose={() => {}} />, {}, { readSimulatorSettings: fails });
    await announced("Simulator tools");
    await render(<ShareSettings reachable />, {}, { remoteStatus: fails, listShareLinks: fails, threadPresence: async () => [] });
    await announced("Share links");
    await render(<ProcessMonitor />, {}, { processMetrics: fails, processHistory: fails, hostState: fails });
    await announced("The process monitor");
    await render(<SignInDialog harness={{ id: "sample", name: "Sample", runtimeRoute: "direct" } as unknown as HarnessStatus} onClose={() => {}} />, { refresh: async () => {} }, { agentSignInOptions: async () => ({ methods: [], error: "Nothing answered" }) });
    await announced("Agent sign-in");
  },
  "keys on the mark-up toolbar and the attach card stay off the device": async (scope, render) => {
    const pane = await simulator(scope, render);
    await pane.markUp();
    button(scope, "Add to message")!.focus();
    await press("Enter");
    await until(() => !pane.canvas(), "Enter on Add to message did nothing");
    assert(!pane.actions.some((action) => action.type === "key"), "Enter on Add to message went to the device");
    await pane.menu("Device", "Detach simulator");
    const attach = await until(() => scope.querySelector<HTMLButtonElement>(".simulator-attach-button"), "No attach card");
    attach.focus();
    await press("Enter");
    await until(() => scope.querySelector(".simulator-screen img"), "Enter on Attach did not attach");
    assert(!pane.actions.some((action) => action.type === "key"), "Enter on Attach went to the detached device");
    // Attached and not marking up, the screen still types on the device.
    key(scope.querySelector(".simulator-screen")!, "Enter"); await settle();
    assert(pane.actions.some((action) => action.type === "key"), "The screen no longer takes keys");
  },
  "undo and Escape in the message leave the marks alone": async (scope, render) => {
    const pane = await simulator(scope, render);
    await pane.markUp();
    const undo = key(pane.field, "z", { metaKey: true });
    await settle();
    assert(!undo.defaultPrevented && !pane.undo().disabled, "Undo in the message removed a mark");
    key(pane.field, "Escape"); await settle();
    assert(pane.canvas(), "Escape in the message discarded the marks");
    const picker = scope.querySelector<HTMLButtonElement>(".simulator-picker-trigger")!;
    picker.click(); await settle();
    key(picker, "Escape"); await settle();
    assert(!scope.querySelector(".simulator-picker-menu") && pane.canvas(), "Escape on the device list discarded the marks too");
    key(document.body, "z", { metaKey: true }); await settle();
    assert(pane.undo().disabled, "Undo over the drawing did nothing");
    key(scope.querySelector(".simulator-screen")!, "Escape"); await settle();
    assert(!pane.canvas(), "Escape over the drawing did not stop marking up");
  },
  "a marked-up picture does not follow to another device": async (scope, render) => {
    const pane = await simulator(scope, render);
    await pane.markUp();
    scope.querySelector<HTMLButtonElement>(".simulator-picker-trigger")!.click(); await settle();
    Array.from(scope.querySelectorAll<HTMLButtonElement>('[role="option"]')).find((node) => node.textContent?.includes("Phone B"))!.click(); await settle();
    click("Attach simulator");
    const image = await until(() => scope.querySelector<HTMLImageElement>(".simulator-screen img"), "Phone B has no screen");
    assert(!pane.canvas() && image.src === pane.frames.b, "Phone B shows Phone A's picture");
    // Detaching ends it too: attaching the same device again shows its live screen.
    await pane.markUp();
    await pane.menu("Device", "Detach simulator");
    click("Attach simulator");
    await until(() => scope.querySelector(".simulator-screen img"), "Phone B has no screen");
    assert(!pane.canvas(), "Marking up outlasted detaching");
  },
  "text and addresses the device did not take are kept": async (scope, render) => {
    let fail = true;
    const pane = await simulator(scope, render, async () => { if (fail) throw new Error("Touch input stopped."); return undefined; });
    const form = (label: string) => scope.querySelector<HTMLInputElement>(`[aria-label="${label}"]`);
    await pane.menu("Edit", "Type text…");
    const typing = form("Text to type on the simulator")!;
    fill(typing, "A long sentence"); await settle();
    typing.form!.requestSubmit();
    await until(() => pane.notices.length === 1, "The failure was not shown"); await settle();
    assert(typing.value === "A long sentence", "Text that was not typed was erased");
    fail = false; typing.form!.requestSubmit();
    await until(() => typing.value === "", "Typed text stayed in the field");
    fail = true;
    await pane.menu("Device", "Open a URL or deep link…");
    const address = form("URL to open on the simulator")!;
    fill(address, "nope://"); await settle();
    address.form!.requestSubmit();
    await until(() => pane.notices.length === 2, "The failure was not shown"); await settle();
    assert(form("URL to open on the simulator"), "An address that did not open closed the form");
    await pane.menu("Device", "Installed apps…");
    (await until(() => scope.querySelector<HTMLButtonElement>(".simulator-app-list .preview-menu-item"), "No apps")).click();
    await until(() => pane.notices.length === 3, "The failure was not shown"); await settle();
    assert(scope.querySelector(".simulator-app-list"), "An app that did not start closed the list");
  },
  "Details opens only the menu that was asked for, and names this computer's file manager": async (scope, render) => {
    const project = { id: "p", name: "Site", workingDirectory: "/work/site" };
    const app = { id: "/Applications/Editor.app", name: "Editor", kind: "editor" };
    await render(<ToastProvider><SurfaceBar /></ToastProvider>, {
      project, projects: [project], git: { isRepo: true, available: true, branch: "main", branches: ["main", "next"], files: [] }, keyBindings: [], checkoutBranch: async () => {},
    }, { platform: "win32", listProjectActionRuns: async () => [], redoPoint: async () => null, listOpenInApps: async () => ({ apps: [app] }), onOpenInApps: () => () => {} });
    const details = () => document.querySelector(".session-details");
    const branches = () => document.querySelector(".branch-menu");
    const apps = () => details()?.querySelector('[aria-haspopup][aria-expanded="true"]:not([title="Switch or create a branch"])');
    window.dispatchEvent(new Event(OPEN_IN_EVENT));
    await until(apps, "Open in did not show the apps");
    const reveal = details()!.querySelector('[aria-label^="Reveal"]')!;
    assert(reveal.getAttribute("aria-label") === "Reveal in File Explorer" && reveal.getAttribute("title") === "Reveal in File Explorer", `The folder button says ${reveal.getAttribute("aria-label")}`);
    const dismiss = async () => { document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true })); await until(() => !details(), "Details stayed open"); };
    await dismiss();
    window.dispatchEvent(new Event(OPEN_BRANCH_MENU_EVENT));
    await until(branches, "Switch branch did not show the branches"); await settle();
    assert(!apps(), "Switch branch opened the apps as well");
    await dismiss();
    window.dispatchEvent(new Event(OPEN_IN_EVENT));
    await until(apps, "Open in did not show the apps"); await settle();
    assert(!branches(), "Open in opened the branches as well");
  },
  "a dragged project's line is where it lands": async (scope, render) => {
    localStorage.setItem(SIDEBAR_GROUPING_KEY, "project");
    const projects = ["a", "b", "c"].map((id) => ({ id, name: `Project ${id}` }));
    let order: string[] = [];
    await render(<ToastProvider><Sidebar /></ToastProvider>, {
      view: "chat", ready: true, projects, projectId: "a", sidebarCollapsed: false, sidebarWidth: 264, setSidebarWidth: () => {}, keyBindings: [], connected: true, status: { state: "connected" }, refresh: async () => {},
      sessions: [{ id: "t", projectId: "b", title: "In project b", state: "active", createdAt: at, updatedAt: at }],
    }, { updateStatus: async () => ({ state: "up-to-date", current: "1.0.0" }), reorderProjects: async (ids: string[]) => { order = ids; } });
    const row = (id: string) => scope.querySelector<HTMLElement>(`[data-project-id="${id}"]`)!;
    await until(() => row("b"), "No projects");
    const transfer = new DataTransfer();
    const drag = async (type: string, id: string) => { row(id).dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: transfer })); await settle(); };
    /** Where the line is drawn, from whichever element carries it. */
    const line = () => {
      for (const node of Array.from(scope.querySelectorAll(".project-block, .project-row"))) {
        const style = getComputedStyle(node, "::before");
        if (style.content === "none" || style.position !== "absolute") continue;
        const box = node.getBoundingClientRect();
        return box.top + parseFloat(style.top);
      }
      throw new Error("No line is drawn");
    };
    await drag("dragstart", "a"); await drag("dragover", "b");
    const thread = scope.querySelector('[data-thread-id="t"]')!.getBoundingClientRect();
    assert(line() >= thread.bottom - 2, `Dragging down draws the line at ${line()}, above the end of the project at ${thread.bottom}`);
    await drag("drop", "b");
    assert(order.join() === "b,a,c", `It landed at ${order.join()}`);
    await drag("dragstart", "c"); await drag("dragover", "b");
    assert(Math.abs(line() - row("b").getBoundingClientRect().top) <= 2, "Dragging up does not draw the line above the project");
    await drag("drop", "b");
    assert(order.join() === "a,c,b", `It landed at ${order.join()}`);
  },
  "Left on a file at the top of the tree stays there": async (scope, render) => {
    const file = (path: string): FileEntry => ({ name: path, path, type: "file" });
    const noop = () => {};
    await render(<FileTreePane listing={[file("App.ts"), file("App.tsx")]} expanded={new Set()} childrenByDir={{}} searchHits={null} fileSearch="" folderRoots={[]} activeRoot="/work" gitFiles={[]}
      onRefresh={noop} onExpandAll={noop} onCollapseAll={noop} onFileSearchChange={noop} onClearSearch={noop} onOpenRoot={noop} onToggleFolder={noop} onPreviewFile={noop} directoryStates={{ "": { loaded: true } as never }} />);
    const row = scope.querySelector<HTMLElement>('[data-path="App.tsx"]')!;
    row.focus();
    key(row, "ArrowLeft");
    assert(document.activeElement === row, `Focus moved to ${(document.activeElement as HTMLElement).dataset.path}`);
  },
  "a whole attachment's preview does not look cut": async (scope, render) => {
    const show = (excerpt: string, size: number) => render(<ContextChip attachment={{ id: "x", name: "output.md", path: "/x", size, mimeType: "text/markdown" } as never} context={{ kind: "url", label: "Output", excerpt }} onRemove={() => {}} />);
    await show("café ✓", new TextEncoder().encode("café ✓").length);
    scope.querySelector<HTMLButtonElement>(".composer-context-open")!.click(); await settle();
    const text = () => scope.querySelector(".composer-context-preview pre")!.textContent;
    assert(text() === "café ✓", `The preview reads ${text()}`);
    await show("caf", 4000);
    assert(text()!.endsWith("…"), "A cut preview does not say so");
  },
  "a changed file's row shows its diff again": async (scope, render) => {
    const patch = `diff --git a/a.ts b/a.ts\n--- a/a.ts\n+++ b/a.ts\n@@ -0,0 +1 @@\n+const a = 1;\n`;
    await render(<TurnOutcome run={{ ...run, id: "saved", status: "completed", checkpointRef: "saved" }} />, {}, {
      listRunEventPage: async () => ({ events: [], hasMore: false }), turnDiff: async () => ({ available: true, patch, files: [{ path: "a.ts", added: 1, removed: 0 }] }),
    });
    const row = await until(() => scope.querySelector<HTMLButtonElement>(".changed-file-row"), "No changed file");
    scope.querySelector<HTMLDetailsElement>(".changed-files details")!.open = true;
    row.click();
    const diff = await until(() => scope.querySelector<HTMLElement>(".turn-saved-diff"), "No diff");
    await until(() => document.activeElement === diff, "The first press did not go to the diff");
    row.focus(); row.click(); await settle();
    assert(document.activeElement === diff, "Pressing the row again did nothing");
  },
  "the live changed-files card opens Review under its own name": async (scope, render) => {
    const tabs: string[] = [];
    const project = { id: "p", name: "Site", workingDirectory: "/work" };
    const event = { id: "e", runId: "r", sessionId: "s", timestamp: at, type: "tool.completed", message: "Edit a.ts", data: { streamKind: "tool", toolCallId: "e", title: "Edit a.ts", status: "completed", kind: "edit", path: "/work/src/a.ts", locations: [{ path: "/work/src/a.ts" }] } } as unknown as RunEvent;
    await render(<ToastProvider><Conversation /></ToastProvider>, {
      project, projects: [project], projectId: "p", session: { id: "s", projectId: "p", title: "Work", state: "active", createdAt: at, updatedAt: at, workingDirectory: "/work" }, sessionId: "s",
      view: "chat", ready: true, connected: true, status: { state: "connected" }, messages: [], steps: [], agents: [], stoppingRunIds: [], keyBindings: [],
      activeRun: run, runs: [run], events: [event], projectSettings: DEFAULT_CAPSULE_SETTINGS, setInspectorTab: (tab: string) => tabs.push(tab), setInspectorOpen: () => {},
    }, { forkBranches: async () => [], redoPoint: async () => null, listRunEventPage: async () => ({ events: [event], hasMore: false }) });
    const card = await until(() => scope.querySelector<HTMLButtonElement>(".turn-files-diff-btn") ?? (scope.querySelector<HTMLButtonElement>(".run-summary-header")?.click(), undefined), "No changed-files card");
    card.click();
    assert(tabs.join() === "changes", `It opened ${tabs.join()}`);
  },
  "Searching for a branch reads spaces and dashes alike, and offers one whose folder is gone": async (scope, render) => {
    const did: string[] = [];
    const project = { id: "p", name: "Site", workingDirectory: "/work/site" };
    await render(<ToastProvider><SurfaceBar /></ToastProvider>, {
      project, projects: [project], keyBindings: [],
      git: { isRepo: true, available: true, branch: "main", branches: ["fix-login", "fix-login-old", "lost", "main", "taken-name"], files: [], checkedOutElsewhere: { "taken-name": "/work/other" }, missingWorktrees: { lost: "/work/gone" } },
      checkoutBranch: async (name: string) => { did.push(`switch ${name}`); }, gitCreateBranch: async (name: string) => { did.push(`create ${name}`); },
    }, { platform: "darwin", listProjectActionRuns: async () => [], redoPoint: async () => null, listOpenInApps: async () => ({ apps: [] }), onOpenInApps: () => () => {} });
    const search = async (text: string) => {
      if (!document.querySelector(".branch-menu")) window.dispatchEvent(new Event(OPEN_BRANCH_MENU_EVENT));
      const field = await until(() => document.querySelector<HTMLInputElement>(".branch-menu-search"), "No branch search");
      fill(field, text); await settle();
      return field;
    };
    const rows = () => Array.from(document.querySelectorAll(".branch-menu button .mono"), (node) => node.textContent);
    key(await search("Fix login"), "Enter"); await settle();
    assert(did.join() === "switch fix-login", `Enter on “Fix login” did: ${did.join()}`);
    const taken = await search("taken name");
    assert(rows().includes("taken-name"), `“taken name” found ${rows().join()}`);
    key(taken, "Enter"); await settle();
    assert(did.length === 1, `Enter on a branch open elsewhere did: ${did.join()}`);
    await search("lost");
    const lost = Array.from(document.querySelectorAll<HTMLButtonElement>(".branch-menu button")).find((node) => node.querySelector(".mono")?.textContent === "lost")!;
    assert(lost.textContent?.includes("folder missing") && lost.title.includes("/work/gone") && !lost.disabled, `A branch whose folder is gone says “${lost.textContent}”`);
    lost.click(); await settle();
    assert(did.at(-1) === "switch lost", "Choosing it did not lead to what to do about it");
  },
  "Review keeps its place for each scope, pull request and commit": async (scope, render) => {
    const patch = (name: string, lines: number) => `diff --git a/${name} b/${name}\nnew file mode 100644\n--- /dev/null\n+++ b/${name}\n@@ -0,0 +1,${lines} @@\n${Array.from({ length: lines }, (_, index) => `+line ${index}`).join("\n")}\n`;
    const pull = { number: 7, title: "Faster search", url: "https://github.com/example/repo/pull/7", isDraft: false, state: "OPEN" };
    const commits = ["a", "b"].map((letter) => ({ oid: letter.repeat(40), title: `Commit ${letter}`, authors: [] }));
    const detail = { ...pull, body: "", checkRuns: [], additions: 1, deletions: 0, changedFiles: 1, labels: [], reviewers: [], activity: [], commits, files: [], diff: patch("whole.txt", 200) };
    const project = { id: "p", name: "Site", workingDirectory: "/work/site" };
    scope.style.cssText = "display:flex;width:900px;height:420px";
    await render(<ToastProvider><Inspector /></ToastProvider>, {
      project, projectId: "p", projects: [project], session: { id: "s", projectId: "p" }, sessions: [], files: [], steps: [], artifacts: [], keyBindings: [], fileRevision: 0,
      git: { isRepo: true, available: true, branch: "main", branches: ["main"], files: [], dirty: false }, inspectorTab: "changes", inspectorOpen: true, setInspectorTab: () => {}, setInspectorOpen: () => {},
      gitFetch: async () => {}, reloadGit: async () => {}, gitFailure: () => undefined, clearRequestedFile: () => {}, setDraft: () => {},
    }, {
      listFiles: async () => [], listLocalServers: async () => [], listRunPage: async () => ({ runs: [], hasMore: false }), listPullRequests: async () => ({ items: [pull] }), getPullRequest: async () => detail,
      getCommitDiff: async (_project: string, oid: string) => patch(`${oid[0]}.txt`, 200), gitReviewTargets: async () => ({ bases: { local: [], remote: [] }, commits: [] }),
      gitScopedDiff: async (_project: string, kind: string) => ({ patch: patch(`${kind}.txt`, 200) }), listProjectActionRuns: async () => [],
    });
    const pane = () => scope.querySelector<HTMLElement>('[data-keymap-context="review"]')!;
    const shows = (name: string) => until(() => pane()?.textContent?.includes(name) && pane().scrollHeight > pane().clientHeight + 500, `Review does not show ${name}`);
    const leaveAt = async (top: number) => { pane().scrollTop = top; await settle(); };
    const at = (top: number, where: string) => assert(Math.abs(pane().scrollTop - top) < 2, `${where} opened at ${pane().scrollTop}, not ${top}`);
    const scopeSelect = () => pane().querySelector<HTMLSelectElement>(".review-scope-select select")!;
    await shows("uncommitted.txt"); await leaveAt(400);
    fill(scopeSelect(), "branch"); await shows("branch.txt"); await settle();
    at(0, "Branch changes"); await leaveAt(150);
    fill(scopeSelect(), "uncommitted"); await shows("uncommitted.txt"); await settle();
    at(400, "Uncommitted changes");
    fill(scopeSelect(), "branch"); await shows("branch.txt"); await settle();
    at(150, "Branch changes again");

    (await until(() => pane().querySelector<HTMLButtonElement>(".panel-pr-row"), "No pull request listed")).click();
    (await until(() => document.getElementById("pr-tab-code"), "No Code tab")).click();
    await shows("whole.txt"); await leaveAt(300);
    const commit = () => pane().querySelector<HTMLSelectElement>(".pr-commit-select")!;
    fill(commit(), commits[0]!.oid); await shows("a.txt"); await settle();
    at(0, "A commit"); await leaveAt(220);
    fill(commit(), ""); await shows("whole.txt"); await settle();
    at(300, "All commits");
    fill(commit(), commits[0]!.oid); await shows("a.txt"); await settle();
    at(220, "The commit again");
  },
};

window.runControlRegressions = async () => {
  const host = document.getElementById("root")!;
  Object.assign(window, { capsule: { homeDir: "/home/me", platform: "win32" } });
  const failures: string[] = [];
  await each(Object.entries(checks).map(([name, body]) => [name, async () => {
    const scope = document.createElement("div");
    host.append(scope);
    const root = createRoot(scope);
    localStorage.clear();
    let version = 0;
    try {
      await body(scope, async (node, values, api) => {
        window.testWorkspace = workspace(values, api);
        // A new element each time, so a changed workspace is read again.
        root.render(<div style={{ display: "contents" }} data-version={version += 1}>{node}</div>);
        await settle();
      });
    } finally { root.unmount(); scope.remove(); await settle(); }
  }]), failures);
  if (failures.length) throw new Error(failures.join("\n\n"));
  return "Shell regressions passed";
};
