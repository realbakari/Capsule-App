import { useState } from "react";
import { createRoot } from "react-dom/client";
import type { SearchResults } from "@capsule/shared";
import { Sidebar } from "../features/shell/Sidebar";
import { JUMP_HINT_DELAY_MS } from "../features/shell/useJumpHints";
import { SIDEBAR_FOLDED_KEY, SIDEBAR_GROUPING_KEY, SIDEBAR_PROJECT_FILTER_KEY, SIDEBAR_SHOW_MORE_KEY } from "../lib/sidebar";
import { sidebarOrder } from "../lib/session-cycle";
import { effectiveKeymap, isMac } from "../lib/keybindings";
import { assert, fill, pause, settle, until } from "./control-harness";

const press = (target: EventTarget, key: string, init: KeyboardEventInit = {}) =>
  target.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init }));
const row = (id: string) => document.querySelector<HTMLElement>(`[data-thread-id="${id}"]`);
const KEYS = [SIDEBAR_GROUPING_KEY, SIDEBAR_FOLDED_KEY, SIDEBAR_SHOW_MORE_KEY, SIDEBAR_PROJECT_FILTER_KEY];

/** ⌃Tab order, activity sorting, kept folds, search as a list, rename by keyboard and ⌘1–9 hints, on the real sidebar. */
export async function runSidebarNavigationRegressions(host: HTMLElement, base: Record<string, unknown>) {
  const previous = window.testWorkspace;
  const saved = KEYS.map((key) => localStorage.getItem(key));
  for (const key of KEYS) localStorage.removeItem(key);
  localStorage.setItem(SIDEBAR_GROUPING_KEY, "project");
  const root = createRoot(host);
  const calls: string[] = [];
  const notices: string[] = [];
  let rename: (id: string, title: string) => Promise<boolean> = async (id, title) => { calls.push(`rename:${id}:${title}`); return true; };
  const projects = [{ id: "alpha", name: "Alpha" }, { id: "beta", name: "Beta" }, { id: "gamma", name: "Gamma" }];
  const sessions = [
    /* Renamed today, so its record changed last; its latest turn is older than its neighbour's. */
    { id: "renamed", projectId: "alpha", title: "Fix login redirect", state: "active", createdAt: "2026-09-01T00:00:00Z", updatedAt: new Date().toISOString() },
    { id: "asked", projectId: "alpha", title: "Draft release notes", state: "active", createdAt: "2026-09-01T00:00:00Z", updatedAt: "2026-09-01T00:00:00Z" },
    { id: "other", projectId: "beta", title: "Theme audit", state: "active", createdAt: "2026-09-01T00:00:00Z", updatedAt: "2026-09-01T00:00:00Z" },
  ];
  const projectRuns = [
    { id: "r1", sessionId: "renamed", status: "completed", hasResult: true, createdAt: "2026-09-02T00:00:00Z", completedAt: "2026-09-02T00:01:00Z" },
    { id: "r2", sessionId: "asked", status: "completed", hasResult: true, createdAt: "2026-09-05T00:00:00Z", completedAt: "2026-09-05T00:01:00Z" },
    { id: "r3", sessionId: "other", status: "completed", hasResult: true, createdAt: "2026-09-04T00:00:00Z", completedAt: "2026-09-04T00:01:00Z" },
  ];
  let select: (id: string) => void = () => {};
  function Fixture() {
    const [selection, setSelection] = useState({ projectId: "alpha", sessionId: "asked" });
    select = (id) => setSelection({ projectId: sessions.find((item) => item.id === id)!.projectId, sessionId: id });
    window.testWorkspace = {
      ...base, view: "chat", ready: true, projects, sessions, projectRuns, ...selection, sidebarCollapsed: false, sidebarWidth: 264,
      setSidebarWidth: () => {}, approvals: [], harnessSessions: [], keyBindings: effectiveKeymap([]),
      setProjectId: (projectId: string, sessionId?: string) => { calls.push(`open:${sessionId}`); if (sessionId) setSelection({ projectId, sessionId }); },
      setView: () => {}, setNotice: (notice: string) => notices.push(notice),
      renameSession: (id: string, title: string) => rename(id, title),
      findInThread: (_projectId: string, sessionId: string, query: string) => calls.push(`find:${sessionId}:${query}`),
      api: { on: () => () => {}, updateStatus: async () => ({ state: "current" }), isDesktop: true,
        search: async (query: string): Promise<SearchResults> => ({ projects: [], sessions: [], runs: [], messages: query.includes("payload")
          ? [{ id: "hit", sessionId: "other", projectId: "beta", sessionTitle: "Theme audit", role: "assistant", excerpt: "reads the payload shape" }] : [] }) },
    };
    return <Sidebar />;
  }
  try {
    root.render(<Fixture />); await settle();
    assert(sidebarOrder().join() === "asked,renamed,other", `Rows did not follow the latest turn, or the published order drifted: ${sidebarOrder().join()}`);
    assert(row("renamed")?.querySelector(".thread-time")?.textContent !== "now", "A rename made the conversation read as new");
    assert(document.querySelector('[aria-label="Back"]')?.getAttribute("title") === `Back (${isMac() ? "⌘[" : "Ctrl+["})`, "Back's tooltip did not name its current keys");

    const betaToggle = () => Array.from(document.querySelectorAll<HTMLElement>(".project-row")).find((item) => item.getAttribute("aria-label") === "Beta")!.querySelector<HTMLButtonElement>(".project-toggle")!;
    betaToggle().click(); await settle();
    assert(!row("other") && sidebarOrder().join() === "asked,renamed", "⌃Tab's order kept a thread in a folded project");
    root.render(null); await settle(); root.render(<Fixture />); await settle();
    assert(!row("other") && localStorage.getItem(SIDEBAR_FOLDED_KEY)?.includes("beta"), "A folded project opened again after a relaunch");
    select("other"); await settle(); await settle();
    assert(row("other") && betaToggle().getAttribute("aria-expanded") === "true", "Reaching a thread left its project folded");
    select("asked"); await settle();

    const search = document.querySelector<HTMLInputElement>('input[aria-label="Search conversations"]')!;
    const groupButton = document.querySelector<HTMLButtonElement>('.sidebar-toolbar [aria-label="Group conversations"]')!;
    async function groupOption(label: string) {
      groupButton.click(); await settle();
      const option = Array.from(document.querySelectorAll<HTMLButtonElement>('.menu-select-pop [role="option"]'))
        .find((button) => button.querySelector(".menu-option-label")?.textContent === label);
      assert(option, `Missing sidebar option ${label}`);
      option.click(); await settle();
    }
    await groupOption("Filter projects…");
    let picker = document.querySelector<HTMLInputElement>('input[aria-label="Find a project"]')!;
    assert(picker && document.activeElement === picker, "Opening the project filter did not focus its search");
    press(picker, "Enter"); await settle();
    assert(!document.querySelector(".sidebar-project-summary") && row("other"), "Enter with nothing typed picked the first project");
    await until(() => !picker.isConnected && document.activeElement === groupButton, "Enter with nothing typed did not close the project filter");
    await groupOption("Filter projects…");
    picker = document.querySelector<HTMLInputElement>('input[aria-label="Find a project"]')!;
    fill(picker, "alp"); await settle();
    press(picker, "Enter"); await settle();
    assert(sidebarOrder().join() === "asked,renamed", "Project filter left a hidden thread in keyboard navigation");
    fill(picker, "gam"); await settle();
    press(picker, "Enter"); await settle();
    press(picker, "Escape"); await settle();
    assert(picker.value === "" && document.querySelectorAll('.project-filter-options [aria-pressed="true"]').length === 2, "Clearing the project search lost selected projects");
    press(picker, "Escape"); await settle();
    await until(() => document.activeElement === groupButton && document.querySelector(".sidebar-project-summary")?.textContent?.includes("2 projects"), "Closing the filter lost its summary or keyboard focus");
    for (const label of ["Recent", "By status", "By tag", "By project"]) {
      await groupOption(label);
      assert(row("asked") && !row("other"), `Project filter lost in ${label}`);
    }
    fill(search, "payload"); await pause(400); await settle();
    assert(!document.querySelector('[data-message-hit="hit"]'), "Message search returned an excluded project");
    document.querySelector<HTMLButtonElement>('[aria-label="Clear project filter"]')!.click();
    // The filter is part of the question, so the search runs again before it answers.
    await until(() => document.querySelector('[data-message-hit="hit"]'), "Clearing the project filter did not search again");
    assert(String(search.value) === "payload", "Clearing the project filter lost the conversation query");
    press(search, "Escape"); await settle();
    await groupOption("Filter projects…");
    document.querySelector<HTMLButtonElement>('.project-filter-options button[title="Alpha"]')!.click(); await settle();
    document.querySelector<HTMLButtonElement>('.project-filter-actions button:last-child')!.click(); await settle();
    select("other"); await settle(); await settle();
    assert(row("other"), "Navigation outside the selected projects left the destination hidden");
    assert(document.querySelector(".sidebar-project-summary")?.textContent?.includes("2 projects"), "Navigation outside the selected projects threw the filter away");
    document.querySelector<HTMLButtonElement>('[aria-label="Clear project filter"]')!.click(); await settle();
    select("asked"); await settle();

    fill(search, "audit"); await settle();
    press(search, "ArrowDown"); await settle();
    assert(row("other")?.classList.contains("search-highlight"), "↓ did not highlight the first match");
    press(search, "Enter"); await settle();
    assert(calls.at(-1) === "open:other", "Enter did not open the highlighted match");
    press(search, "Escape"); await settle();
    assert(search.value === "" && row("renamed"), "Escape did not clear the search");

    fill(search, "payload"); await until(() => document.querySelector('[data-message-hit="hit"]'), "The message search found nothing"); await settle();
    const hit = document.querySelector<HTMLElement>('[data-message-hit="hit"]');
    assert(hit && hit.closest('section[aria-label="Messages"]') && hit.textContent?.includes("payload"), "Message text matches were not listed");
    press(search, "ArrowDown"); await settle();
    assert(hit.classList.contains("search-highlight"), "↓ did not reach a message match after the threads");
    press(search, "Enter"); await settle();
    assert(calls.at(-1) === "find:other:payload", "A message match did not open find on the query");
    fill(search, "payloads"); await settle();
    assert(document.querySelector('[data-message-hit="hit"]'), "Message matches blinked out while the next search was on its way");
    press(search, "Escape"); await settle();

    row("renamed")!.focus(); press(row("renamed")!, "F2"); await settle();
    const field = () => document.querySelector<HTMLInputElement>('input[aria-label="Conversation title"]');
    assert(field()?.value === "Fix login redirect", "F2 did not start renaming the focused row");
    fill(field()!, "Fix login にほん"); await settle();
    press(field()!, "Enter", { isComposing: true }); await settle();
    assert(field() && !calls.some((call) => call.startsWith("rename:")), "Enter while composing saved the title");
    // On a busy machine a frame comes before React has closed the field. Here every frame does.
    const frame = window.requestAnimationFrame;
    window.requestAnimationFrame = (callback) => { queueMicrotask(() => callback(performance.now())); return 0; };
    try {
      press(field()!, "Enter");
      await until(() => !field() && calls.at(-1) === "rename:renamed:Fix login にほん", "Enter did not save once composition ended");
    } finally { window.requestAnimationFrame = frame; }
    await until(() => document.activeElement === row("renamed"), "A keyboard rename did not give focus back to its row");
    rename = async () => { throw new Error("The database is locked."); };
    press(row("renamed")!, "F2"); await settle();
    press(field()!, "Enter"); await settle(); await settle();
    assert(!field() && notices.at(-1)?.includes("database is locked"), "A failed rename left the field stuck or said nothing");

    const modifier = isMac() ? { key: "Meta", metaKey: true } : { key: "Control", ctrlKey: true };
    window.dispatchEvent(new KeyboardEvent("keydown", modifier));
    await pause(JUMP_HINT_DELAY_MS + 80); await settle();
    const hints = Array.from(document.querySelectorAll(".thread-jump-hint"), (item) => item.textContent);
    assert(hints.join() === (isMac() ? "⌘1,⌘2,⌘3" : "Ctrl+1,Ctrl+2,Ctrl+3"), `Holding the jump key did not number the rows: ${hints.join()}`);
    window.dispatchEvent(new KeyboardEvent("keyup", { key: modifier.key }));
    await settle();
    assert(!document.querySelector(".thread-jump-hint"), "Releasing the jump key left the numbers up");
  } finally {
    root.unmount(); window.testWorkspace = previous;
    KEYS.forEach((key, index) => { const value = saved[index]; if (value === null || value === undefined) localStorage.removeItem(key); else localStorage.setItem(key, value); });
  }
}

