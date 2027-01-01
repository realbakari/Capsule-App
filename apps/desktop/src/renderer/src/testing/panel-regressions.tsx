import { type CSSProperties, useState } from "react";
import { createRoot } from "react-dom/client";
import { Sidebar } from "../features/shell/Sidebar";
import { Inspector } from "../features/shell/Inspector";
import { Titlebar } from "../features/shell/Titlebar";
import { Palette } from "../features/shell/Palette";
import { UsageView } from "../features/library/UsageView";
import { usePanelResize } from "../lib/panel-resize";
import { SIDEBAR_FOLDED_KEY, SIDEBAR_GROUPING_KEY, SIDEBAR_SHOW_MORE_KEY } from "../lib/sidebar";
import type { ProviderUsageSnapshot } from "@capsule/shared";
import { ProviderQuota } from "../features/library/ProviderQuota";
import { InstalledAgents } from "../features/harness/InstalledAgents";
import { PRESET_HARNESSES } from "@capsule/shared";
import { settle } from "./control-harness";

function assert(value: unknown, message: string): asserts value { if (!value) throw new Error(message); }
function pointer(target: EventTarget, type: string, x: number, pointerId = 1, button = 0) {
  target.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, clientX: x, pointerId, button, isPrimary: true }));
}

function ResizeFixture({ change, enabled = true }: { change: (delta: number) => void; enabled?: boolean }) {
  const { resizing, startResize } = usePanelResize(enabled);
  return <div data-resize-active={resizing} onPointerDown={(event) => startResize(event, change)} />;
}
function SidebarFixture({ base }: { base: Record<string, unknown> }) {
  const [sidebarWidth, setSidebarWidth] = useState(264);
  window.testWorkspace = { ...base, sidebarWidth, setSidebarWidth };
  return <div data-sidebar-width={sidebarWidth} style={{ "--sidebar-width": `${sidebarWidth}px` } as CSSProperties}><Sidebar /></div>;
}

