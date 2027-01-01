import { useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { DEFAULT_CAPSULE_SETTINGS, type PullRequestReviewInput, type UpdateCheck } from "@capsule/shared";
import { CloneRepositoryDialog } from "../features/shell/CloneRepositoryDialog";
import type { ReviewConfirm } from "../features/pull-request/PullRequestReview";
import { ContentSearch } from "../features/shell/ContentSearch";
import { EmbeddedBrowser } from "../features/shell/EmbeddedBrowser";
import { Inspector } from "../features/shell/Inspector";
import { Palette } from "../features/shell/Palette";
import { FileTreePane } from "../features/shell/FileTree";
import { ProjectActionsControl } from "../features/shell/ProjectActionsControl";
import { ThreadAgents } from "../features/shell/ThreadAgents";
import { GitPullRequestDetail as PullRequestDetail } from "../features/shell/PullRequestDetail";
import { Sidebar } from "../features/shell/Sidebar";
import { SurfaceBar } from "../features/shell/SurfaceBar";
import { TooltipLayer } from "../features/shell/TooltipLayer";
import { SIDEBAR_GROUPING_KEY } from "../lib/sidebar";
import { ToastProvider, useToasts } from "../lib/toasts";
import { Toasts } from "../features/toasts/Toasts";
import { awaitServer } from "../lib/awaited-server";
import { assert, button, fill, pause, settle, until, workspace } from "./control-harness";

type Values = Record<string, unknown>;
const at = "2026-09-01T00:00:00Z";
const query = <T extends HTMLElement = HTMLElement>(selector: string) => document.querySelector<T>(selector);
const row = (id: string) => query(`[data-thread-id="${id}"]`)!;
/** Longer than the 450 ms both the row preview and the tooltip wait. */
const HOVER_MS = 700;

/** The pointer moving onto a control, as both React and the tooltip layer hear it. */
function point(node: Element, from: Element = document.body) {
  from.dispatchEvent(new PointerEvent("pointerout", { bubbles: true, relatedTarget: node, pointerType: "mouse" }));
  from.dispatchEvent(new MouseEvent("mouseout", { bubbles: true, relatedTarget: node }));
  node.dispatchEvent(new PointerEvent("pointerover", { bubbles: true, relatedTarget: from, pointerType: "mouse" }));
  node.dispatchEvent(new MouseEvent("mouseover", { bubbles: true, relatedTarget: from }));
}
const popups = () => Array.from(document.querySelectorAll('[role="tooltip"]'), (node) => node.textContent ?? "");

const sessions = [
  { id: "open", projectId: "p", title: "The open conversation", state: "active", createdAt: at, updatedAt: at, harnessId: "codex" },
  { id: "tree", projectId: "p", title: "Fix the login redirect", state: "active", createdAt: at, updatedAt: at, harnessId: "codex",
    workspaceMode: "worktree", worktreeBranch: "capsule/login", paused: true },
  { id: "pin", projectId: "p", title: "Pinned with news", state: "active", createdAt: at, updatedAt: at, harnessId: "codex", pinned: true, lastViewedAt: at },
];
const projectRuns = [{ id: "r", sessionId: "pin", status: "completed", hasResult: true, createdAt: "2026-09-02T00:00:00Z", completedAt: "2026-09-02T00:01:00Z" }];

function sidebar(values: Values = {}, api: Values = {}) {
  return workspace({
    view: "chat", ready: true, projects: [{ id: "p", name: "Alpha" }], sessions, projectRuns, projectId: "p", sessionId: "open",
    sidebarCollapsed: false, sidebarWidth: 264, setSidebarWidth: () => {}, harnessSessions: [], keyBindings: [], connected: true, status: { state: "connected" }, settings: { ...DEFAULT_CAPSULE_SETTINGS, runtimeMode: "gateway" },
    harnesses: [{ id: "codex", name: "Codex" }], ...values,
  }, { updateStatus: async () => ({ state: "up-to-date", current: "1.0.0" }), ...api });
}

async function rows(root: Root) {
  localStorage.setItem(SIDEBAR_GROUPING_KEY, "project");
  window.testWorkspace = sidebar();
  root.render(<ToastProvider><Sidebar /><TooltipLayer /></ToastProvider>);
  await until(() => row("tree"), "sidebar rows");
  return {
    "A row's preview says what hovering hides": async () => {
      point(row("tree"));
      await until(() => popups().length, "row preview");
      const text = popups().join(" ");
      for (const fact of ["Codex", "Paused", "capsule/login"]) assert(text.includes(fact), `the preview leaves out ${fact}: ${text}`);
      assert(row("tree").getAttribute("aria-description")?.includes("Codex"), "a screen reader is not told the agent");
      point(document.body, row("tree")); await settle();
    },
    "One popup shows for one row": async () => {
      const inner = row("pin").querySelector<HTMLElement>(".thread-pin")!;
      point(row("pin")); point(inner, row("pin"));
      await pause(HOVER_MS);
      await until(() => popups().some((text) => text.includes("Unpin")), "resting on the pin shows no popup for it");
      assert(popups().length === 1 && popups()[0]!.includes("Unpin"), `resting on the pin shows ${popups().length}: ${popups().join(" | ")}`);
      point(row("pin"), inner);
      await pause(HOVER_MS);
      await until(() => popups().some((text) => text.includes("Pinned with news")), "back on the row shows no popup for it");
      assert(popups().length === 1 && popups()[0]!.includes("Pinned with news"), `back on the row shows ${popups().length}: ${popups().join(" | ")}`);
      const age = row("open").querySelector(".thread-meta")!;
      assert(!age.querySelector("[title]"), "a fact that hides on hover still has a tooltip of its own");
      point(document.body, row("pin")); await settle();
    },
    "One lead slot holds unread, pin or worktree": async () => {
      const left = (node: Element) => node.getBoundingClientRect().left;
      for (const id of ["open", "tree", "pin"]) assert(row(id).querySelectorAll(".row-slot").length === 1, `${id} has more than one lead slot`);
      const title = left(row("open").querySelector(".thread-title")!);
      assert(Math.abs(title - left(query(".project-icon")!)) < 1.5, `titles start at ${title}, not under the project's icon at ${left(query(".project-icon")!)}`);
      assert(Math.abs(title - left(query(".session-label")!) - parseFloat(getComputedStyle(query(".session-label")!).paddingLeft)) < 1.5, "the Pinned label is out of line with the titles");
      assert(row("tree").querySelector(".thread-worktree svg"), "a worktree lost its mark");
      const pinned = row("pin");
      assert(pinned.querySelector(".thread-unread-dot"), "news on a pinned conversation is not marked");
      const pin = pinned.querySelector<HTMLButtonElement>(".thread-pin")!;
      assert(getComputedStyle(pin).opacity === "0", "the pin covers the unread dot");
      pin.focus();
      await until(() => document.activeElement === pin && getComputedStyle(pin).opacity === "1", "the keyboard cannot reach Unpin on an unread row");
      pin.blur();
      assert(pinned.getAttribute("aria-description")?.includes("Pinned"), "an unread pinned row does not say it is pinned");
      assert(pinned.draggable, "a pinned row can no longer be dragged");
      row("open").dispatchEvent(new KeyboardEvent("keydown", { key: "F2", bubbles: true }));
      const field = await until(() => query<HTMLInputElement>('[aria-label="Conversation title"]'), "rename field");
      const style = getComputedStyle(field);
      assert(Math.abs(left(field) + parseFloat(style.paddingLeft) + parseFloat(style.borderLeftWidth) - title) < 1.5, "renaming moves the title");
      field.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); await settle();
    },
    "Icons use three sizes and small ones stay legible": async () => {
      const sizes = new Set(Array.from(document.querySelectorAll(".sidebar svg"), (icon) => icon.getAttribute("width")));
      assert([...sizes].every((size) => ["12", "14", "16"].includes(size!)), `the sidebar draws icons at ${[...sizes].join()}`);
      for (const icon of Array.from(document.querySelectorAll('.sidebar svg[width="12"][stroke-width]'))) assert(icon.getAttribute("stroke-width") === "2.25", "a 12px icon has a thin stroke");
    },
    "A healthy connection is not announced": async () => {
      assert(!query(".sidebar-footer .dot"), "the footer still draws a connection dot");
    },
  };
}