/** What the list says and keeps: unread out of sight, a filter that survives, words in any order, and moves without dragging. */
export async function runSidebarListRegressions(host: HTMLElement, base: Record<string, unknown>) {
  const previous = window.testWorkspace;
  const saved = KEYS.map((key) => localStorage.getItem(key));
  for (const key of KEYS) localStorage.removeItem(key);
  localStorage.setItem(SIDEBAR_GROUPING_KEY, "project");
  let root = createRoot(host);
  const calls: string[] = [];
  const projects = [{ id: "alpha", name: "Alpha" }, { id: "beta", name: "Beta" }, { id: "gamma", name: "Gamma" }];
  const at = (day: number) => `2026-09-0${day}T00:00:00Z`;
  const session = (id: string, projectId: string, extra: Record<string, unknown> = {}) =>
    ({ id, projectId, title: id, state: "active", createdAt: at(1), updatedAt: at(1), lastViewedAt: at(9), ...extra });
  /* As the engine lists them: pins first, in their order. */
  const sessions = [
    session("pin-first", "alpha", { pinned: true, pinOrder: 0 }), session("pin-late", "alpha", { pinned: true, pinOrder: 1 }),
    session("open", "alpha"), session("login", "beta", { title: "Fix login redirect", worktreeBranch: "capsule/auth-loop", lastViewedAt: at(1) }),
    ...[1, 2, 3].map((index) => session(`beta-${index}`, "beta")), session("theme", "gamma", { title: "Theme audit" }),
    session("gone", "gamma", { state: "archived" }),
  ];
  const run = (sessionId: string, day: number) => ({ id: `r-${sessionId}`, sessionId, status: "completed", hasResult: true, createdAt: at(day), completedAt: at(day) });
  const projectRuns = [run("login", 2), ...[1, 2, 3].map((index) => run(`beta-${index}`, 2 + index)), run("pin-late", 8)];
  let select: (projectId: string, sessionId?: string) => void = () => {};
  function Fixture() {
    const [selection, setSelection] = useState({ projectId: "alpha", sessionId: "open" as string | undefined });
    select = (projectId, sessionId) => setSelection({ projectId, sessionId });
    window.testWorkspace = {
      ...base, view: "chat", ready: true, projects, sessions, projectRuns, ...selection, sidebarCollapsed: false, sidebarWidth: 264,
      setSidebarWidth: () => {}, approvals: [], harnessSessions: [], keyBindings: effectiveKeymap([]), setProjectId: select, setView: () => {}, setNotice: () => {},
      refresh: async () => {}, movePinnedSession: async (_project: string, source: string, target: string) => { calls.push(`pin:${source}:${target}`); },
      findInThread: (_project: string, id: string, query: string) => calls.push(`find:${id}:${query}`),
      api: { on: () => () => {}, updateStatus: async () => ({ state: "current" }), isDesktop: true, reorderProjects: async (order: string[]) => { calls.push(`projects:${order.join()}`); },
        search: async (query: string, within?: string[]): Promise<SearchResults> => {
          calls.push(`search:${query}:${within?.join() ?? "all"}`);
          return { projects: [], sessions: [], runs: [], messages: query.includes("payload") ? [{ id: "hit", sessionId: "login", projectId: "beta", sessionTitle: "Fix login redirect", role: "assistant", excerpt: "the Payload shape", match: "Payload" }] : [] };
        } },
    };
    return <Sidebar />;
  }
  const project = (id: string) => document.querySelector<HTMLElement>(`[data-project-id="${id}"]`)!;
  const listed = () => sidebarOrder().join();
  const search = () => document.querySelector<HTMLInputElement>('input[aria-label="Search conversations"]')!;
  async function choose(row: HTMLElement, trigger: string, label: string) {
    row.querySelector<HTMLButtonElement>(`[aria-label="${trigger}"]`)!.click(); await settle();
    const item = Array.from(document.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')).find((button) => button.textContent?.trim() === label);
    assert(item, `“${label}” is not in ${trigger}`);
    if (item.disabled) { press(document.activeElement ?? document.body, "Escape"); await settle(); return false; }
    item.click(); await settle();
    return true;
  }
  try {
    root.render(<Fixture />); await settle();
    const more = Array.from(document.querySelectorAll<HTMLElement>(".show-more")).find((button) => button.textContent?.startsWith("Show 1 more"))!;
    assert(more.getAttribute("aria-label") === "Show 1 more, 1 unread" && more.querySelector(".thread-unread-dot"), `The cut list hid an unread finish: ${more.outerHTML}`);
    project("beta").querySelector<HTMLButtonElement>(".project-toggle")!.click(); await settle();
    assert(project("beta").getAttribute("aria-label") === "Beta, unread" && project("beta").querySelector(".thread-unread-dot"), "A folded project did not say something in it finished unread");
    project("beta").querySelector<HTMLButtonElement>(".project-toggle")!.click(); await settle();

    assert(await choose(project("beta"), "Project actions", "Move up"), "Move up is off for a project with one above it");
    assert(calls.includes("projects:beta,alpha,gamma"), `Move up sent ${calls.join(" ")}`);
    assert(!(await choose(project("alpha"), "Project actions", "Move up")), "The first project can still move up");
    assert(await choose(row("pin-late")!, "Conversation actions", "Move up") && calls.includes("pin:pin-late:pin-first"), `Moving a pin sent ${calls.join(" ")}`);

    fill(search(), "redirect fix"); await settle();
    assert(listed() === "login", `Words in another order found ${listed()}`);
    fill(search(), "auth-loop"); await settle();
    assert(listed() === "login", `A branch name found ${listed()}`);
    fill(search(), "payload"); await until(() => document.querySelector("[data-message-hit]"), "Message search did not run"); await settle();
    assert(calls.includes("search:payload:all"), "Message search did not run");
    assert(document.querySelector(".sidebar-scroll")!.textContent?.includes("Archived conversations are in the command palette"), "Search did not say where archived conversations are found");
    document.querySelector<HTMLButtonElement>("[data-message-hit]")!.click();
    assert(calls.includes("find:login:Payload"), "A message did not open on the words it matched");
    fill(search(), ""); await settle();

    // Narrowed to one project; the choice survives a relaunch, and opening something else adds to it.
    localStorage.setItem(SIDEBAR_PROJECT_FILTER_KEY, JSON.stringify(["alpha", "deleted-project"]));
    root.unmount(); root = createRoot(host); root.render(<Fixture />); await settle(); await settle();
    assert(listed() === "pin-first,pin-late,open", `The project filter was lost on relaunch: ${listed()}`);
    assert(localStorage.getItem(SIDEBAR_PROJECT_FILTER_KEY) === '["alpha"]', "A project that is gone stayed in the filter");
    fill(search(), "payload"); await until(() => calls.includes("search:payload:alpha"), "Message search looked outside the project filter"); await settle();
    fill(search(), ""); await settle();
    select("gamma", "theme"); await settle(); await settle();
    assert(listed() === "pin-first,pin-late,open,theme" && localStorage.getItem(SIDEBAR_PROJECT_FILTER_KEY) === '["alpha","gamma"]', `Opening a conversation threw the project filter away: ${listed()}`);

    // Recent keeps the pins in the person's order, though the second one ran last.
    localStorage.removeItem(SIDEBAR_PROJECT_FILTER_KEY);
    localStorage.setItem(SIDEBAR_GROUPING_KEY, "recent");
    root.unmount(); root = createRoot(host); root.render(<Fixture />); await settle();
    assert(listed().startsWith("pin-first,pin-late,"), `Recent ignored the order of pins: ${listed()}`);
  } finally {
    root.unmount();
    window.testWorkspace = previous;
    KEYS.forEach((key, index) => { const value = saved[index]; if (value === null || value === undefined) localStorage.removeItem(key); else localStorage.setItem(key, value); });
  }
}