export async function runPanelRegressions(host: HTMLElement, base: Record<string, unknown>) {
  const previous = window.testWorkspace;
  const savedWidth = localStorage.getItem("capsule.inspectorWidth");
  const savedGrouping = localStorage.getItem(SIDEBAR_GROUPING_KEY);
  localStorage.setItem(SIDEBAR_GROUPING_KEY, "project");
  localStorage.removeItem(SIDEBAR_FOLDED_KEY);
  localStorage.removeItem(SIDEBAR_SHOW_MORE_KEY);
  const root = createRoot(host);
  try {
    const terminalToggles: boolean[] = [];
    const terminalViews: string[] = [];
    const terminalBase = { ...base, view: "chat", project: undefined, session: { workingDirectory: "/fixture/worktree" },
      api: { ...base.api as object, isDesktop: true }, terminalOpen: false, inspectorOpen: false,
      setTerminalOpen: (open: boolean) => terminalToggles.push(open), setView: (view: string) => terminalViews.push(view),
      palette: true, paletteQuery: "", projects: [], sessions: [], setPalette: () => {}, setPaletteQuery: () => {},
    };
    window.testWorkspace = terminalBase;
    root.render(<Titlebar />); await settle();
    const terminalToggle = () => host.querySelector<HTMLButtonElement>('[aria-label="Toggle terminal"]')!;
    assert(!terminalToggle().disabled && terminalToggle().getAttribute("aria-pressed") === "false", "Thread folder did not enable the header terminal");
    terminalToggle().click();
    assert(terminalToggles.join() === "true", "Header terminal did not open the bottom dock");
    window.testWorkspace = { ...terminalBase, terminalOpen: true };
    root.render(<Titlebar />); await settle();
    assert(terminalToggle().getAttribute("aria-pressed") === "true", "Header terminal lost its active state");
    terminalToggle().click();
    assert(terminalToggles.join() === "true,false", "Header terminal could not hide the dock");
    // In a window this narrow the side panel lies over the dock, so the button brings the dock back.
    window.testWorkspace = { ...terminalBase, terminalOpen: true, inspectorOpen: true };
    root.render(<Titlebar />); await settle();
    assert(terminalToggle().getAttribute("aria-pressed") === "false", "Header terminal called a covered dock shown");
    terminalToggle().click();
    assert(terminalToggles.splice(2).join() === "true", "Header terminal hid a dock that was covered");
    window.testWorkspace = { ...terminalBase, session: undefined };
    root.render(<Titlebar />); await settle();
    assert(terminalToggle().disabled, "Terminal opened without a folder");
    window.testWorkspace = { ...terminalBase, api: { ...terminalBase.api, isDesktop: false } };
    root.render(<Titlebar />); await settle();
    assert(!host.querySelector('[aria-label="Toggle terminal"]'), "Read-only viewer offered an interactive shell");
    window.testWorkspace = terminalBase;
    root.render(<Palette />); await settle();
    const terminalAction = Array.from(document.querySelectorAll<HTMLElement>('[role="option"]')).find((node) => node.textContent?.includes("Show terminal"));
    assert(terminalAction, "Command palette omitted the terminal");
    terminalAction.click(); await settle();
    assert(terminalToggles.join() === "true,false,true" && terminalViews.includes("chat"), "Palette did not open the terminal in conversation context");
    root.render(null); await settle();
    window.testWorkspace = base;
    const deltas: number[] = [];
    root.render(<ResizeFixture change={(delta) => deltas.push(delta)} />); await settle();
    const rail = () => document.querySelector<HTMLElement>("[data-resize-active]")!;
    pointer(rail(), "pointerdown", 100, 1, 2); pointer(window, "pointerup", 140);
    assert(deltas.length === 0, "Secondary button started a resize");
    pointer(rail(), "pointerdown", 100); pointer(window, "pointermove", 125, 2); pointer(window, "pointerup", 140, 2);
    assert(deltas.length === 0, "Another pointer changed or ended a resize");
    pointer(window, "pointerup", 145); await settle();
    assert(deltas.join() === "45" && rail().dataset.resizeActive === "false", "Release without a move lost the final position");

    for (const ending of ["pointercancel", "lostpointercapture", "blur", "disabled", "unmount"]) {
      root.render(<ResizeFixture change={(delta) => deltas.push(delta)} />); await settle();
      pointer(rail(), "pointerdown", 100); pointer(window, "pointermove", 130); await settle();
      if (ending === "disabled") root.render(<ResizeFixture enabled={false} change={(delta) => deltas.push(delta)} />);
      else if (ending === "unmount") root.render(null);
      else if (ending === "blur") window.dispatchEvent(new Event("blur"));
      else pointer(ending === "lostpointercapture" ? rail() : window, ending, 130);
      await settle();
      const count: number = deltas.length;
      pointer(window, "pointermove", 190); pointer(window, "pointerup", 210); await settle();
      assert(deltas.length === count, `${ending} left resize listeners active`);
      assert(!rail() || rail().dataset.resizeActive === "false", `${ending} left resize styling active`);
    }

    const sidebarBase = { ...base, view: "chat", ready: true, projects: [{ id: "p", name: "Workspace" }],
      sessions: [
        { id: "working", projectId: "p", title: "Working turn", state: "active", updatedAt: "2026-09-01T00:00:00Z" },
        { id: "approval", projectId: "p", title: "Waiting decision", state: "active", updatedAt: "2026-09-01T00:00:00Z" },
      ], projectId: "p", sessionId: "working", sidebarCollapsed: false, approvals: [], harnessSessions: [],
      projectRuns: [
        { id: "w", sessionId: "working", status: "running", createdAt: "2026-09-01T00:00:00Z" },
        { id: "a", sessionId: "approval", status: "approval_required", createdAt: "2026-09-01T00:00:00Z" },
      ], api: { on: () => () => {}, updateStatus: async () => ({ state: "current" }) },
    };
    root.render(<SidebarFixture base={sidebarBase} />); await settle();
    pointer(document.querySelector(".sidebar-rail")!, "pointerdown", 264);
    pointer(window, "pointermove", 280); pointer(window, "pointerup", 300); await settle();
    assert(document.querySelector('[data-sidebar-width="300"]'), "Sidebar lost its release width");
    const project = document.querySelector<HTMLElement>('.project-row')!;
    const toggle = project.querySelector<HTMLButtonElement>(".project-toggle")!;
    if (toggle.getAttribute("aria-expanded") === "true") toggle.click();
    await settle();
    assert(project.querySelector('.thread-status')?.textContent === "Needs you", "Collapsed project hid a waiting approval behind working status");
    assert(project.querySelector('.project-hidden-count')?.textContent === "2", "Collapsed project did not say how many conversations it hides");
    const toolbar = document.querySelector<HTMLElement>('.sidebar-toolbar')!;
    // The new-conversation label carries its shortcut, which reads ⌘N on macOS and Ctrl+N elsewhere.
    assert(["Search conversations", "Group conversations", "Add project", "New conversation"].every((label) => toolbar.querySelector(`[aria-label^="${label}"]`)),
      "Search, grouping, add project and new conversation are not one row");
    const projectActions = Array.from(project.querySelectorAll<HTMLElement>('.project-actions > button'));
    const actionBoxes = projectActions.map((button) => button.getBoundingClientRect());
    project.focus({ preventScroll: true }); await settle();
    const shown = projectActions.map((button) => button.getBoundingClientRect());
    assert(actionBoxes.every((box) => box.width === 0) && shown.every((box, index) => index === 0 || box.left >= shown[index - 1]!.right - 0.5),
      "Project row actions overlap or hold space while folded away");
    project.blur();
    toggle.click(); await settle(); // A fold now outlasts a remount; open it again for the rows below.

    const navigated: string[] = [];
    const groupedBase = { ...sidebarBase, projects: [...sidebarBase.projects, { id: "other", name: "Second workspace" }],
      sessions: [...sidebarBase.sessions, { id: "other-approval", projectId: "other", title: "Review access", state: "active", pinned: true, updatedAt: "2026-09-02T00:00:00Z" }],
      projectRuns: [...sidebarBase.projectRuns, { id: "other-run", sessionId: "other-approval", status: "approval_required", createdAt: "2026-09-02T00:00:00Z" }],
      setProjectId: (projectId: string, threadId: string) => navigated.push(`${projectId}/${threadId}`), setView: () => {},
    };
    const chooseGrouping = async (label: string) => {
      document.querySelector<HTMLButtonElement>('[aria-label="Group conversations"]')!.click(); await settle();
      Array.from(document.querySelectorAll<HTMLButtonElement>('[role="option"]')).find((option) => option.textContent === label)!.click(); await settle();
      assert(document.activeElement?.getAttribute("aria-label") === "Group conversations", "Grouping selector lost keyboard focus");
    };
    root.render(<SidebarFixture base={groupedBase} />); await settle();
    await chooseGrouping("By status");
    assert(localStorage.getItem(SIDEBAR_GROUPING_KEY) === "status", "Status grouping was not saved");
    assert(document.querySelectorAll('[data-thread-item]').length === 3, "Status grouping duplicated or lost a thread");
    const attention = document.querySelector('section[aria-label="Needs you"]')!;
    assert(attention.textContent?.includes("Review access") && attention.textContent?.includes("Second workspace"), "Status grouping omitted the other project's approval or context");
    const badge = attention.querySelector<HTMLElement>(".thread-status.approval")!;
    assert(parseFloat(getComputedStyle(badge).paddingTop) === 0 && badge.getBoundingClientRect().height < 24, "Sidebar approval inherited the conversation card's padding");
    const otherRow = attention.querySelector<HTMLElement>('[aria-label^="Review access"]')!;
    assert(otherRow.getAttribute("aria-label")?.includes("needs your approval"), "A screen reader did not hear that the conversation needs approval");
    assert(otherRow.draggable === false, "Derived groups allowed pinned drag reorder");
    otherRow.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    assert(navigated[0] === "other/other-approval", "Status navigation opened the wrong project");
    root.render(<SidebarFixture base={{ ...groupedBase, projectRuns: groupedBase.projectRuns.map((run) => run.id === "other-run" ? { ...run, status: "completed", hasResult: true } : run) }} />); await settle();
    assert(document.querySelector('section[aria-label="Ready for review"]')?.textContent?.includes("Review access"), "Live summaries did not move the thread between groups");
    const search = document.querySelector<HTMLInputElement>('.sidebar input[placeholder]')!;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(search, "Second workspace");
    search.dispatchEvent(new Event("input", { bubbles: true })); await settle();
    assert(document.querySelectorAll('[data-thread-item]').length === 1, "Status search did not match project context");
    root.render(null); await settle(); root.render(<SidebarFixture base={groupedBase} />); await settle();
    assert(document.querySelector('section[aria-label="Needs you"]'), "Status preference did not survive remount");
    await chooseGrouping("By project");
    assert(document.querySelectorAll('.project-row').length === 2 && !document.querySelector('.sidebar-status-group'), "Project grouping could not be restored");
    const quickActions: string[] = [];
    root.render(<SidebarFixture base={{ ...groupedBase,
      pinSession: (id: string, pinned: boolean) => quickActions.push(`pin:${id}:${pinned}`),
      projectRuns: groupedBase.projectRuns.map((run) => run.id === "a" ? { ...run, status: "completed", hasResult: true } : run),
      api: { ...groupedBase.api, triageSession: async (id: string, action: { kind: string }) => { quickActions.push(`${action.kind}:${id}`); return { id }; } },
    }} />); await settle();
    const previewRow = document.querySelector<HTMLElement>('[data-thread-item][aria-label^="Review access"]')!;
    previewRow.focus({ preventScroll: true });
    await new Promise((resolve) => setTimeout(resolve, 500)); await settle();
    const preview = document.querySelector<HTMLElement>('[role="tooltip"]');
    assert(preview && preview.textContent?.includes("Review access") && preview.textContent.includes("Second workspace"), "Focused conversation omitted its full preview");
    const previewBox = preview.getBoundingClientRect();
    assert(previewBox.left >= 0 && previewBox.right <= innerWidth && previewBox.bottom <= innerHeight, "Preview escaped the viewport");
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })); await settle();
    assert(!document.querySelector('[role="tooltip"]'), "Escape left the sidebar preview open");
    const navigationCount = navigated.length;
    assert(!previewRow.querySelector('[aria-label="Settle conversation"]'), "A conversation waiting on a decision offered Settle");
    previewRow.querySelector<HTMLButtonElement>('[aria-label="Unpin conversation"]')!.click();
    const answered = document.querySelector<HTMLElement>('[data-thread-item][aria-label^="Waiting decision"]')!;
    assert(!answered.querySelector('[aria-label="Archive conversation"], [aria-label="Pin conversation"]'), "Rows still carry pin and archive beside the menu");
    answered.querySelector<HTMLButtonElement>('[aria-label="Settle conversation"]')!.click();
    assert(quickActions.join() === "pin:other-approval:false,settle:approval" && navigated.length === navigationCount, "Quick actions navigated or changed the wrong thread");    // Recent is a grouping of the same list, never a second copy under the projects.
    assert(!document.querySelector('.sidebar-recents'), "Project grouping repeated its threads in a Recents list");
    await chooseGrouping("Recent");
    assert(!document.querySelector('.project-row') && document.querySelector('.sidebar-recents'), "Recent grouping kept the project tree");
    const recent = document.querySelector<HTMLElement>('.sidebar-recents [data-thread-item]')!;
    assert(recent.textContent?.includes("Review access"), "Recents did not start with the latest conversation");
    const selectedRecent = document.querySelector<HTMLElement>('.sidebar-recents [aria-current="page"]');
    assert(selectedRecent?.getAttribute("aria-label")?.startsWith("Working turn"), "Recents lost its selected conversation");
    document.querySelector<HTMLElement>('.sidebar-recents [aria-label^="Waiting decision"]')!.querySelector<HTMLButtonElement>('[aria-label="Settle conversation"]')!.click();
    assert(quickActions.at(-1) === "settle:approval" && navigated.length === navigationCount, "Recent quick actions navigated or targeted another conversation");
    recent.click();
    assert(navigated.at(-1) === "other/other-approval", "Recents opened the wrong project or thread");
    recent.focus({ preventScroll: true });
    await new Promise((resolve) => setTimeout(resolve, 500)); await settle();
    window.dispatchEvent(new Event("scroll")); await settle();
    assert(!document.querySelector('[role="tooltip"]'), "Scrolling left a detached preview");
    recent.querySelector<HTMLButtonElement>('[aria-label="Conversation actions"]')!.click(); await settle();
    const rename = Array.from(document.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')).find((item) => item.textContent?.includes("Rename"));
    assert(rename, "Recent conversation omitted rename");
    rename.click(); await settle();
    const renameInput = document.querySelector<HTMLInputElement>('.sidebar-recents input[aria-label="Conversation title"]');
    assert(renameInput?.value === "Review access" && document.querySelectorAll('input[aria-label="Conversation title"]').length === 1, "Rename opened in another section or duplicated its input");
    renameInput.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); await settle();
    await chooseGrouping("By project");
    root.render(null); await settle(); localStorage.setItem(SIDEBAR_GROUPING_KEY, "malformed");
    root.render(<SidebarFixture base={groupedBase} />); await settle();
    assert(document.querySelector('.sidebar-recents') && !document.querySelector('.project-row'), "Invalid saved grouping did not fall back to the recent list");

    // What waits on you is told in full at the top; every other conversation is one line.
    root.render(<SidebarFixture base={{ ...groupedBase, sessions: [
      { ...groupedBase.sessions[0]!, id: "branched", title: "Branched work", workspaceMode: "worktree", worktreeBranch: "feat/search", updatedAt: "2026-09-04T00:00:00Z" },
      { ...groupedBase.sessions[0]!, id: "put-away", title: "Put away", settledAt: "2026-09-03T00:00:00Z", updatedAt: "2026-09-03T00:00:00Z" },
      ...groupedBase.sessions.filter((item) => item.id !== "other-approval").slice(1), groupedBase.sessions.at(-1)!,
    ] }} />); await settle();
    const branched = document.querySelector<HTMLElement>('.thread-quiet[aria-label^="Branched work"]')!;
    assert(branched.querySelector('.thread-quiet-mark')?.childElementCount && !branched.querySelector('.thread-project') && branched.getAttribute('aria-description')?.includes("feat/search"),
      "A quiet conversation omits its project's mark, repeats its name or loses its branch");
    const tray = document.querySelector<HTMLElement>('.sidebar-waiting[aria-label="Waiting on you"]')!;
    const waitingRow = tray.querySelector<HTMLElement>('.thread-ask[aria-label^="Review access"]')!;
    assert(waitingRow.textContent?.includes("Needs your approval") && waitingRow.querySelector('.thread-project')?.textContent, "What waits on you omits its need or its project");
    assert(tray.querySelector('h3 span')?.textContent === String(tray.querySelectorAll('.thread-ask').length) && document.querySelectorAll('.sidebar-recents [data-thread-item][aria-label^="Review access"]').length === 1,
      "The waiting count is wrong or a waiting conversation is listed twice");
    assert(tray.compareDocumentPosition(branched) & Node.DOCUMENT_POSITION_FOLLOWING, "What waits on you is not first");
    // The row's button covers its time. The title keeps its width, or a two-line one closes up and the rows below move under the pointer.
    const styles = document.getElementById("composer-test-styles") as HTMLStyleElement, media = styles.media;
    styles.media = "all";
    const titleWidth = () => waitingRow.querySelector('.thread-title')!.getBoundingClientRect().width, resting = titleWidth();
    waitingRow.setAttribute("data-menu-open", "");
    assert(titleWidth() === resting, `Reaching for what waits on you rewraps its title: ${resting} became ${titleWidth()}`);
    assert(resting > 100, `The waiting title was not laid out: ${resting}`);
    waitingRow.removeAttribute("data-menu-open");
    styles.media = media;
    // Opening it leaves the list where it was: the row under the pointer must not move away.
    const height = tray.getBoundingClientRect().height, needs = waitingRow.textContent;
    const waitingBase = window.testWorkspace;
    root.render(<SidebarFixture base={{ ...waitingBase, view: "chat", projectId: "other", sessionId: "other-approval" }} />); await settle();
    const opened = document.querySelector<HTMLElement>('.sidebar-waiting [aria-label^="Review access"]')!;
    assert(opened.getAttribute("aria-current") === "page" && opened.textContent === needs, "Opening what waits on you cut its row short");
    assert(document.querySelector('.sidebar-waiting')!.getBoundingClientRect().height === height, "Opening what waits on you moved the list");

    // A file dropped on a conversation goes into its message; anywhere else in the list it is refused, and a folder is still a project.
    const dropped: string[] = [];
    const dropBase = { ...waitingBase, view: "chat", projects: waitingBase.projects,
      refresh: async () => {}, attachFiles: async (paths: string[]) => { dropped.push(`attach:${(window.testWorkspace.sessionId as string | undefined) ?? "none"}:${paths.join()}`); return true; },
      setView: (next: string) => dropped.push(`view:${next}`),
      api: { ...waitingBase.api as object, isDesktop: true, getPathForFile: (file: File) => `/drop/${file.name}`, createProject: async (input: { workingDirectory: string }) => { dropped.push(`project:${input.workingDirectory}`); return { id: "made" }; } } };
    const Dropping = () => {
      const [open, setOpen] = useState<string | undefined>("branched");
      return <SidebarFixture base={{ ...dropBase, sessionId: open, setProjectId: (_project: string, thread?: string) => { dropped.push(`open:${thread ?? _project}`); setOpen(thread); } }} />;
    };
    root.render(<Dropping key="dropping" />); await settle();
    const drop = async (on: Element, names: string[], folder = false) => {
      dropped.length = 0;
      const data = new DataTransfer(); for (const name of names) data.items.add(new File(["x"], name));
      const entry = DataTransferItem.prototype.webkitGetAsEntry;
      DataTransferItem.prototype.webkitGetAsEntry = () => ({ isDirectory: folder }) as FileSystemEntry;
      try {
        on.dispatchEvent(new DragEvent("dragenter", { bubbles: true, cancelable: true, dataTransfer: data }));
        on.dispatchEvent(new DragEvent("dragover", { bubbles: true, cancelable: true, dataTransfer: data })); await settle();
        const marked = Array.from(document.querySelectorAll(".file-drop-target"), (row) => row.getAttribute("aria-label"));
        on.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: data })); await settle(); await settle();
        assert(!document.querySelector(".file-drop-target, .sidebar-drop-hint"), "The drop left its mark behind");
        return marked;
      } finally { DataTransferItem.prototype.webkitGetAsEntry = entry; }
    };
    const row = (name: string) => document.querySelector(`.sidebar-recents [data-thread-item][aria-label^="${name}"]`)!;
    const marked = await drop(row("Review access").querySelector(".thread-title")!, ["a.txt", "b.txt"]);
    assert(marked.length === 1 && marked[0]!.startsWith("Review access"), "The conversation under the pointer is not marked");
    assert(dropped.join(" ") === "open:other-approval view:chat attach:other-approval:/drop/a.txt,/drop/b.txt", `Files dropped on a conversation gave ${dropped.join(" ")}`);
    await drop(row("Review access"), ["c.txt"]);
    assert(dropped.at(-1) === "attach:other-approval:/drop/c.txt", "A file dropped on the open conversation was lost");
    await drop(document.querySelector(".sidebar-waiting h3")!, ["d.txt"]);
    assert(!dropped.some((entry) => entry.startsWith("attach")), "A file dropped beside the conversations was attached");
    await drop(row("Review access"), ["folder"], true);
    assert(dropped.includes("project:/drop/folder") && !dropped.some((entry) => entry.startsWith("attach")), "A folder dropped on a conversation was not added as a project");
    root.render(<SidebarFixture key="after-drop" base={waitingBase} />); await settle();
    assert(!document.querySelector('[data-thread-item][aria-label^="Put away"]'), "A settled conversation sits among the active ones");
    const shelf = (name: string) => Array.from(document.querySelectorAll<HTMLButtonElement>('.sidebar-shelf-toggle')).find((item) => item.textContent?.startsWith(name))!;
    assert(shelf("Settled").textContent === "Settled1", "The settled shelf does not say how many it holds");
    shelf("Settled").click(); await settle();
    assert(document.querySelector('[data-thread-item][aria-label^="Put away"]'), "The settled shelf did not open");
    shelf("Projects").click(); await settle();
    const flatProjects = document.querySelectorAll('.sidebar-shelves .project-row');
    assert(flatProjects.length === 2 && !document.querySelector('.sidebar-shelves .project-toggle') && flatProjects[0]!.querySelector('[aria-label="Project actions"]'),
      "The projects shelf omits a project, its actions, or repeats its conversations");

    const localHarness = { ...PRESET_HARNESSES.find((item) => item.id === "claude"), runtimeRoute: "direct",
      readiness: "ready", binaryPath: "/fixture/claude-agent-acp", liveSessionIds: [], dedicatedProjectIds: [] };
    const runtimeBase = { ...base, ready: true, connected: false, settings: { runtimeMode: "direct" },
      api: { homeDir: "/fixture", isDesktop: true },
      project: { id: "p", name: "Workspace", workingDirectory: "/fixture" }, projectId: "p",
      harnesses: [localHarness], allHarnesses: [localHarness], harnessSessions: [], harnessStatuses: {}, doctors: {}, busy: false,
    };
    window.testWorkspace = runtimeBase;
    root.render(<InstalledAgents />); await settle();
    assert(!document.querySelector('.gateway-recovery'), "Local agent setup demanded an optional Gateway connection");
    const start = Array.from(document.querySelectorAll('button')).find((button) => button.textContent === "Start a session");
    assert(start && !start.disabled, "Ready local agent was blocked by a disconnected Gateway");
    assert(document.querySelector(".harness-advanced > summary")?.textContent === "Advanced", "Protocol detail is not behind Advanced");
    assert(document.querySelector('input[aria-label="Claude Code binary path"]') && document.querySelector('[aria-label="Show Claude Code"]'), "Agent detail lacks its launch options or its on/off switch");
    window.testWorkspace = { ...runtimeBase, harnesses: [], allHarnesses: [] };
    root.render(<InstalledAgents />); await settle();
    assert(document.querySelector(".harness-empty")?.textContent === "No agents found on this computer yet.", "Direct mode's empty Agents list blamed the Gateway");
    window.testWorkspace = { ...runtimeBase, harnesses: [], allHarnesses: [{ ...localHarness }], settings: { runtimeMode: "direct", agentOverrides: { claude: { enabled: false } } } };
    root.render(<InstalledAgents />); await settle();
    assert(document.querySelector(".harness-catalog-row small")?.textContent === "Turned off", "A turned-off agent left Agents or did not say it is off");
    const gatewayHarness = { ...localHarness, runtimeRoute: "gateway" };
    window.testWorkspace = { ...runtimeBase, harnesses: [gatewayHarness], allHarnesses: [gatewayHarness] };
    root.render(<InstalledAgents />); await settle();
    assert(document.querySelector('.gateway-recovery'), "Gateway agent lost its connection recovery control");

    window.testWorkspace = { ...base, project: undefined, projectId: undefined, session: undefined,
      files: [], steps: [], artifacts: [], harnesses: [], harnessSessions: [], setInspectorTab: () => {}, inspectorTab: "launcher", inspectorOpen: true, settings: {},
    };
    localStorage.setItem("capsule.inspectorWidth", "350");
    const inspector = () => document.querySelector<HTMLElement>(".inspector")!;
    const renderInspector = () => root.render(<div className="workspace-body" style={{ width: 1600 }}><Inspector /></div>);
    renderInspector(); await settle();
    assert(inspector().style.width === "350px", "Inspector discarded a valid narrow saved width");
    pointer(document.querySelector(".inspector-rail")!, "pointerdown", 100);
    pointer(window, "pointermove", 90); pointer(window, "pointerup", 70); await settle();
    assert(inspector().style.width === "380px", "Inspector lost its opposite-direction release position");
    root.render(null); await settle(); renderInspector(); await settle();
    assert(inspector().style.width === "380px", "Inspector did not restore the final drag width");

    // The same edge from the keyboard: the panel sits on its right, so Left makes it wider.
    const edge = () => document.querySelector<HTMLElement>('.inspector [role="separator"][aria-label="Resize panel"]')!;
    const pressEdge = async (key: string) => { edge().dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true })); await settle(); };
    assert(edge()?.tabIndex === 0 && edge().getAttribute("aria-valuenow") === "380", "The panel's edge cannot be reached or read from the keyboard");
    await pressEdge("ArrowLeft");
    assert(inspector().style.width === "396px", `Left did not widen the panel: ${inspector().style.width}`);
    await pressEdge("ArrowRight"); await pressEdge("ArrowRight");
    assert(inspector().style.width === "364px", "Right did not narrow the panel");
    await pressEdge("Home");
    assert(inspector().style.width === "340px", "Home did not take the panel to its narrowest");
    await pressEdge("End");
    assert(inspector().style.width === "1080px", `End did not take the panel to its widest: ${inspector().style.width}`);
    edge().dispatchEvent(new MouseEvent("dblclick", { bubbles: true })); await settle();
    assert(inspector().style.width === "520px", "A double-click did not put the panel's width back");
    // A smaller window takes room from the panel only for as long as it is small.
    const inWindow = async (width: number) => { root.render(<div className="workspace-body" style={{ width }}><Inspector /></div>); await settle(); window.dispatchEvent(new Event("resize")); await settle(); return inspector().style.width; };
    const squeezed = await inWindow(900), widened = await inWindow(1600);
    assert(squeezed === "420px" && widened === "520px" && localStorage.getItem("capsule.inspectorWidth") === "520", `The panel took ${squeezed} of a small window and ${widened} after it, and saved ${localStorage.getItem("capsule.inspectorWidth")}`);

    const reviewApi = { ...(window.testWorkspace.api as object), listPullRequests: async () => ({ pullRequests: [] }), gitScopedDiff: async () => ({ patch: "" }) };
    const reviewBase = { ...window.testWorkspace, api: reviewApi, inspectorTab: "changes", projectId: "review-fixture",
      git: { isRepo: true, branch: "main", pushRemote: "origin", dirty: true, files: [{ path: "app.ts", code: "M" }] } };
    const reviewWrites = () => ["Stage app.ts", "Discard changes to app.ts"].filter((label) => document.querySelector(`[aria-label="${label}"]`))
      .concat(Array.from(document.querySelectorAll(".git-actions button, .review-commit-button")).map((button) => button.textContent ?? ""));
    window.testWorkspace = reviewBase;
    root.render(null); await settle(); renderInspector(); await settle();
    assert(reviewWrites().length >= 4, "The desktop lost its Stage, Discard, Push or Commit controls");
    // Beside a diff the foot is the message and one row of actions, not a row for each.
    const foot = document.querySelector<HTMLElement>(".review-foot")!;
    const footRows = new Set(Array.from(foot.querySelectorAll<HTMLElement>("button, summary")).filter((item) => item.getClientRects().length && !item.closest("details:not([open]) > div"))
      .map((item) => { const box = item.getBoundingClientRect(); return Math.round((box.top + box.bottom) / 2 / 12); }));
    assert(footRows.size <= 2 && foot.offsetHeight <= 116, `Review's foot takes ${footRows.size} rows and ${foot.offsetHeight}px from the code`);
    window.testWorkspace = { ...reviewBase, api: { ...reviewApi, isDesktop: false, remoteMode: "read" } };
    root.render(null); await settle(); renderInspector(); await settle();
    assert(document.body.textContent?.includes("app.ts") && reviewWrites().length === 0, "A read-only viewer was offered Stage, Discard, Push or a pull request");

    const limits = { providerUsage: async () => ({ reports: [], latest: [] }), on: () => () => {} };
    let unavailable = true;
    window.testWorkspace = { projects: [], api: { ...limits, usageSummary: async () => ({ totals: {}, requests: 0, sessions: 0, byDay: [], byProvider: [], byModel: [], unavailableSources: unavailable ? ["codex"] : [] }) } };
    root.render(<UsageView />); await settle();
    assert(document.body.textContent?.includes("Some transcripts could not be read (Codex)"), "Usage omitted its coverage failure");
    assert(!document.body.textContent?.includes("No usage in this window"), "Unavailable usage looked like no activity");
    unavailable = false;
    Array.from(document.querySelectorAll("button")).find((button) => button.textContent === "Refresh")!.click(); await settle();
    assert(!document.body.textContent?.includes("Some transcripts could not be read") && document.body.textContent?.includes("No usage in this window"), "Usage coverage did not recover on Refresh");

    const savedRange = localStorage.getItem("capsule.usageWindowDays");
    const today = new Date(); const day = (back: number) => { const at = new Date(today); at.setDate(at.getDate() - back);
      return `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, "0")}-${String(at.getDate()).padStart(2, "0")}`; };
    const totals = { input: 400, cachedInput: 9_000, cacheWrite: 0, output: 600, reasoning: 0 };
    window.testWorkspace = { projects: [{ id: "p1", name: "Storefront" }], api: { ...limits, usageSummary: async () => ({ totals, requests: 3, sessions: 1,
      byDay: [{ key: day(4), totals, requests: 2 }, { key: day(0), totals: { ...totals, cachedInput: 0 }, requests: 1 }],
      byProvider: [{ key: "codex", totals, requests: 3 }], byModel: [{ key: "gpt-5", totals, requests: 3 }],
      byProject: [{ key: "p1", totals, requests: 2 }, { key: "", totals: { ...totals, cachedInput: 0 }, requests: 1 }], unavailableSources: [] }) } };
    localStorage.setItem("capsule.usageWindowDays", "7");
    root.render(null); await settle(); root.render(<UsageView />); await settle();
    assert(document.querySelectorAll(".usage-col").length === 7, "Idle days were dropped from the daily chart");
    assert(document.querySelectorAll(".usage-col-fill").length === 2, "An idle day drew a bar");
    assert(!document.querySelector(".usage-tiles")?.textContent?.includes("Cost"), "Usage implied a cost it does not have");
    const byProject = document.querySelector('[aria-label="Tokens by project"]')?.textContent ?? "";
    assert(byProject.includes("Storefront") && byProject.includes("Other folders") && !byProject.includes("/"), "Usage by project did not name projects or leaked a folder");
    assert(document.body.textContent?.includes("Other agents’ transcripts are not read yet"), "Usage did not say which agents it counts");
    Array.from(document.querySelectorAll("button")).find((button) => button.textContent === "Today")!.click(); await settle();
    assert(!document.querySelector(".usage-chart") && document.querySelector('.usage-range [aria-pressed="true"]')?.textContent === "Today", "The one-day range was not labelled as today");
    if (savedRange === null) localStorage.removeItem("capsule.usageWindowDays"); else localStorage.setItem("capsule.usageWindowDays", savedRange);

    root.render(null); await settle();
    let snapshot: ProviderUsageSnapshot = { reports: [], latest: [] };
    let failure = false;
    let reads = 0;
    let deferred: Promise<ProviderUsageSnapshot> | undefined;
    const listeners = new Map<string, (payload: unknown) => void>();
    window.testWorkspace = { ...base, readOnly: true, harnesses: [{ id: "antigravity", name: "Antigravity", readiness: "ready" }], api: {
      isDesktop: false,
      providerUsage: async () => { reads++; if (failure) throw new Error("Snapshot unavailable"); return deferred ?? snapshot; },
      on: (name: string, handler: (payload: unknown) => void) => { listeners.set(name, handler); return () => listeners.delete(name); },
    } };
    root.render(<ProviderQuota />); await settle(); await settle();
    assert(document.body.textContent?.includes("No limits reported"), "Absent quota looked like zero usage");
    const observedAtMs = Date.now();
    const report = (providerId: "muse" | "claude", usedPercent: number) => ({
      providerId, tier: "Standard", observedAtMs,
      window: { usedPercent, windowDurationMins: 300, resetsAtMs: observedAtMs + 300 * 60_000 },
      weekly: { usedPercent: 125, resetsAtMs: observedAtMs - 60_000 },
    });
    snapshot = { reports: [], latest: [report("claude", 0), report("muse", 80)] };
    const invalidate = () => listeners.get("state")?.({ command: "provider-usage" });
    const before = reads;
    for (let index = 0; index < 20; index++) invalidate();
    await settle(); await settle();
    assert(reads === before + 1, "Quota invalidations were not coalesced");
    assert(document.body.textContent?.includes("0% used") && document.body.textContent?.includes("125% used"), "Quota values were clamped or hidden in the read-only viewer");
    assert(document.body.textContent?.includes("Reset time passed"), "Quota reset was presented as a new balance");
    assert(Array.from(document.querySelectorAll(".provider-quota-card"), (card) => card.getAttribute("aria-label")).join() === "Claude Code limits,Muse Code limits" && document.querySelectorAll(".provider-quota-card :is(.agent-mark, .agent-glyph)").length === 2, "Each agent's limits are not shown with its mark");
    assert(document.querySelector(".provider-quota-others")?.textContent?.startsWith("Antigravity: this agent doesn’t"), "An agent that reports no limits was not named");
    failure = true; invalidate(); await settle(); await settle();
    assert(document.querySelector('[role="alert"]')?.textContent?.includes("Snapshot unavailable"), "Quota failure was hidden");
    assert(document.body.textContent?.includes("Last reported "), "Failed refresh discarded the last observation or left it looking fresh");
    failure = false;
    root.render(<ProviderQuota refreshNonce={1} />);
    await settle(); await settle();
    assert(!document.querySelector('[role="alert"]'), "Quota retry could not recover");

    let resolveRead!: (value: ProviderUsageSnapshot) => void;
    deferred = new Promise((resolve) => { resolveRead = resolve; });
    invalidate(); await settle();
    snapshot = { reports: [], latest: [] };
    invalidate(); // Source closed while an older snapshot was in flight.
    deferred = undefined;
    resolveRead({ reports: [], latest: [report("claude", 99)] });
    await settle(); await settle();
    assert(document.body.textContent?.includes("No limits reported") && !document.querySelector('.provider-quota-card'), "An in-flight snapshot resurrected a closed quota source");
    root.render(null); await settle();
    assert(listeners.size === 0, "Quota unmount retained event subscriptions");
  } finally {
    root.unmount(); window.testWorkspace = previous;
    if (savedWidth === null) localStorage.removeItem("capsule.inspectorWidth");
    else localStorage.setItem("capsule.inspectorWidth", savedWidth);
    if (savedGrouping === null) localStorage.removeItem(SIDEBAR_GROUPING_KEY);
    else localStorage.setItem(SIDEBAR_GROUPING_KEY, savedGrouping);
    localStorage.removeItem(SIDEBAR_FOLDED_KEY);
    localStorage.removeItem(SIDEBAR_SHOW_MORE_KEY);
  }
}