async function updates(root: Root) {
  let status: UpdateCheck = { state: "up-to-date", current: "1.0.0", canInstall: true } as UpdateCheck;
  let changed: (payload: unknown) => void = () => {};
  let toasts: string[] = [];
  const Capture = () => { toasts = useToasts().toasts.map((toast) => toast.title); return null; };
  window.testWorkspace = sidebar({}, { updateStatus: async () => status, on: (_name: string, listen: typeof changed) => { changed = listen; return () => {}; } });
  root.render(<ToastProvider><Sidebar /><Capture /></ToastProvider>);
  await until(() => query(".sidebar-footer"), "footer");
  const show = async (next: Partial<UpdateCheck>) => { status = { ...status, ...next } as UpdateCheck; changed({ command: "update-status" }); await pause(50); };
  return {
    "Updates appear only when there is something to decide": async () => {
      await pause(50);
      assert(!query(".update-button"), "an idle update button is drawn");
      await show({ state: "checking" });
      assert(!query(".update-button"), "a background check draws a button");
      await show({ state: "downloading", latest: "1.1.0", percent: 10 });
      assert(query(".update-button")?.dataset.updateState === "downloading", "a download has no control");
      await show({ state: "ready-to-install" });
      assert(query(".update-button")?.dataset.updateState === "ready", "a downloaded update has no control");
      assert(toasts.some((title) => title.includes("1.1.0 downloaded")), "the downloaded update was not announced");
    },
  };
}

function bar(values: Values = {}, api: Values = {}) {
  return workspace({
    view: "chat", messages: [], project: { id: "p", name: "Alpha", workingDirectory: "/tmp/alpha" }, projectId: "p", session: { id: "open", projectId: "p", title: "Open" },
    files: [], git: { isRepo: true, available: true, branch: "main", branches: ["main"], dirty: true, changed: 2, added: 3, removed: 2, files: [{ path: "src/cart.ts", code: " M" }, { path: "src/price.ts", code: " M" }] }, keyBindings: [],
    inspectorOpen: false, inspectorTab: "launcher", openInspector: () => {}, setInspectorOpen: () => {}, setTerminalOpen: () => {}, openTerminal: async () => {}, gitFetch: async () => {}, gitPull: async () => true, runProjectAction: () => {}, ...values,
  }, { platform: "darwin", redoPoint: async () => null, listProjectActionRuns: async () => [], listOpenInApps: async () => ({ apps: [], discovery: "system" }), ...api });
}

async function panelBar(root: Root) {
  const opened: string[] = [];
  let external = 0;
  const render = async (values: Values = {}, api: Values = {}) => {
    window.testWorkspace = bar({ openInspector: (tab: string) => opened.push(tab), openTerminal: async () => { external++; }, ...values }, api);
    root.render(null); await settle();
    root.render(<header className="page-header" style={{ width: 900 }}><SurfaceBar /></header>); await settle();
  };
  return {
    "The bar is details, terminal and panel": async () => {
      let toggled = 0;
      await render({ toggleInspector: () => { toggled++; } });
      const labels = Array.from(document.querySelectorAll(".surface-bar button"), (node) => node.getAttribute("aria-label")).join();
      assert(labels === "Conversation details,Toggle terminal,Toggle panel", `the bar holds ${labels}`);
      const panel = query<HTMLButtonElement>('[aria-label="Toggle panel"]')!;
      assert(panel.getAttribute("aria-pressed") === "false", "a closed panel reads as open");
      panel.click();
      assert(toggled === 1, "the panel button did not toggle the panel");
    },
    "Details has one way to each thing": async () => {
      await render({ session: { id: "s", projectId: "p", title: "Closed", state: "active", harnessState: "closed", openclawSessionKey: "direct:acp:fixture" } });
      query<HTMLButtonElement>('[aria-label="Conversation details"]')!.click();
      const details = await until(() => query(".session-details"), "details");
      await settle();
      assert(!button(details, "Review"), "a Review button repeats the bar's");
      assert(details.querySelector('[aria-label="Runs"]')?.textContent?.includes("On this computer"), "a closed conversation no longer says where it ran");
      const lead = details.querySelector<HTMLButtonElement>(".details-lead")!;
      assert(details.querySelector("button") === lead && lead.textContent!.startsWith("2 files changed"), `Details does not lead with what changed: ${lead.textContent}`);
      assert(/3 lines added, 2 removed/.test(lead.textContent!) && /cart\.ts, price\.ts/.test(lead.textContent!), `the lead does not say what changed: ${lead.textContent}`);
      assert(!details.textContent?.includes("Background tasks") && !details.textContent?.includes("Nothing running"), "an empty section says nothing is running");
      assert(!details.querySelector('.detail-row > [aria-label="Open in Terminal"]'), "two terminal icons sit close together");
      lead.click(); await settle();
      assert(opened.at(-1) === "changes", "the lead did not open Review");
      query<HTMLButtonElement>('[aria-label="Conversation details"]')!.click(); await settle();
      query<HTMLButtonElement>(".open-in-primary")!.click();
      const terminal = await until(() => query<HTMLButtonElement>('.open-in-picker [data-name="Terminal"]'), "Open in Terminal in the Open in menu");
      terminal.click(); await settle();
      assert(external === 1, "Open in Terminal did not run");
    },
    "Details lines its values up under one lead": async () => {
      const show = async (values: Values, api: Values = {}) => {
        await render(values, api);
        query<HTMLButtonElement>('[aria-label^="Conversation details"]')!.click();
        const details = await until(() => query(".session-details"), "details"); await settle();
        return details;
      };
      const folder = { id: "p", name: "Alpha", workingDirectory: "/tmp/somewhere/quite/a/long/way/down/the/tree/of/folders/alpha" };
      const details = await show({ project: folder });
      const rows = Array.from(details.querySelectorAll<HTMLElement>(".detail-row"));
      assert(rows.map((row) => row.querySelector(".detail-label")!.textContent).join() === "Folder,Open in,Branch,Run", `the rows are ${rows.map((row) => row.textContent).join(" | ")}`);
      assert(rows.every((row) => row.getAttribute("role") === "group" && row.getAttribute("aria-label")), "a row's value is announced without its name");
      const starts = rows.map((row) => Math.round(row.querySelector(".detail-text")!.getBoundingClientRect().left));
      assert(new Set(starts).size === 1, `the values start at ${starts.map((left, index) => `${rows[index]!.getAttribute("aria-label")} ${left}`).join(", ")}`);
      const end = details.querySelector<HTMLElement>(".detail-path-end")!;
      assert(details.querySelector(".detail-path")!.textContent!.endsWith("/alpha") && end.textContent === "/alpha" && end.scrollWidth <= end.clientWidth && end.getBoundingClientRect().right <= rows[0]!.getBoundingClientRect().right, "a long path lost the folder's own name");
      assert(details.scrollWidth <= details.clientWidth, "a long path widened Details");

      const clean = await show({ git: { isRepo: true, available: true, branch: "main", branches: ["main"], dirty: false, changed: 0, files: [], upstream: "origin/main", ahead: 1, behind: 0 } });
      assert(/^No changes/.test(clean.querySelector(".details-lead")!.textContent!) && clean.textContent!.includes("1 to push"), "a clean folder does not say what is left to push");

      const picture = await show({ git: { isRepo: true, available: true, branch: "main", branches: ["main"], dirty: true, changed: 1, added: 0, removed: 0, files: [{ path: "logo.png", code: "??" }] } });
      assert(picture.querySelector(".details-lead")!.textContent!.startsWith("1 file changed") && !picture.querySelector(".line-counts"), "a changed picture counts lines it does not have");

      const busy = await show({ session: { id: "s", projectId: "p", title: "Busy", tags: ["checkout"] }, project: { ...folder, actions: [{ id: "dev", name: "Dev server", command: "npm run dev" }] } },
        { listProjectActionRuns: async () => [{ actionId: "dev", status: "running", startedAt: new Date().toISOString(), output: "ready on 5173\n" }],
          listOpenInApps: async () => ({ apps: [{ id: "/Applications/Editor.app", name: "Editor", kind: "editor" }], favorite: "/Applications/Editor.app", discovery: "system" }) });
      const running = await until(() => busy.querySelector<HTMLElement>('.detail-row[aria-label="Running"]'), "what is running is missing");
      const left = (row: string) => Math.round(busy.querySelector(`.detail-row[aria-label="${row}"] .detail-text`)!.getBoundingClientRect().left);
      assert(left("Running") === left("Folder") && left("Run") === left("Folder"), "a running action sits off the shared edge");
      running.querySelector<HTMLButtonElement>(".background-task-toggle")!.click(); await settle();
      assert(running.textContent!.includes("ready on 5173") && running.querySelector('[aria-label="Stop Dev server"]'), "a running action cannot be read or stopped");
      assert(busy.querySelector('.detail-row[aria-label="Tags"]')?.textContent?.includes("checkout"), "the tags are missing");
      const app = await until(() => busy.querySelector('.open-in-primary[aria-label="Open in Editor"]'), "the favorite app is not named");
      assert(app.textContent!.startsWith("Editor"), `the favorite reads ${app.textContent}`);

      let started = 0;
      const plain = await show({ git: { isRepo: false, available: true, branches: [], files: [] }, initializeGit: async () => { started++; } });
      assert(plain.querySelector(".details-lead")!.textContent!.includes("does not use Git yet"), "a folder without Git does not say so");
      button(plain, "Start Git in this folder")!.click();
      assert(started === 1, "Git was not started");

      const failed = await show({ gitError: "The index is locked." });
      assert(failed.querySelector('.details-lead [role="status"]')?.textContent?.includes("The index is locked."), "the reason Git could not be read is missing");
      assert(!failed.textContent!.includes("files changed"), "an old count is shown as if it were current");
    },
  };
}

