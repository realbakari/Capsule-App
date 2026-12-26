import { useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { createRoot } from "react-dom/client";
import { DEFAULT_CAPSULE_SETTINGS, type Session } from "@capsule/shared";
import { ActionMenu } from "../features/shell/ActionMenu";
import { Sidebar } from "../features/shell/Sidebar";
import { BestOfNProvider } from "../features/best-of-n/BestOfN";
import { MenuSelect } from "../features/shell/MenuSelect";
import { isMac } from "../lib/keybindings";
import { useModalFocus } from "../lib/modal-focus";
import { SIDEBAR_GROUPING_KEY } from "../lib/sidebar";
import { ToastProvider, useToasts } from "../lib/toasts";
import { WorkspaceProvider, useWorkspace } from "../lib/workspace.js";

function assert(value: unknown, message: string): asserts value { if (!value) throw new Error(message); }
const settle = () => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
async function until(check: () => unknown, detail: string) {
  const deadline = performance.now() + 4000;
  while (!check()) {
    if (performance.now() > deadline) throw new Error(`Shell recovery timed out: ${detail}`);
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}
const press = (target: EventTarget, key: string) => target.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
const rows = (id: string) => Array.from(document.querySelectorAll<HTMLElement>(`[data-thread-id="${id}"]`));

/** Checks run one by one so a run against older code lists everything that is wrong, not only the first. */
async function each(checks: Array<[string, () => Promise<void>]>, failures: string[]) {
  for (const [name, check] of checks) {
    try { await check(); }
    catch (error) { failures.push(`${name}: ${error instanceof Error ? error.message : String(error)}`); }
  }
}

/** The real provider: opening folders and threads, starting and deleting, and the panel keys. */
async function provider(host: HTMLElement, failures: string[]) {
  const original = window.capsule;
  let state!: ReturnType<typeof useWorkspace>;
  let toasts!: ReturnType<typeof useToasts>;
  function Capture() {
    const workspace = useWorkspace(), current = useToasts();
    useLayoutEffect(() => { state = workspace; toasts = current; });
    return null;
  }
  const emit = new Map<string, Set<(payload: unknown) => void>>();
  const send = (command: string, extra = {}) => emit.get("state")?.forEach((listen) => listen({ command, ...extra }));
  const projects: Array<{ id: string; name: string; workingDirectory?: string }> = [
    { id: "one", name: "One", workingDirectory: "/tmp/one" }, { id: "two", name: "Two", workingDirectory: "/tmp/two" }];
  const sessions = [
    { id: "s1", projectId: "one", title: "First", state: "active" }, { id: "s2", projectId: "two", title: "Second", state: "active" },
  ] as Session[];
  const calls: string[] = [];
  let folder = "", failCreate = false, release: (() => void) | undefined;
  localStorage.clear();
  window.capsule = {
    ...original, isDesktop: true,
    listProjects: async () => [...projects], listAgents: async () => [{ id: "general", name: "Fixture" }], listSkills: async () => [],
    getStatus: async () => ({ kind: "openclaw", state: "connected" }), getSubsystemStatus: async () => ({}),
    listApprovals: async () => [], listHarnesses: async () => [], listHarnessSessions: async () => [],
    getSettings: async () => ({ ...DEFAULT_CAPSULE_SETTINGS, defaultMode: "chat", defaultAgentId: "general" }),
    listSessions: async () => [...sessions], listRuns: async () => [], listLatestRuns: async () => [], listRunPage: async () => ({ runs: [], hasMore: false }),
    listMessagePage: async () => ({ messages: [], hasMore: false }), listFiles: async () => [],
    gitStatus: async () => ({ isRepo: true, branch: "main", branches: ["main"], files: [{ path: "new.txt", code: "??" }], dirty: true, changed: 1 }),
    gitDiscard: async (_project: string, path: string) => { calls.push(`discard:${path}`); return { isRepo: true, branches: [], files: [] }; },
    on: (event: string, listen: (payload: unknown) => void) => {
      const set = emit.get(event) ?? new Set(); set.add(listen); emit.set(event, set);
      return () => { set.delete(listen); };
    },
    pickDirectory: async () => folder,
    createProject: async (input: { name: string; workingDirectory: string }) => { const project = { ...input, id: `p${projects.length}` }; projects.push(project); calls.push(`create-project:${input.workingDirectory}`); return project; },
    updateProject: async (id: string) => { calls.push(`update-project:${id}`); },
    createSession: async (input: Partial<Session>) => {
      calls.push("create-session");
      if (failCreate) throw new Error("Disk is full");
      await new Promise<void>((resolve) => { release = resolve; });
      const session = { ...input, id: `n${sessions.length}`, state: "active" } as Session; sessions.push(session); return session;
    },
    deleteSession: async () => { throw new Error("The worktree has unsaved work"); },
    deleteProject: async () => { throw new Error("A turn is running"); },
  } as unknown as typeof original;
  const root = createRoot(host);
  try {
    root.render(<ToastProvider><WorkspaceProvider><Capture /></WorkspaceProvider></ToastProvider>);
    await until(() => state?.ready && state.sessionId, "provider ready");
    await each([
      ["Opening a thread from a notification", async () => {
        send("open-session", { sessionId: "s2" });
        await until(() => state.sessionId === "s2", "thread selected");
        assert(state.projectId === "two" && state.project?.id === "two", `the thread opened under project ${state.projectId}`);
      }],
      ["Opening a folder that is a project", async () => {
        folder = "/private/tmp/one/";
        send("open-folder");
        await until(() => state.projectId === "one", "existing project opened");
        assert(!calls.some((call) => /project/.test(call)), `the folder changed a project: ${calls.join()}`);
      }],
      ["Opening a new folder", async () => {
        folder = "/tmp/three"; calls.length = 0;
        send("open-folder");
        await until(() => state.project?.workingDirectory === "/tmp/three", "new project opened");
        assert(calls.join() === "create-project:/tmp/three", `got ${calls.join()}`);
      }],
      ["Starting twice", async () => {
        calls.length = 0;
        const first = state.createTask("one"), second = state.createTask("one");
        await until(() => release, "creation started");
        await settle();
        release!();
        await Promise.race([Promise.all([first, second]), new Promise((resolve) => setTimeout(resolve, 500))]);
        assert(calls.length === 1, `a double click started ${calls.length} conversations`);
      }],
      ["Starting fails", async () => {
        failCreate = true;
        await state.createTask("one");
        await until(() => toasts.toasts.some((toast) => toast.detail?.includes("Disk is full")), "failure shown");
      }],
      ["Deleting fails", async () => {
        state.deleteSession("s1"); await until(() => state.confirm, "confirmation");
        state.confirm!.onConfirm();
        await until(() => toasts.toasts.some((toast) => toast.detail?.includes("unsaved work")), "conversation failure shown");
        assert(!state.confirm, "the dialog still covers the failure");
        state.deleteProject("two"); await until(() => state.confirm, "confirmation");
        state.confirm!.onConfirm();
        await until(() => toasts.toasts.some((toast) => toast.detail?.includes("turn is running")), "project failure shown");
      }],
      ["Deleting a conversation with a worktree", async () => {
        const api = window.capsule as unknown as Record<string, unknown>;
        const target = sessions.find((item) => item.id === "s1")!;
        target.workspaceMode = "worktree";
        api.inspectSessionRemoval = async () => ({ path: "/w/one", uncommitted: ["app.ts"], uncommittedCount: 1, localFiles: [".env"], localCount: 1, rebuilt: [] });
        api.deleteSession = async (id: string) => { calls.push(`delete:${id}`); return { kept: { path: "/w/one", reason: "It holds work that is not committed." } }; };
        await state.refresh();
        await until(() => state.sessions.find((item) => item.id === "s1")?.workspaceMode === "worktree", "worktree conversation listed");
        calls.length = 0;
        state.deleteSession("s1"); await until(() => state.confirm, "confirmation");
        assert(state.confirm!.detail?.includes(".env") && calls.length === 0, `files that go are not named first: ${state.confirm!.detail}`);
        state.confirm!.onConfirm();
        await until(() => toasts.toasts.some((toast) => toast.detail?.includes("/w/one. It holds work")), "the folder that stayed is named");
        api.inspectSessionRemoval = async () => { throw new Error("The folder is locked"); };
        state.deleteSession("s1"); await until(() => state.confirm, "confirmation");
        assert(state.confirm!.detail?.includes("could not be checked. The folder is locked"), `an unread folder is not said: ${state.confirm!.detail}`);
        state.setConfirm(undefined);
        target.workspaceMode = undefined;
      }],
      ["Panel keys from the board", async () => {
        state.setInspectorOpen(true); state.setTerminalOpen(false); state.setView("board");
        await until(() => state.view === "board", "board");
        const togglePanel = () => window.dispatchEvent(new KeyboardEvent("keydown", { key: "\\", code: "Backslash", [isMac() ? "metaKey" : "ctrlKey"]: true, cancelable: true }));
        togglePanel(); await until(() => state.view === "chat", "back to the chat");
        assert(state.inspectorOpen, "the panel closed unseen");
        togglePanel(); await until(() => !state.inspectorOpen, "panel closed in the chat");
        state.setView("settings"); await until(() => state.view === "settings", "settings");
        window.dispatchEvent(new KeyboardEvent("keydown", { key: "`", code: "Backquote", ctrlKey: true, cancelable: true }));
        await until(() => state.terminalOpen && state.view === "chat", "terminal shown");
      }],
      ["Discarding a file", async () => {
        calls.length = 0;
        state.gitDiscard("new.txt"); await until(() => state.confirm, "confirmation");
        assert(/Trash/.test(state.confirm!.detail ?? ""), "a file Git has no copy of is not said to go to the Trash");
        state.confirm!.onConfirm();
        await until(() => calls.includes("discard:new.txt") && !state.confirm, "discarded");
      }],
    ], failures);
  } finally { root.unmount(); window.capsule = original; localStorage.clear(); }
}

function sidebarFixture(base: Record<string, unknown>) {
  const at = "2026-09-01T00:00:00Z";
  const session = (id: string, extra = {}) => ({ id, projectId: "alpha", title: `Thread ${id}`, state: "active", createdAt: at, updatedAt: at, ...extra });
  const calls: string[] = [];
  let select: (id: string) => void = () => {};
  const sessions = [
    session("pin-a", { pinned: true, pinOrder: 0 }), session("pin-b", { pinned: true, pinOrder: 1 }), session("pin-c", { pinned: true, pinOrder: 2 }),
    session("tagged", { tags: ["one", "two"] }), session("napping", { snoozedUntil: "2099-01-01T00:00:00Z" }),
    session("left", { groupId: "g" }), session("right", { groupId: "g" }),
  ];
  function Fixture() {
    const [sessionId, setSessionId] = useState("tagged");
    const [width, setWidth] = useState(264);
    select = setSessionId;
    window.testWorkspace = {
      ...base, view: "chat", ready: true, projects: [{ id: "alpha", name: "Alpha" }], sessions, projectRuns: [], projectId: "alpha", sessionId,
      sidebarCollapsed: false, sidebarWidth: width, setSidebarWidth: (value: number) => { calls.push(`width:${value}`); setWidth(value); },
      approvals: [], harnessSessions: [], keyBindings: [], setView: () => {}, setNotice: () => {},
      setProjectId: (_project: string, id?: string) => { if (id) setSessionId(id); },
      movePinnedSession: async (_project: string, source: string, target: string) => { calls.push(`move:${source}:${target}`); },
      reorderPinnedSessions: async (_project: string, order: string[]) => { calls.push(`order:${order.join()}`); },
      renameProject: async () => true, renameSession: async () => true,
      api: { on: () => () => {}, updateStatus: async () => ({ state: "current" }), isDesktop: true,
        listThreadGroups: async () => [{ id: "g", projectId: "alpha", kind: "best-of-n", prompt: "Compare two", candidates: [], createdAt: at }],
        search: async () => ({ projects: [], sessions: [], runs: [], messages: [] }) },
    };
    return <div className="app" style={{ "--sidebar-width": `${width}px` } as CSSProperties}><BestOfNProvider><Sidebar /></BestOfNProvider></div>;
  }
  return { Fixture, calls, select: (id: string) => select(id) };
}

async function sidebar(host: HTMLElement, base: Record<string, unknown>, failures: string[]) {
  const previous = window.testWorkspace;
  const saved = localStorage.getItem(SIDEBAR_GROUPING_KEY);
  const mount = async (grouping: string) => {
    localStorage.setItem(SIDEBAR_GROUPING_KEY, grouping);
    const fixture = sidebarFixture(base);
    const root = createRoot(host);
    root.render(<fixture.Fixture />); await settle();
    return { ...fixture, root };
  };
  const search = async (value: string) => {
    const input = document.querySelector<HTMLInputElement>('input[aria-label="Search conversations"]')!;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true })); await settle();
  };
  await each([
    ["Renaming by tag", async () => {
      const { root } = await mount("tag");
      try {
        assert(rows("tagged").length === 2, "the fixture thread is not under both tags");
        rows("tagged")[1]!.focus(); press(rows("tagged")[1]!, "F2"); await settle();
        assert(document.querySelectorAll('input[aria-label="Conversation title"]').length === 1, "a rename opened in both tags");
        press(document.activeElement!, "Escape"); await settle(); await settle();
        assert(document.activeElement === rows("tagged")[1], "the rename did not give focus back to its own row");
      } finally { root.unmount(); }
    }],
    ["Recent while searching", async () => {
      const { root } = await mount("recent");
      try {
        assert(!rows("napping").length, "a snoozed thread shows in Recent");
        await search("napping");
        assert(rows("napping").length === 1, "search does not find a snoozed thread");
      } finally { root.unmount(); }
    }],
    ["Folding while searching", async () => {
      const { root } = await mount("project");
      try {
        await search("thread");
        const toggle = () => document.querySelector<HTMLButtonElement>(".project-toggle")!;
        toggle().click(); await settle();
        assert(toggle().getAttribute("aria-expanded") === "false", "a project cannot be folded while searching");
        await search("");
        assert(toggle().getAttribute("aria-expanded") === "true", "a fold made while searching was saved");
      } finally { root.unmount(); }
    }],
    ["Dragging a pinned thread while filtered", async () => {
      const { root, calls } = await mount("project");
      try {
        await search("pin-");
        const data = new DataTransfer(); data.setData("text/plain", "pin-c");
        rows("pin-a")[0]!.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: data })); await settle();
        assert(calls.includes("move:pin-c:pin-a"), `the drop sent ${calls.join() || "nothing"}`);
      } finally { root.unmount(); }
    }],
    ["Opening a comparison", async () => {
      const { root, select } = await mount("project");
      try {
        const group = () => document.querySelector<HTMLElement>(".thread-group-row");
        await until(group, "comparison row");
        group()!.click(); await settle();
        rows("left")[0]!.click(); await settle();
        assert(group()!.getAttribute("aria-expanded") === "true" && rows("left").length, "choosing a candidate folded its comparison");
        group()!.click(); await settle();
        assert(group()!.getAttribute("aria-expanded") === "false", "an open comparison cannot be folded");
        select("right"); await settle(); await settle();
        assert(rows("right").length, "reaching a candidate left its comparison folded");
      } finally { root.unmount(); }
    }],
    ["Dragging the sidebar's edge", async () => {
      const { root, calls } = await mount("project");
      try {
        const pointer = (target: EventTarget, type: string, clientX: number) =>
          target.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, clientX, button: 0, pointerId: 1, isPrimary: true }));
        pointer(document.querySelector(".sidebar-rail")!, "pointerdown", 264);
        for (const x of [270, 280, 290]) pointer(window, "pointermove", x);
        await settle();
        assert(calls.length === 0, `the width was saved ${calls.length} times during the drag`);
        assert(document.querySelector<HTMLElement>(".app")!.style.getPropertyValue("--sidebar-width") === "290px", "the sidebar does not follow the pointer");
        pointer(window, "pointerup", 300); await settle();
        assert(calls.join() === "width:300", `the release saved ${calls.join() || "nothing"}`);
        const rail = document.querySelector<HTMLElement>(".sidebar-rail")!;
        press(rail, "ArrowLeft"); await settle();
        assert(rail.getAttribute("aria-valuenow") === "284", "the edge cannot be moved by keyboard");
      } finally { root.unmount(); }
    }],
  ], failures);
  if (saved === null) localStorage.removeItem(SIDEBAR_GROUPING_KEY); else localStorage.setItem(SIDEBAR_GROUPING_KEY, saved);
  window.testWorkspace = previous;
}

