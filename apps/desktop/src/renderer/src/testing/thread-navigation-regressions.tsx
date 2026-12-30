import { useLayoutEffect, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { DEFAULT_CAPSULE_SETTINGS, type Session } from "@capsule/shared";
import { Toasts } from "../features/toasts/Toasts";
import { publishSidebarOrder } from "../lib/session-cycle";
import { promptDraftKey, queuedEditKey } from "../lib/prompt-stash";
import { ToastProvider } from "../lib/toasts";
import { WorkspaceProvider } from "../lib/workspace.js";
import { useRealWorkspace as useWorkspace } from "./real-workspace";
import { Conversation } from "../features/conversation/Conversation";
import { ProjectView } from "../features/project/ProjectView";
import { Palette } from "../features/shell/Palette";
import { Titlebar } from "../features/shell/Titlebar";
import { useAttentionTitle } from "../features/triage/useAttentionTitle";
import { runSidebarPaletteRegressions } from "./sidebar-palette-regressions";
import { assert, button, fill, pause, settle, until, workspace as workspaceOf } from "./control-harness";

export const PROJECT = "navigation-project";
export const thread = (id: string, extra: Partial<Session> = {}): Session => ({
  id, title: id, projectId: PROJECT, agentId: "general", state: "active", createdAt: "2026-11-14T10:00:00.000Z", updatedAt: "2026-11-14T10:00:00.000Z", ...extra,
} as Session);

/** The real workspace over an in-memory engine that archives, restores and deletes. */
export async function withWorkspace(host: HTMLElement, threads: Session[], check: (state: () => ReturnType<typeof useWorkspace>, calls: string[], store: { sessions: Session[] }) => Promise<void>, { api = {}, page, lenient = false }: { api?: Record<string, unknown>; page?: () => ReactNode; /** A whole page asks for more than the fixture has: what is missing fails as a request would. */ lenient?: boolean } = {}) {
  const original = window.capsule;
  const previous = window.testWorkspace;
  const store = { sessions: threads };
  const calls: string[] = [];
  const patch = (id: string, change: Partial<Session>) => {
    calls.push(`${change.state}:${id}`);
    store.sessions = store.sessions.map((item) => item.id === id ? { ...item, ...change } : item);
    return store.sessions.find((item) => item.id === id)!;
  };
  let state!: ReturnType<typeof useWorkspace>;
  function Capture() {
    const workspace = useWorkspace();
    // Pages read the bundle's stand-in for the workspace; here it is the real one.
    window.testWorkspace = workspace as unknown as Record<string, unknown>;
    useLayoutEffect(() => { state = workspace; });
    return page?.() ?? null;
  }
  localStorage.clear();
  window.capsule = {
    ...original,
    listProjects: async () => [{ id: PROJECT, name: "Fixture" }], listSessions: async () => store.sessions,
    listAgents: async () => [{ id: "general", name: "Fixture" }], listSkills: async () => [],
    getStatus: async () => ({ kind: "openclaw", state: "connected" }),
    listApprovals: async () => [], listHarnesses: async () => [], listHarnessSessions: async () => [],
    getSettings: async () => ({ ...DEFAULT_CAPSULE_SETTINGS, confirmArchive: false, confirmDelete: false, defaultAgentId: "general" }),
    listLatestRuns: async () => [], listRunPage: async () => ({ runs: [], hasMore: false }),
    listMessagePage: async () => ({ messages: [], hasMore: false }), gitStatus: async () => ({ isRepo: false }), listFiles: async () => [],
    on: () => () => {},
    archiveSession: async (id: string) => patch(id, { state: "archived" }),
    restoreSession: async (id: string) => patch(id, { state: "active" }),
    deleteSession: async (id: string) => { calls.push(`deleted:${id}`); store.sessions = store.sessions.filter((item) => item.id !== id); },
    onState: undefined, ...api,
  } as unknown as typeof original;
  if (lenient) window.capsule = new Proxy(window.capsule, { get: (target, name) => name in target ? target[name as keyof typeof target] : typeof name === "string" ? async () => { throw new Error(`${name} is not in this fixture`); } : undefined });
  const root = createRoot(host);
  try {
    root.render(<ToastProvider><WorkspaceProvider><Capture /></WorkspaceProvider><Toasts /></ToastProvider>);
    await until(() => state?.ready, "The workspace did not load");
    await check(() => state, calls, store);
  } finally {
    root.unmount();
    publishSidebarOrder([]);
    localStorage.clear();
    window.capsule = original;
    window.testWorkspace = previous;
  }
}

export const undo = () => Array.from(document.querySelectorAll<HTMLButtonElement>(".toast:not(.is-leaving) button")).find((item) => item.textContent?.trim() === "Undo");

export async function runThreadNavigationRegressions(host: HTMLElement) {
  const shelf = [thread("snoozed", { snoozedUntil: "2999-01-01T00:00:00.000Z" }), thread("settled", { settledAt: "2026-11-13T00:00:00.000Z" })];

  await withWorkspace(host, [...shelf, thread("first"), thread("leaving"), thread("next")], async (state, calls) => {
    await until(() => state().sessionId === "first", "Startup opened a conversation the person had put away");
    publishSidebarOrder(["first", "leaving", "next"]);
    state().setProjectId(PROJECT, "leaving");
    await until(() => state().sessionId === "leaving", "The conversation did not open");
    await state().archiveSession("leaving");
    await until(() => state().sessionId === "next", "Archiving did not open the next row in the sidebar");
    (await until(undo, "Archive offered no Undo")).click();
    await until(() => state().sessionId === "leaving", "Undo restored the conversation but left the person in another one");

    // Opening something else is an answer: Undo restores without moving them again.
    await state().archiveSession("leaving");
    await until(() => state().sessionId === "next", "The second archive did not open the next row");
    state().setProjectId(PROJECT, "first");
    await until(() => state().sessionId === "first", "The conversation did not open");
    (await until(undo, "The second archive offered no Undo")).click();
    await until(() => calls.filter((call) => call === "active:leaving").length === 2, "Undo did not restore");
    await pause(50);
    assert(state().sessionId === "first", "Undo moved someone who had opened another conversation");

    // What was typed and never sent goes with a deleted conversation. An archived one keeps its own.
    localStorage.setItem(promptDraftKey(PROJECT, "leaving"), JSON.stringify({ prompt: "For later", attachments: [] }));
    localStorage.setItem(queuedEditKey(promptDraftKey(PROJECT, "first")), JSON.stringify({ prompt: "An edit", attachments: [] }));
    state().setDraft("Not for anyone else");
    await until(() => localStorage.getItem(promptDraftKey(PROJECT, "first")), "The draft was not saved");
    state().setDraft("Not for anyone else, still typing"); await settle();
    state().deleteSession("first");
    await until(() => state().sessionId === "leaving", "Deleting did not open the next row in the sidebar");
    await pause(400);
    const kept = Object.keys(localStorage).filter((key) => key.endsWith(":first"));
    assert(!kept.length, `Deleting left ${kept.join()} on disk`);
    assert(localStorage.getItem(promptDraftKey(PROJECT, "leaving"))?.includes("For later") && state().draft === "For later", "Deleting took another conversation's draft");
    localStorage.removeItem(promptDraftKey(PROJECT, "leaving"));
  });

  await withWorkspace(host, [...shelf, thread("only")], async (state) => {
    await until(() => state().sessionId === "only", "The active conversation did not open");
    publishSidebarOrder(["only"]);
    await state().archiveSession("only");
    await until(() => !state().sessionId, "Archiving the last active conversation did not clear the selection");
    await pause(50);
    assert(!state().sessionId, "A snoozed or settled conversation opened by itself");
    (await until(undo, "Archive offered no Undo")).click();
    await until(() => state().sessionId === "only", "Undo did not return to the only conversation");
  });

  await runSidebarPaletteRegressions(host);
}

/** New conversation goes back to a blank one rather than adding another, and never to one with something in it. */
export async function runBlankConversationRegressions(host: HTMLElement) {
  const made: string[] = [];
  const count = () => made.length;
  let queued = false;
  const blank = thread("blank", { title: "New conversation", mode: "code", permissionProfile: DEFAULT_CAPSULE_SETTINGS.defaultPermission });
  const snapshot = { settings: { ...DEFAULT_CAPSULE_SETTINGS }, project: undefined };
  await withWorkspace(host, [thread("work"), blank], async (state, _calls, store) => {
    const start = async () => { await state().createTask(); await settle(); };
    await until(() => state().sessionId === "work", "The active conversation did not open");
    await start();
    assert(state().sessionId === "blank" && !made.length, `New conversation added a row beside a blank one: ${made.join()}`);
    await start();
    assert(state().sessionId === "blank" && !made.length, "New conversation left the blank one that was already open");

    // What is written in it is not saved yet: it still counts.
    state().setDraft("Half a thought"); await settle();
    await start();
    assert(count() === 1 && state().sessionId === "made-1", "New conversation took over a draft");
    state().setProjectId(PROJECT, "work"); await until(() => state().sessionId === "work", "The conversation did not open");
    store.sessions = store.sessions.filter((item) => item.id !== "blank");
    queued = true;
    await start();
    assert(count() === 2, "New conversation took one with a message waiting to go");
    queued = false;
    await state().createTask(undefined, undefined, { title: "Named" }); await settle();
    assert(count() === 3, "A conversation asked for by name was not made");
    await state().createTask(undefined, "Ask this"); await settle();
    assert(count() === 4, "A conversation asked for with a prompt was not made");
  }, { lenient: true, api: {
    configGetEffective: async () => snapshot, getFollowUps: async () => ({ queue: queued ? [{ id: "q" }] : [] }),
    createSession: async (input: Partial<Session>) => {
      const id = `made-${made.push(input.title ?? "")}`;
      const created = thread(id, { ...input, permissionProfile: DEFAULT_CAPSULE_SETTINGS.defaultPermission });
      const list = await window.capsule.listSessions();
      list.push(created);
      return created;
    },
  } });
}

/** An archived conversation opens to be read; only Restore makes it one to write in again. */
export async function runArchivedConversationRegressions(host: HTMLElement) {
  const threads = [thread("today"), thread("release notes", { state: "archived" }), thread("release plan")];
  const messages = [{ id: "m1", sessionId: "release notes", role: "user", content: "Write the notes", createdAt: "2026-11-14T10:00:00.000Z" }];
  const page = () => { const { palette } = window.testWorkspace as { palette: boolean }; return <>{palette ? <Palette /> : null}<Conversation /></>; };
  const row = (id: string) => Array.from(document.querySelectorAll<HTMLElement>('[role="option"]')).find((item) => item.textContent?.includes(id));
  await withWorkspace(host, threads, async (state, calls) => {
    await until(() => state().sessionId === "today", "The active conversation did not open");
    state().setPalette(true);
    const field = await until(() => document.querySelector<HTMLInputElement>('[role="combobox"]'), "The palette did not open");
    fill(field, "release");
    await until(() => row("release notes"), "Searching did not find an archived conversation by name");
    const rows = Array.from(document.querySelectorAll<HTMLElement>('[role="option"]')).map((item) => item.textContent);
    assert(rows.findIndex((text) => text?.includes("release plan")) < rows.findIndex((text) => text?.includes("release notes")), "An archived conversation came before an active one");
    await until(() => row("put away for now"), "The words of an archived conversation were not found");
    assert(document.querySelector(".palette")!.textContent!.includes("Archived messages"), "An archived message did not say it was archived");
    row("release notes")!.click();
    await until(() => state().sessionId === "release notes", "An archived conversation did not open");
    assert(!calls.length, `Opening an archived conversation changed it: ${calls.join()}`);
    await until(() => host.textContent?.includes("This conversation is archived."), "An archived conversation did not say so");
    assert(host.textContent?.includes("Write the notes"), "An archived conversation did not show its messages");
    assert(!host.querySelector(".composer textarea"), "An archived conversation could still be written in");
    assert(!host.querySelector('[aria-label="Edit from here"]'), "An archived conversation could still be rewound");
    assert(state().sendBlockReason?.includes("archived"), "Something else could still send to an archived conversation");
    button(host, "Restore")!.click();
    await until(() => host.querySelector(".composer textarea"), "Restore did not bring the composer back");
    assert(calls.join() === "active:release notes" && state().sessionId === "release notes", `Restore did more than restore: ${calls.join()}`);

    await state().archiveSession("release notes");
    await until(() => state().sessionId !== "release notes", "Archiving stayed in the conversation");
    state().setProjectId(PROJECT, "release notes");
    (await until(() => button(host, "Delete…"), "An archived conversation offered no Delete")).click();
    await until(() => calls.includes("deleted:release notes") || state().confirm, "Delete did nothing");
  }, { page, api: { listMessagePage: async (id: string) => ({ messages: id === "release notes" ? messages : [], hasMore: false }), search: async (_text: string, _within?: string[], archived?: boolean) => ({ messages: archived ? [{ id: "m9", sessionId: "release notes", projectId: "p", sessionTitle: "Old", role: "user", excerpt: "put away for now", archived }] : [], runs: [] }), forkBranches: async () => [] }, lenient: true });
}

/** Project settings: a refused change is said, an emptied name comes back, and Delete leaves the page only once it happened. */
export async function runProjectSettingsRegressions(host: HTMLElement) {
  let refuse = "";
  const refused = async () => { if (refuse) throw new Error(refuse); };
  await withWorkspace(host, [thread("open")], async (state) => {
    state().setView("project");
    const name = await until(() => host.querySelector<HTMLInputElement>('input[aria-label="Project name"]'), "Project settings did not open");
    const commit = (value: string) => { name.focus(); fill(name, value); name.blur(); };
    commit("  ");
    await until(() => name.value === "Fixture", "An emptied project name stayed blank");
    assert(state().notice?.includes("needs a name"), "An emptied project name was dropped without a word");

    refuse = "The disk is full";
    state().setNotice(undefined);
    commit("Renamed");
    await until(() => state().notice?.includes("The disk is full"), "A refused rename said nothing");
    await until(() => name.value === "Fixture", "A refused rename left the new name in the field");
    state().setNotice(undefined);
    button(host, "Reset")!.click();
    await until(() => state().notice?.includes("The disk is full"), "A refused project change said nothing");

    const remove = () => Array.from(host.querySelectorAll("button")).find((item) => item.textContent?.trim() === "Delete project")!.click();
    remove();
    await until(() => state().confirm, "Delete did not ask first");
    assert(state().view === "project", "Delete left project settings before it was confirmed");
    state().confirm!.onConfirm();
    await until(() => document.body.textContent?.includes("Could not delete “Fixture”"), "A refused delete said nothing");
    assert(state().view === "project", "A refused delete left project settings");
    refuse = "";
    remove();
    await until(() => state().confirm, "Delete did not ask again");
    state().confirm!.onConfirm();
    await until(() => state().view === "chat", "Deleting the project left its settings open");
  }, {
    page: () => <ProjectView />,
    api: {
      listProjects: async () => [{ id: PROJECT, name: "Fixture", defaultAgentId: "general" }],
      updateProject: refused, deleteProject: refused, configGetEffective: async () => ({}),
    },
  });
}

/** The window title counts what the Dock counts, and the connection dot opens the section about the connection. */
export async function runAttentionRegressions(host: HTMLElement) {
  const previous = window.testWorkspace;
  const title = document.title;
  const hasFocus = document.hasFocus.bind(document);
  let focused = true;
  document.hasFocus = () => focused;
  const root = createRoot(host);
  const at = "2026-11-14T10:00:00.000Z";
  const values = {
    sessions: [thread("open", { lastViewedAt: "2026-11-14T09:00:00.000Z" })], sessionId: "open", view: "chat",
    projectRuns: [{ id: "run", sessionId: "open", status: "completed", createdAt: at, updatedAt: at, completedAt: at }],
  };
  const Title = () => { useAttentionTitle(); return null; };
  const says = (): string => document.title;
  const show = async (extra: Record<string, unknown> = {}) => { window.testWorkspace = workspaceOf({ ...values, ...extra }); root.render(<Title key={JSON.stringify(extra)} />); await settle(); };
  try {
    await show();
    assert(says() === "Capsule", `The conversation in front of the person counted as waiting: ${document.title}`);
    focused = false; window.dispatchEvent(new Event("blur")); await settle();
    assert(says() === "Capsule (1)", `A turn finished behind another app and the title said ${document.title}`);
    focused = true; window.dispatchEvent(new Event("focus")); await settle();
    assert(says() === "Capsule", "Coming back did not clear the count");
    await show({ view: "usage" });
    assert(says() === "Capsule (1)", `A turn finished under another view and the title said ${document.title}`);

    const went: string[] = [];
    window.testWorkspace = workspaceOf({
      settings: { ...DEFAULT_CAPSULE_SETTINGS, runtimeMode: "gateway" }, view: "usage", connected: false, status: { state: "error" }, settingsTab: "general", sidebarCollapsed: false,
      setView: (view: string) => went.push(view), setSettingsTab: (tab: string) => went.push(tab),
    });
    root.render(<Titlebar />); await settle();
    host.querySelector<HTMLButtonElement>(".status-dot-btn")!.click();
    assert(went.sort().join() === "gateway,settings", `The connection dot opened ${went.join()}`);

    // The window buttons do not zoom, so the first control keeps the same distance from the window's edge.
    window.testWorkspace = { ...window.testWorkspace, sidebarCollapsed: true };
    root.render(<Titlebar key="collapsed" />); await settle();
    const page = document.documentElement;
    const platform = page.dataset.platform;
    page.dataset.platform = "other"; page.dataset.fullscreen = "false";
    try {
      for (const zoom of [0.8, 0.9, 1, 1.1, 1.25, 1.5]) {
        page.style.setProperty("--window-zoom", String(zoom));
        const left = parseFloat(getComputedStyle(host.querySelector(".sidebar-toggle")!).left) * zoom;
        assert(Math.abs(left - 90) < 0.5, `At ${zoom * 100}% the first control sat ${left}px from the edge`);
      }
    } finally {
      page.style.removeProperty("--window-zoom");
      if (platform) page.dataset.platform = platform; else delete page.dataset.platform;
    }
  } finally {
    root.unmount();
    document.hasFocus = hasFocus;
    document.title = title;
    window.testWorkspace = previous;
  }
}