async function panel(root: Root) {
  const patch = (path: string) => `diff --git a/${path} b/${path}\n--- a/${path}\n+++ b/${path}\n@@ -1 +1 @@\n-old\n+new\n`;
  const tabs: string[] = [], calls: string[] = [];
  const render = async (values: Values, api: Values = {}) => {
    window.testWorkspace = bar({ steps: [], artifacts: [], harnessSessions: [], inspectorOpen: true, clearRequestedFile: () => {}, toggleInspector: () => {},
      setInspectorTab: (tab: string) => tabs.push(tab), gitStage: async (path: string) => { calls.push(`stage:${path}`); }, gitDiscard: (path: string) => { calls.push(`discard:${path}`); }, ...values,
    }, { listPullRequests: async () => ({ pullRequests: [] }), listFiles: async () => [], listReviewTargets: async () => undefined,
      gitScopedDiff: async () => ({ patch: patch("a.ts") + patch("b.ts") }), ...api });
    root.render(null); await settle();
    root.render(<ToastProvider><div className="workspace-body" style={{ width: 1200, height: 640, display: "flex" }}><Inspector /></div></ToastProvider>); await settle();
  };
  return {
    "A file open in the editor follows the disk until something is typed": async () => {
      const text = { now: "one\ntwo\nthree\n", revision: 1 };
      const request = { path: "/repo/a.ts", root: "/repo", projectId: "p", sessionId: undefined };
      const values: Values = { inspectorTab: "files", projectId: "p", project: { id: "p", name: "p", workingDirectory: "/repo" }, session: undefined, requestedFile: request,
        clearRequestedFile: () => { window.testWorkspace.requestedFile = undefined; } };
      const written: string[] = [];
      await render(values, { previewFile: async () => ({ path: "a.ts", kind: "text", language: "typescript", contents: text.now, revision: `r${text.revision}`, size: text.now.length, truncated: false }),
        writeFile: async (_project: string, _path: string, contents: string) => { written.push(contents); throw new Error("not now"); } });
      const changeOnDisk = async (next: string) => {
        text.now = next; text.revision += 1;
        window.testWorkspace = { ...window.testWorkspace, fileRevision: text.revision };
        root.render(<ToastProvider><div className="workspace-body" style={{ width: 1200, height: 640, display: "flex" }}><Inspector /></div></ToastProvider>);
        await settle(); await settle();
      };
      (await until(() => button(document, "Edit"), "the file did not open")).click(); await settle();
      const field = () => query<HTMLTextAreaElement>(".file-editor-area")!;
      field().focus(); field().setSelectionRange(5, 5); await settle();
      await changeOnDisk("zero\none\ntwo\nthree\n");
      assert(field().value === text.now, "the editor kept text the agent has since changed");
      assert(field().selectionStart === 10, `the cursor moved to ${field().selectionStart}`);
      fill(field() as unknown as HTMLInputElement, "mine\n"); await settle();
      await changeOnDisk("theirs\n");
      assert(field().value === "mine\n", "a draft was replaced");
    },
    "The launcher says what is in each panel": async () => {
      await render({ inspectorTab: "launcher", browserUrl: "http://localhost:5173/cart" });
      const items = Array.from(document.querySelectorAll<HTMLButtonElement>(".panel-launcher-row"));
      assert(items.length >= 3, "the launcher has no rows");
      assert(new Set(items.map((item) => item.getBoundingClientRect().left)).size === 1, "rows sit in more than one column");
      for (const item of items) {
        const key = item.querySelector("u")?.textContent;
        assert(key?.length === 1 && item.getAttribute("aria-keyshortcuts") === key.toUpperCase(), `a row does not show or announce its key: ${item.textContent}`);
        assert(item.querySelector(".panel-launcher-fact")?.textContent, `a row says nothing about its panel: ${item.textContent}`);
        assert(item.scrollWidth <= item.clientWidth, "a row runs past its edge");
        const line = item.querySelector(".panel-launcher-fact")!.textContent!;
        assert(!item.title.startsWith(line), `the tooltip repeats the row: ${item.title}`);
      }
      assert(/2 files changed/.test(items[0]!.textContent!) && /3 lines added, 2 removed/.test(items[0]!.textContent!), `Review does not say what changed: ${items[0]!.textContent}`);
      assert(items[1]!.textContent!.includes("localhost:5173/cart"), "Browser does not say which page it holds");
      assert(items[0]!.textContent!.startsWith("Review") && !/^R\s/.test(items[0]!.textContent!), "the underlined letter splits the name");
      const press = (name: string) => document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true }));
      items[0]!.focus(); press("ArrowDown");
      assert(document.activeElement === items[1], "Down does not move to the next panel");
      press("End");
      assert(document.activeElement === items.at(-1), "End does not go to the last panel");
      press("ArrowDown");
      assert(document.activeElement === items[0], "Down from the last panel does not wrap");
      items[1]!.click();
      assert(tabs.at(-1) === "browser", "a row did not open its panel");
      await render({ inspectorTab: "launcher", projectId: undefined, project: undefined });
      const files = Array.from(document.querySelectorAll<HTMLButtonElement>(".panel-launcher-row")).find((item) => item.textContent?.includes("Files"))!;
      assert(files.disabled && files.textContent?.includes("Open a project first."), "a panel that cannot open does not say why");
      assert(!files.querySelector("u"), "a panel that cannot open still offers its key");
    },
    "An empty Files panel takes one line": async () => {
      await render({ inspectorTab: "files" });
      const empty = await until(() => query(".panel-empty-file-state"), "files empty state");
      assert(!empty.querySelector("svg, h3") && empty.textContent?.includes("Select a file"), `the empty state says “${empty.textContent}”`);
    },
    "Review leads with the diff and lists a file once": async () => {
      const files = [{ path: "a.ts", code: " M" }, { path: "b.ts", code: "M " }];
      await render({ inspectorTab: "changes", git: { isRepo: true, available: true, branch: "main", branches: ["main"], dirty: true, files } });
      const diff = await until(() => query('[data-review-file="a.ts"]'), "diff");
      const order = [".review-scope-bar", ".review-files-fold", ".review-diff", ".panel-pr-list", ".review-foot"].map((selector) => query(selector));
      const positions = order.filter(Boolean) as HTMLElement[];
      for (let index = 1; index < positions.length; index++) assert(positions[index - 1]!.compareDocumentPosition(positions[index]!) & Node.DOCUMENT_POSITION_FOLLOWING, `block ${index} of Review is out of order`);
      const fold = query<HTMLDetailsElement>(".review-files-fold")!;
      assert(!fold.open && fold.querySelector("summary")?.textContent === "Changed files", `the file list is open or unnamed: ${fold.querySelector("summary")?.textContent}`);
      const stage = diff.querySelector<HTMLButtonElement>('[aria-label="Stage a.ts"]'), discard = diff.querySelector<HTMLButtonElement>('[aria-label="Discard changes to a.ts"]');
      assert(stage && discard, "a diff header lost Stage or Discard");
      stage.click(); discard.click();
      assert(calls.join() === "stage:a.ts,discard:a.ts", `the diff header ran ${calls.join()}`);
      assert(!query('[data-review-file="b.ts"] [aria-label="Stage b.ts"]'), "a fully staged file offers Stage again");
      const foot = query(".review-foot")!;
      assert(foot.querySelector(".review-commit-button") && getComputedStyle(foot).position === "sticky", "the commit form is not pinned at the foot");
    },
    "A paired viewer reads Review without its actions": async () => {
      await render({ inspectorTab: "changes", git: { isRepo: true, available: true, branch: "main", branches: ["main"], dirty: true, files: [{ path: "a.ts", code: " M" }] } }, { isDesktop: false, remoteMode: "read" });
      await until(() => query('[data-review-file="a.ts"]'), "diff");
      assert(!query('[aria-label="Stage a.ts"]') && !query('[aria-label="Discard changes to a.ts"]') && !query(".review-commit-button"), "a viewer was offered a write");
    },
  };
}