/** A menu over a page with two scrollers, and a dialog opened from that menu with a dropdown inside. */
async function layers(host: HTMLElement, failures: string[]) {
  const root = createRoot(host);
  let closes = 0;
  function Dialog({ onClose }: { onClose: () => void }) {
    const card = useRef<HTMLDivElement>(null);
    useModalFocus(card, true, onClose, "button");
    return <div ref={card} role="dialog" tabIndex={-1} id="shell-dialog"><button type="button">First</button>
      <MenuSelect ariaLabel="Choice" value="a" options={[{ id: "a", label: "A" }, { id: "b", label: "B" }]} onChange={() => {}} /></div>;
  }
  function Fixture() {
    const [menu, setMenu] = useState(false);
    const [dialog, setDialog] = useState(false);
    return <>
      <div style={{ position: "fixed", left: 0, top: 0, width: 200, height: 200, overflow: "auto" }} id="shell-near">
        <button type="button" id="shell-opener" onClick={() => setMenu(true)}>Open</button><div style={{ height: 900 }} /></div>
      <div style={{ position: "fixed", left: 300, top: 0, width: 200, height: 200, overflow: "auto" }} id="shell-far"><div style={{ height: 900 }} /></div>
      {menu && <ActionMenu items={[{ id: "dialog", label: "Open dialog" }]} point={{ x: 20, y: 20 }} keyboard
        onClose={() => setMenu(false)} onSelect={() => { setMenu(false); setDialog(true); }} />}
      {dialog && <Dialog onClose={() => { closes += 1; setDialog(false); }} />}
    </>;
  }
  const menu = () => document.querySelector<HTMLElement>(".action-menu");
  const scroll = async (id: string) => { document.getElementById(id)!.scrollTop += 40; await settle(); await settle(); };
  try {
    root.render(<Fixture />); await settle();
    const opener = document.getElementById("shell-opener")!;
    const openMenu = async () => { opener.focus(); opener.click(); await until(() => menu()?.contains(document.activeElement), "menu focused"); await settle(); };
    await each([
      ["Scrolling beside a menu", async () => {
        await openMenu(); await scroll("shell-far");
        assert(menu(), "a scroll elsewhere closed the menu");
        await scroll("shell-near");
        assert(!menu(), "the menu stayed after its trigger scrolled away");
      }],
      ["Closing a menu", async () => {
        // The scroll is reported a frame later. Arriving after the menu opened, it closes it, as a scroll should.
        document.getElementById("shell-near")!.scrollTop = 0; await settle(); await settle();
        if (!menu()) await openMenu();
        assert(menu(), "the menu closed before Escape was pressed");
        press(document.activeElement!, "Escape"); await settle();
        assert(document.activeElement === opener, "Escape in a menu did not return focus to what opened it");
      }],
      ["Escape in a dropdown", async () => {
        await openMenu();
        menu()!.querySelector<HTMLElement>('[role="menuitem"]')!.click();
        await until(() => document.getElementById("shell-dialog")?.contains(document.activeElement), "dialog focused");
        document.querySelector<HTMLButtonElement>("#shell-dialog .menu-select-trigger")!.click();
        await until(() => document.querySelector(".menu-select-pop"), "dropdown open"); await settle();
        press(document.activeElement!, "Escape"); await settle();
        assert(!document.querySelector(".menu-select-pop"), "Escape left the dropdown open");
        assert(closes === 0 && document.getElementById("shell-dialog"), "Escape in the dropdown closed the dialog too");
        press(document.activeElement!, "Escape"); await settle();
        assert((closes as number) === 1, "a second Escape did not close the dialog");
        assert(document.activeElement === opener, "a dialog opened from a menu did not return focus to the menu's opener");
      }],
    ], failures);
  } finally { root.unmount(); }
}

export async function runShellRecoveryRegressions(host: HTMLElement, base: Record<string, unknown>) {
  const failures: string[] = [];
  await provider(host, failures);
  await sidebar(host, base, failures);
  await layers(host, failures);
  if (failures.length) throw new Error(`Shell recovery: ${failures.join(" | ")}`);
}