async function pullRequestNotes(root: Root) {
  const summary = { number: 7, title: "Change the greeting", url: "https://example.com/pull/7", state: "OPEN", isDraft: false, updatedAt: at, author: "sam" };
  const detail = { ...summary, body: "", additions: 1, deletions: 1, changedFiles: 1, files: [], reviewers: [], labels: [], commits: [], activity: [], checkRuns: [], checks: [],
    diff: "diff --git a/a.ts b/a.ts\n--- a/a.ts\n+++ b/a.ts\n@@ -1 +1 @@\n-old\n+new\n" };
  const sent: string[] = [];
  const posts: PullRequestReviewInput[] = [];
  let asked: ReviewConfirm | undefined, answer: () => Promise<{ detail: string }> = async () => ({ detail: "Approved." });
  const show = async (number = 7, extra: Record<string, unknown> = {}, more: Record<string, unknown> = {}) => {
    root.render(null); await settle();
    const shown = { ...summary, number, url: `https://example.com/pull/${number}` };
    root.render(<ToastProvider><PullRequestDetail {...({ summary: shown, detail: { ...detail, ...shown, headCommit: "a".repeat(40), ...extra }, loading: false, ...more, onBack: () => {}, onRefresh: () => {}, onLoadCommitDiff: async () => "", onOpenBrowser: () => {}, onOpenUrl: () => {}, onSteerAgent: (text: string) => sent.push(text) } as unknown as Parameters<typeof PullRequestDetail>[0])} /></ToastProvider>);
    (await until(() => query<HTMLButtonElement>("#pr-tab-code"), "code tab")).click(); await settle();
    query<HTMLButtonElement>(".pr-floating-review-btn")!.click(); await settle();
  };
  const field = () => query<HTMLTextAreaElement>('[aria-label="Review summary"]')!;
  return {
    "Leaving a pull request keeps its unsent notes": async () => {
      window.testWorkspace = bar();
      await show();
      fill(field() as unknown as HTMLInputElement, "Please rename this"); await settle();
      await show(8);
      assert(field().value === "", "one pull request shows another's notes");
      await show();
      assert(field().value === "Please rename this", "coming back lost the summary");
      button(query(".pr-review-drawer")!, "Add to message")!.click(); await settle();
      assert(sent.length === 1, "the notes were not sent");
      await show();
      assert(field().value === "", "sent notes came back");
    },
    "A review is posted once, only after a yes, and only what was sent is cleared": async () => {
      window.testWorkspace = bar();
      const posting = { confirm: (request: ReviewConfirm) => { asked = request; }, onPostReview: (review: PullRequestReviewInput) => { posts.push(review); return answer(); } };
      const drawer = () => query(".pr-review-drawer")!, post = () => button(drawer(), "Post to GitHub")!;
      await show(9, {}, posting);
      assert(post().disabled, "an empty comment can be posted");
      query<HTMLButtonElement>('[aria-label="Add review note on line 1"]')!.click(); await settle();
      const editor = query<HTMLTextAreaElement>(".diff-line-note textarea")!;
      assert(editor, "the note does not open under its line");
      assert(post().disabled, "a review can go while a note is unfinished");
      fill(editor as unknown as HTMLInputElement, "Say why"); await settle();
      button(query(".diff-line-note")!, "Add note")!.click(); await settle();
      query<HTMLButtonElement>('[data-verdict="request-changes"]')!.click(); await settle();
      post().click(); await settle();
      assert(!posts.length && asked?.title === "Request changes on #9?" && asked.detail.includes("as you, with 1 line note"), `it asked ${asked?.title} ${asked?.detail}`);
      let refuse: (error: Error) => void = () => {};
      answer = () => new Promise((_resolve, reject) => { refuse = reject; });
      asked.onConfirm(); await settle(); asked.onConfirm(); await settle();
      assert(posts.length === 1 && posts[0]!.comments[0]!.lineText === "old" && posts[0]!.comments[0]!.side === "left", `it sent ${JSON.stringify(posts)}`);
      refuse(new Error("New commits arrived since you read this.")); await settle();
      assert(drawer().querySelector('[role="alert"]')?.textContent?.includes("New commits arrived") && drawer().textContent!.includes("Say why"), "a refused review lost its notes or its reason");
      answer = async () => ({ detail: "Changes requested." });
      post().click(); await settle(); asked.onConfirm();
      fill(field() as unknown as HTMLInputElement, "Written meanwhile"); await until(() => !query(".pr-review-drawer"), "posted");
      await show(9, {}, posting);
      assert(field().value === "Written meanwhile" && !drawer().textContent!.includes("Say why"), "the wrong words were cleared");
    },
    "Your own, merged and read-only pull requests offer only what works": async () => {
      window.testWorkspace = bar();
      const posting = { confirm: () => {}, onPostReview: async () => ({ detail: "" }) };
      await show(10, { viewer: { author: true } }, posting);
      assert(!query('[data-verdict="approve"]') && button(query(".pr-review-drawer")!, "Post to GitHub"), "an author can approve, or cannot comment");
      await show(11, { viewer: { author: false, review: { state: "APPROVED", commit: "b".repeat(40) } } }, posting);
      assert(query(".pr-review-drawer")!.textContent!.includes("You approved an earlier version of this."), "an old approval reads as current");
      await show(12, {}, {});
      assert(!button(query(".pr-review-drawer")!, "Post to GitHub") && !query('[role="radiogroup"]'), "a device that cannot post offers a verdict");
    },
  };
}

async function browser(root: Root) {
  return {
    "Reload after a failed load asks for the page that failed": async () => {
      window.testWorkspace = bar({ inspectorTab: "browser" }, { registerBrowserView: async () => {}, browserCapability: async () => ({ state: "ready" }) });
      const start = "http://localhost:3000/", wanted = "http://localhost:4000/app";
      function Fixture() { const [address, setAddress] = useState(start); return <EmbeddedBrowser {...({ address, onAddressChange: setAddress, onOpenExternal: () => {}, localServers: [], serversLoading: false } as unknown as Parameters<typeof EmbeddedBrowser>[0])} />; }
      root.render(<ToastProvider><Fixture /></ToastProvider>);
      const view = await until(() => query("webview"), "page") as HTMLElement & Record<string, unknown>;
      const asked: string[] = [];
      Object.assign(view, { getURL: () => start, getTitle: () => "Start", canGoBack: () => false, canGoForward: () => false,
        loadURL: async (url: string) => { asked.push(url); throw new Error(`ERR_CONNECTION_REFUSED (-102) loading '${url}'`); } });
      const field = query<HTMLInputElement>('input[aria-label*="ddress"]')!;
      fill(field, wanted); await settle();
      field.closest("form")!.requestSubmit(); await settle();
      assert(asked.join() === wanted, `the address bar asked for ${asked.join()}`);
      view.dispatchEvent(Object.assign(new Event("did-fail-load"), { errorCode: -102, errorDescription: "ERR_CONNECTION_REFUSED", validatedURL: wanted, isMainFrame: true })); await settle();
      const alert = query(".browser-error")!;
      assert(alert.textContent?.includes("localhost:4000: nothing is answering there"), `the failure reads “${alert.textContent}”`);
      button(alert, "Reload")!.click(); await settle();
      assert(asked.at(-1) === wanted && asked.length === 2, `Reload asked for ${asked.at(-1)}`);
      assert(query(".browser-error")?.textContent?.includes("nothing is answering there"), "the raw network error replaced the plain sentence");
      Object.assign(view, { loadURL: async (url: string) => { asked.push(url); throw new Error(`ERR_ABORTED (-3) loading '${url}'`); } });
      button(query(".browser-error")!, "Reload")!.click(); await settle();
      assert(!query(".browser-error"), "a load that was replaced shows as a failure");
    },
    "An action's page waits for its server, and a dev server's own certificate can be opened anyway": async () => {
      const allowed: unknown[][] = [], listeners: Array<(payload: unknown) => void> = [];
      window.testWorkspace = bar({ inspectorTab: "browser" }, { registerBrowserView: async () => {}, browserCapability: async () => ({ state: "ready" }), allowBrowserCertificate: async (...call: unknown[]) => { allowed.push(call); return true; },
        on: (name: string, listener: (payload: unknown) => void) => { if (name === "state") listeners.push(listener); return () => { listeners.splice(listeners.indexOf(listener), 1); }; } });
      const start = "http://localhost:4100/";
      let go = (_url: string) => {};
      function Fixture() { const [address, setAddress] = useState(start); go = setAddress; return <EmbeddedBrowser {...({ address, onAddressChange: setAddress, onOpenExternal: () => {}, localServers: [], serversLoading: false } as unknown as Parameters<typeof EmbeddedBrowser>[0])} />; }
      awaitServer(start);
      root.render(null); await settle(); root.render(<ToastProvider><Fixture /><Toasts /></ToastProvider>);
      const view = await until(() => query("webview"), "page") as HTMLElement & Record<string, unknown>;
      const asked: string[] = [];
      let answer = "ERR_CONNECTION_REFUSED (-102)";
      Object.assign(view, { getWebContentsId: () => 7, getURL: () => start, getTitle: () => "Start", canGoBack: () => false, canGoForward: () => false, isLoading: () => false,
        loadURL: async (url: string) => { asked.push(url); if (answer) throw new Error(`${answer} loading '${url}'`); view.dispatchEvent(Object.assign(new Event("did-navigate"), { url })); } });
      const fail = (url: string, code: string) => view.dispatchEvent(Object.assign(new Event("did-fail-load"), { errorCode: -102, errorDescription: code, validatedURL: url, isMainFrame: true }));
      fail(start, "ERR_CONNECTION_REFUSED"); await settle();
      assert(query(".browser-error")?.textContent === "Waiting for the server at localhost:4100…Stop waiting", `it says “${query(".browser-error")?.textContent}”`);
      await until(() => asked.length === 2, "it did not ask again");
      answer = "";
      await until(() => !query(".browser-error"), "it still waits for a server that answered");
      fail(start, "ERR_CONNECTION_REFUSED"); await settle();
      button(query(".browser-error")!, "Stop waiting")!.click(); await settle();
      assert(query('.browser-error[role="alert"]')?.textContent?.includes("nothing is answering there"), "Stop waiting does not say what is wrong");
      const count = asked.length;
      await new Promise((resolve) => setTimeout(resolve, 1_200));
      assert(asked.length === count, "it went on asking");
      // Another page is never waited for.
      go("http://localhost:4200/"); await settle(); fail("http://localhost:4200/", "ERR_CONNECTION_REFUSED"); await settle();
      assert(query('.browser-error[role="alert"]'), "a page no action opened waits too");

      fail("https://example.com/", "ERR_CERT_AUTHORITY_INVALID"); await settle();
      assert(!button(query(".browser-error")!, "Open anyway"), "a site on the internet can be opened anyway");
      fail("https://localhost:4300/", "ERR_CERT_AUTHORITY_INVALID"); await settle();
      button(query(".browser-error")!, "Open anyway")!.click();
      await until(() => asked.at(-1) === "https://localhost:4300/" && !query(".browser-error"), "Open anyway did not load the page");
      assert(allowed.join() === "7,https://localhost:4300/", `main was asked for ${allowed.join()}`);
      for (const listener of [...listeners]) for (let time = 0; time < 2; time++) listener({ command: "browser-permission-refused", webContentsId: 7, name: "use the camera" });
      await until(() => document.body.textContent?.includes("This page asked to use the camera. Pages in this browser cannot."), "a refused camera says nothing");
    },
    "A link for a new tab keeps the page it came from, and a hidden page keeps its place": async () => {
      const listeners: Array<(payload: unknown) => void> = [], control: unknown[][] = [];
      window.testWorkspace = bar({ inspectorTab: "browser" }, { registerBrowserView: async () => {}, browserCapability: async () => ({ state: "ready" }),
        setBrowserControl: async (...call: unknown[]) => { control.push(call); }, on: (name: string, listener: (payload: unknown) => void) => { if (name === "state") listeners.push(listener); return () => { listeners.splice(listeners.indexOf(listener), 1); }; } });
      const start = "http://localhost:3000/";
      function Fixture({ shown }: { shown: boolean }) { const [address, setAddress] = useState(start); return <EmbeddedBrowser {...({ address, shown, onAddressChange: setAddress, onOpenExternal: () => {}, localServers: [], serversLoading: false } as unknown as Parameters<typeof EmbeddedBrowser>[0])} />; }
      root.render(null); await settle();
      root.render(<ToastProvider><Fixture shown /><Toasts /></ToastProvider>);
      const view = await until(() => query("webview"), "page") as HTMLElement & Record<string, unknown>;
      const asked: string[] = [];
      Object.assign(view, { getWebContentsId: () => 7, getURL: () => start, getTitle: () => "Start", canGoBack: () => false, canGoForward: () => false, loadURL: async (url: string) => { asked.push(url); } });
      const tabs = () => Array.from(document.querySelectorAll('[role="tab"]'), (tab) => `${tab.textContent}${tab.getAttribute("aria-selected") === "true" ? "*" : ""}`).join();
      const send = async (payload: unknown) => { for (const listener of [...listeners]) listener(payload); await settle(); };
      await send({ command: "browser-open-tab", webContentsId: 8, url: "http://localhost:3000/other" });
      assert(tabs() === "localhost:3000*", `another page's link opened here: ${tabs()}`);
      await send({ command: "browser-open-tab", webContentsId: 7, url: "http://127.0.0.1:4000/help" });
      assert(tabs() === "localhost:3000,127.0.0.1:4000*" && asked.join() === "http://127.0.0.1:4000/help", `the link gave ${tabs()}`);
      await send({ command: "browser-open-tab", webContentsId: 7, url: "http://127.0.0.1:5000/", background: true });
      assert(tabs() === "localhost:3000,127.0.0.1:4000*,127.0.0.1:5000" && asked.length === 1, `a background link gave ${tabs()}`);
      await send({ command: "browser-download-blocked", webContentsId: 7, name: "report.csv" });
      assert(document.body.textContent?.includes("does not download files"), "a blocked download says nothing");
      // The page has unsaved changes and stays: its tab and address come back, however it was asked to leave.
      const place = () => `${tabs()} ${query<HTMLInputElement>('input[aria-label*="ddress"]')!.value}`;
      view.dispatchEvent(Object.assign(new Event("did-navigate"), { url: "http://127.0.0.1:4000/help", isMainFrame: true })); await settle();
      const kept = place();
      for (const [way, leave] of [
        ["another tab", () => document.querySelectorAll<HTMLElement>('[role="tab"]')[0]!.click()],
        ["closing the tab", () => query<HTMLElement>('[role="tab"][aria-selected="true"]')!.parentElement!.querySelector<HTMLElement>('[aria-label^="Close"]')!.click()],
        ["a new address", () => { const field = query<HTMLInputElement>('input[aria-label*="ddress"]')!; fill(field, "http://localhost:9000/"); field.closest("form")!.requestSubmit(); }],
      ] as const) {
        const loads: number = asked.length;
        leave(); await settle();
        assert(asked.length === loads + 1 && place() !== kept, `${way} asked for nothing`);
        await send({ command: "browser-stayed", webContentsId: 7 });
        assert(place() === kept, `after ${way} the page stayed, but the panel shows ${place()} and not ${kept}`);
      }
      control.length = 0;
      root.render(<ToastProvider><Fixture shown={false} /><Toasts /></ToastProvider>); await settle();
      assert(query("webview") === view, "the page was thrown away while another panel shows");
      assert(control.some(([, allowed]) => allowed === false), "a hidden page can still be controlled by an agent");
    },
  };
}

async function forms(root: Root) {
  return {
    "Clone says where the folder will go and remembers the place": async () => {
      localStorage.removeItem("capsule.cloneDestination");
      let cloned: Values | undefined;
      window.testWorkspace = workspace({ cloneRepository: async (input: Values) => { cloned = input; } }, { pickDirectory: async () => "/srv/code" });
      const show = async () => { root.render(null); await settle(); root.render(<ToastProvider><CloneRepositoryDialog onClose={() => {}} /></ToastProvider>); await settle(); };
      await show();
      const dialog = () => query(".clone-repository-dialog")!;
      const inputs = () => dialog().querySelectorAll<HTMLInputElement>("input");
      button(dialog(), "Browse…")!.click(); await settle();
      assert(!query(".clone-result"), "a folder is promised before there is an address");
      fill(inputs()[0]!, "octo/hello.world"); await settle();
      assert(query(".clone-result")?.textContent === "Creates /srv/code/hello.world", `it says “${query(".clone-result")?.textContent}”`);
      fill(inputs()[1]!, "my app"); await settle();
      assert(query(".clone-result")?.textContent === "Creates /srv/code/my-app", `a typed name says “${query(".clone-result")?.textContent}”`);
      button(dialog(), "Clone and open")!.click();
      await until(() => cloned, "the clone");
      assert(cloned!.parentDirectory === "/srv/code", "the clone went elsewhere");
      await settle(); await show();
      assert(dialog().querySelector(".clone-destination")?.textContent?.includes("/srv/code"), "the last destination was forgotten");
    },
    "Project action rows run or edit, and Delete waits in the editor": async () => {
      const actions = [{ id: "dev", name: "dev", command: "pnpm dev" }, { id: "file:lint", name: "lint", command: "pnpm lint" }];
      let saved: Values[] | undefined, asked: { title: string; onConfirm: () => void } | undefined;
      window.testWorkspace = workspace({ project: { id: "p", name: "Alpha", workingDirectory: "/tmp/alpha", actions }, session: { id: "s" }, settings: {}, runProjectAction: () => {},
        saveProjectActions: async (next: Values[]) => { saved = next; return { saved: true }; }, setConfirm: (value?: typeof asked) => { asked = value; } });
      root.render(null); await settle();
      root.render(<ProjectActionsControl />); await settle();
      query<HTMLButtonElement>('[aria-label="All project actions"]')!.click();
      const menu = await until(() => query(".project-actions-menu"), "the action list");
      assert(!button(menu, "Delete"), "every row still has a Delete");
      assert(!menu.querySelector(".project-action-row button:disabled"), "a shared row shows a disabled control");
      const edits = menu.querySelectorAll<HTMLButtonElement>('[aria-label^="Edit "]');
      assert(edits.length === 1 && edits[0]!.getAttribute("aria-label") === "Edit dev", "one of its own actions cannot be edited, or a shared one can");
      edits[0]!.focus(); edits[0]!.click();
      const dialog = await until(() => query(".project-action-dialog"), "the editor");
      await settle();
      await until(() => document.activeElement === dialog.querySelector("input"), "the editor did not take the keyboard");
      assert(!dialog.textContent?.includes("top bar"), "the editor names a bar that is gone");
      const controls = Array.from(dialog.querySelectorAll<HTMLElement>("button:not(:disabled), input, textarea"));
      controls.at(-1)!.focus();
      controls.at(-1)!.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true }));
      await until(() => document.activeElement === controls[0], "Tab leaves the editor");
      button(dialog, "Delete action…")!.click(); await settle();
      assert(!query(".project-action-dialog") && asked?.title === "Delete “dev”?" && !saved, "Delete did not ask first");
      asked!.onConfirm(); await settle();
      const kept = (saved ?? []) as Values[];
      assert(kept.length === 1 && kept[0]!.id === "file:lint", "confirming did not delete the action");
      button(query(".project-actions-menu")!, "New action…")!.click();
      const fresh = await until(() => query(".project-action-dialog"), "a new action");
      assert(!button(fresh, "Delete action…"), "a new action offers Delete");
      document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })); await settle();
      assert(!query(".project-action-dialog"), "Escape did not close the editor");
    },
  };
}

async function finding(root: Root) {
  return {
    "Content matches are grouped by file with the match marked": async () => {
      const previous = window.capsule, opened: string[] = [], asked: Values[] = [];
      window.capsule = { searchContents: async (_project: string, text: string, _session?: string, options?: Values & { whole?: string[] }) => { asked.push(options!); const matchCase = options?.matchCase; return text === "(((" ? { hits: [], more: {}, tooLarge: 0, cut: false, problem: "That pattern can’t be read: Unterminated group." } : text === "many"
        ? options?.limit === 180 ? { hits: Array.from({ length: 61 }, (_, index) => ({ path: `f${index}.ts`, line: 1, text: "many things" })), more: {}, tooLarge: 0, cut: false } : { hits: Array.from({ length: 60 }, (_, index) => ({ path: `f${index % 30}.ts`, line: index + 1, text: "many things" })), more: {}, tooLarge: 0, cut: true }
        : matchCase ? { hits: [], more: {}, tooLarge: 2, cut: false }
        : { hits: [{ path: "src/a.ts", line: 4, text: "const Total = 1" }, { path: "src/b.ts", line: 9, text: "total + total" }, { path: "src/a.ts", line: 7, text: "return total" }], more: options?.whole?.includes("src/b.ts") ? {} : { "src/b.ts": 6 }, tooLarge: 1, cut: false, ...(options?.whole?.length ? { hits: [{ path: "src/a.ts", line: 4, text: "const Total = 1" }, { path: "src/a.ts", line: 7, text: "return total" }, ...Array.from({ length: 7 }, (_, index) => ({ path: "src/b.ts", line: 9 + index, text: "total + total" }))] } : {}) }; } } as unknown as typeof window.capsule;
      try {
        window.testWorkspace = bar({ contentSearch: true, setContentSearch: () => {}, openFile: (path: string) => { opened.push(path); } });
        root.render(null); await settle(); root.render(<ContentSearch />);
        fill(await until(() => query<HTMLInputElement>('[role="combobox"]'), "the field"), "total");
        await until(() => document.querySelectorAll('[role="option"]').length === 4, "matches");
        const headings = Array.from(document.querySelectorAll(".search-dialog-section"), (node) => node.textContent);
        assert(headings.join() === "src/a.ts,src/b.ts (first 1 of 7)", `the headings are ${headings.join()}`);
        const rows = Array.from(document.querySelectorAll<HTMLButtonElement>('[role="option"]'));
        assert(rows[0]!.querySelector(".search-dialog-copy")!.textContent === "const Total = 1" && rows[0]!.querySelector("mark")?.textContent === "Total", "a row does not lead with its code and mark the match");
        assert(rows[2]!.querySelectorAll("mark").length === 2 && rows[1]!.querySelector(".search-dialog-meta")?.textContent === "7", "a second match or the line number is missing");
        assert(rows[0]!.getAttribute("aria-label") === "src/a.ts, line 4: const Total = 1", `a row is named ${rows[0]!.getAttribute("aria-label")}`);
        assert(query(".palette-hints")!.textContent?.includes("9 matches in 2 files · 1 large file not searched"), "the footer does not count the matches and what was left out");
        // The rest of a file opens in place, and the choice moves to the first of what was added.
        assert(rows[3]!.getAttribute("aria-label") === "Show 6 more matches in src/b.ts", `the file's last row is ${rows[3]!.getAttribute("aria-label")}`);
        rows[3]!.click();
        await until(() => document.querySelectorAll('[role="option"]').length === 9, "every match of the file");
        assert(query('[role="option"][aria-selected="true"]')?.getAttribute("aria-label") === "src/b.ts, line 10: total + total", `the choice moved to ${query('[role="option"][aria-selected="true"]')?.getAttribute("aria-label")}`);
        document.querySelectorAll<HTMLButtonElement>('[role="option"]')[1]!.click(); await settle();
        assert(opened.join() === "src/a.ts:7", `a row opened ${opened.join()}`);
        query<HTMLButtonElement>('[aria-label="Match case"]')!.click();
        await until(() => query(".palette-empty")?.textContent === "No matches. 2 files were too large to search.", "a search that skipped files says so");
        root.render(null); await settle(); root.render(<ContentSearch />);
        fill(await until(() => query<HTMLInputElement>('[role="combobox"]'), "the field"), "many");
        await until(() => query(".palette-hints")?.textContent?.includes("First 60 matches"), "a cut list says so");
        Array.from(document.querySelectorAll<HTMLButtonElement>('[role="option"]')).at(-1)!.click();
        await until(() => query(".palette-hints")?.textContent?.includes("61 matches in 61 files"), "more matches are asked for");
        assert(!Array.from(document.querySelectorAll('[role="option"]')).some((node) => node.textContent?.includes("Show more matches")), "a whole list offers more");
        query<HTMLButtonElement>('[aria-label="Regular expression"]')!.click();
        await until(() => asked.at(-1)?.pattern === true && asked.at(-1)?.limit === 60, "a pattern starts a new, short search");
        fill(query<HTMLInputElement>('[role="combobox"]')!, "(((");
        await until(() => query(".search-dialog-feedback")?.textContent === "That pattern can’t be read: Unterminated group.", "a pattern that cannot be read says why, with nothing to retry");
      } finally { window.capsule = previous; }
    },
    "The file tree is one Tab stop": async () => {
      const noop = () => {};
      const file = (path: string) => ({ name: path.split("/").at(-1)!, path, type: "file" as const });
      const folder = (path: string) => ({ ...file(path), type: "directory" as const });
      const tree = (previewPath?: string) => <FileTreePane listing={[folder("src"), folder("lib"), file("z.ts")]} expanded={new Set(["src"])} childrenByDir={{ src: [file("src/a.ts")] }}
        searchHits={null} fileSearch="" folderRoots={[]} activeRoot="/tmp" previewPath={previewPath} gitFiles={[{ path: "src/a.ts", code: " M" }]} onRefresh={noop} onExpandAll={noop} onCollapseAll={noop}
        onFileSearchChange={noop} onClearSearch={noop} onOpenRoot={noop} onToggleFolder={noop} onPreviewFile={noop} directoryStates={{ "": { loaded: true } as never }} />;
      const stops = () => Array.from(document.querySelectorAll<HTMLElement>('[data-tree-row][tabindex="0"]'), (node) => node.dataset.path);
      root.render(null); await settle(); root.render(tree()); await settle();
      const item = (path: string) => query(`[data-tree-row][data-path="${path}"]`)!;
      assert(query('[role="tree"][aria-label="Files"]') && item("src").getAttribute("role") === "treeitem", "the list is not a tree");
      assert(item("src").getAttribute("aria-level") === "1" && item("src/a.ts").getAttribute("aria-level") === "2", "rows do not say how deep they are");
      assert(stops().join() === "lib", `Tab stops at ${stops().join()}`);
      const search = query<HTMLInputElement>(".panel-tree-search")!;
      search.focus();
      search.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true }));
      await until(() => document.activeElement === item("lib"), "Down from the search field does not enter the list");
      item("lib").dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true })); await settle();
      await until(() => document.activeElement === item("src") && stops().join() === "src", `the Tab stop did not follow: ${stops().join()}`);
      root.render(null); await settle(); root.render(tree("z.ts")); await settle();
      assert(stops().join() === "z.ts" && item("z.ts").getAttribute("aria-selected") === "true", "the open file is not where Tab lands");
      assert(item("src/a.ts").querySelector(".panel-git-badge")?.textContent === "M", "a changed file lost its letter");
      assert(!item("src").querySelector(".panel-git-badge") && item("src").querySelector(".panel-git-dot"), "a folder still borrows a file's letter");
    },
    "Subagents shows what was handed over, turn by turn": async () => {
      let shown = "";
      const run = { id: "r1", sessionId: "open", projectId: "p", agentId: "codex", status: "running", prompt: "Review it", createdAt: at };
      const old = { ...run, id: "r0", status: "completed", prompt: "Earlier" };
      window.testWorkspace = bar({ runs: [run, old], events: [], agents: [], harnesses: [], stoppingRunIds: [], messages: [{ id: "m0", runId: "r0", sessionId: "open", role: "user", content: "Earlier", createdAt: at }], showMessage: (id: string) => { shown = id; }, setView: () => {} }, { listRunEventPage: async () => ({ hasMore: false, events: [{ id: "e", timestamp: at, runId: "r0", sessionId: "open", type: "tool", data: { toolCallId: "c", status: "completed", delegation: { title: "Read the tests", role: "reviewer" } } }] }) });
      root.render(null); await settle(); root.render(<ThreadAgents />); await settle();
      assert(!query('[aria-label="Primary agent"]') && !document.body.textContent?.includes("Delegated tasks"), "the panel repeats the turn, or heads an empty list");
      assert(!query("select") && !query("footer"), "an empty panel offers a turn to pick, or a stray button");
      await until(() => query('[aria-label="Delegated task"]'), "the earlier turn's task, found without being asked");
      const turn = query('.subagent-turn')!;
      assert(turn.querySelector("header")?.textContent?.includes("Earlier"), "a task does not say which turn it belongs to");
      turn.querySelector<HTMLButtonElement>("header button")!.click();
      assert(shown === "m0", "the turn's name does not go to it in the conversation");
    },
  };
}

async function palette(root: Root) {
  const many = Array.from({ length: 12 }, (_, index) => ({ id: `t${index}`, projectId: "p", title: `Thread ${index}`, state: "active", createdAt: at, updatedAt: at }));
  function Fixture({ initial }: { initial: string }) {
    const [text, setText] = useState(initial);
    window.testWorkspace = bar({ palette: true, paletteQuery: text, setPaletteQuery: setText, setPalette: () => { closed++; }, projects: [{ id: "p", name: "Alpha", workingDirectory: "/tmp/alpha" }],
      sessions: [...many, { id: "open", projectId: "p", title: "Open", state: "active", createdAt: at, updatedAt: at }], sessionId: "open", connected: true, commands: { list: { commands: [{ name: "compact", description: "Shorten the conversation" }] } }, draft, setView: () => {},
      setDraft: (value: string | ((current: string) => string)) => { draft = typeof value === "function" ? value(draft) : value; },
      setAsideDraft: () => { kept++; draft = ""; return true; }, setNotice: (value: string) => { notice = value; },
    }, { search: async () => ({ sessions: [], messages: [] }), updateStatus: async () => ({ state: "up-to-date", current: "1.0.0" }) });
    return <ToastProvider><Palette /></ToastProvider>;
  }
  let draft = "Half a thought", notice = "", kept = 0, closed = 0;
  const options = () => Array.from(document.querySelectorAll('[role="option"]'), (node) => node.textContent ?? "");
  return {
    "The palette opens short and still finds everything": async () => {
      root.render(<Fixture initial="" />);
      await until(() => options().length, "palette");
      const names = options(), threads = names.filter((name) => name.startsWith("Thread ")).length;
      assert(threads === 8, `${threads} recent conversations`);
      assert(names.length - threads <= 12, `the palette opens with ${names.length - threads} commands: ${names.join(" | ")}`);
      for (const kept of ["New conversation in Alpha", "New conversation in…", "New temporary conversation", "Go to file", "Search in files", "Open folder", "Open Review", "Show terminal", "Board", "Settings"]) {
        assert(names.some((name) => name.startsWith(kept)), `the opening list lost ${kept}`);
      }
      for (const found of ["Keyboard shortcuts", "Usage", "Hide sidebar", "Switch to Plan mode", "Dark", "Check for updates", "Rename", "Skills"]) {
        fill(query<HTMLInputElement>('[role="combobox"]')!, found);
        await until(() => options().some((name) => name.toLowerCase().includes(found.toLowerCase())), `${found} by typing`);
      }
      fill(query<HTMLInputElement>('[role="combobox"]')!, ">");
      await until(() => options().some((name) => name.startsWith("Usage")), "every command after >");
    },
    "Shift with Home or End selects text, and Escape steps back a page": async () => {
      root.render(null); await settle();
      root.render(<Fixture initial="" />);
      await until(() => options().length, "palette");
      const field = () => query<HTMLInputElement>('[role="combobox"]')!;
      const press = (key: string, shiftKey = false) => { const event = new KeyboardEvent("keydown", { key, shiftKey, bubbles: true, cancelable: true }); field().dispatchEvent(event); return event; };
      const active = () => query('[role="option"][aria-selected="true"]')?.textContent;
      const first = active();
      assert(!press("End", true).defaultPrevented, "Shift+End is taken from the text field"); await settle();
      assert(active() === first, "Shift+End moved the row");
      assert(press("End").defaultPrevented, "End no longer moves the row"); await settle();
      assert(active() !== first, "End did not reach the last row");
      Array.from(document.querySelectorAll<HTMLElement>('[role="option"]')).find((node) => node.textContent?.startsWith("New conversation in…"))!.click();
      await until(() => query('[aria-label="Back"]'), "the nested page");
      assert(query(".palette-hints")!.textContent?.includes("Esc Back") && !query(".palette-hints")!.textContent?.includes("Close"), `the nested page hints ${query(".palette-hints")!.textContent}`);
      press("Escape"); await settle();
      assert(!query('[aria-label="Back"]') && options().some((name) => name.startsWith("Go to file")) && closed === 0, "Escape did not go back one page");
      press("Escape"); await settle();
      assert(Number(closed) === 1, "Escape on the first page did not close the palette");
    },
    "Run command keeps the draft it replaces": async () => {
      const run = async () => {
        root.render(null); await settle();
        root.render(<Fixture initial="compact" />);
        const option = await until(() => Array.from(document.querySelectorAll<HTMLElement>('[role="option"]')).find((node) => node.textContent?.includes("compact")), "the command");
        option.click(); await settle();
      };
      await run();
      assert(draft === "/compact " && kept === 1 && notice.includes("Stash"), `the draft is “${draft}”, kept ${kept} times, notice “${notice}”`);
      draft = ""; notice = "";
      await run();
      assert(draft === "/compact " && kept === 1 && !notice, "an empty composer was stashed");
    },
  };
}

declare global { interface Window { runControlRegressions: () => Promise<string>; } }

window.runControlRegressions = async () => {
  const host = document.getElementById("root")!;
  const failures: string[] = [];
  for (const suite of [rows, updates, panelBar, panel, pullRequestNotes, browser, forms, finding, palette]) {
    const root = createRoot(host);
    try {
      for (const [name, check] of Object.entries(await suite(root))) {
        try { await check(); console.log(`ok: ${name}`); }
        catch (error) { failures.push(`${name}: ${error instanceof Error ? error.message.slice(0, 900) : String(error)}`); }
      }
    } catch (error) { failures.push(`${suite.name}: ${error instanceof Error ? error.stack : String(error)}`); }
    root.unmount();
    await settle();
  }
  if (failures.length) throw new Error(`${failures.length} failed\n${failures.join("\n")}`);
  return "Shell chrome regressions passed";
};
