import { type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { DEFAULT_CAPSULE_SETTINGS, PRESET_HARNESSES, type AgentSignInOptions, type ChannelMessage, type GroupComparison, type HarnessStatus, type PluginView, type RemoteAccessStatus, type Run, type Session, type SharedChannel, type ThemeState } from "@capsule/shared";
import { setDisplayPrefs } from "../lib/display-prefs";
import { ToastProvider } from "../lib/toasts";
import { assert, button, each, fill, pause, settle, until, workspace } from "../testing/control-harness";
import { BackdropCard } from "./appearance/BackdropCard";
import { ApplyToLocalProvider, ApplyToLocalRow } from "./apply/ApplyToLocal";
import { AutomationsSettings } from "./automations/AutomationsSettings";
import { BestOfNProvider } from "./best-of-n/BestOfN";
import { ComparePane } from "./best-of-n/ComparePane";
import { BoardView } from "./board/BoardView";
import { ChannelHarnessAction } from "./channels/ChannelHarnessAction";
import { ChannelMessageActions } from "./channels/ChannelMessageActions";
import { ChannelFeed } from "./channels/ChannelMessages";
import { ChannelRouteControl } from "./channels/ChannelRouteControl";
import { ChannelsView } from "./channels/ChannelsView";
import { CopyButton } from "./conversation/CopyButton";
import { McpServersSettings } from "./customization/McpServersSettings";
import { NewPullRequest } from "./git-writing/NewPullRequest";
import { SignInDialog } from "./harness/SignInDialog";
import { PluginsPanel } from "./plugins/PluginsPanel";
import { ReviewDiff } from "./review/ReviewDiff";
import { RemoteAccessSettings } from "./settings/RemoteAccessSettings";
import { ShareDialog } from "./share/ShareDialog";
import { terminalTheme } from "./terminal/TerminalDock";
import { PullRequestCheckoutDialog } from "./worktree-base/PullRequestCheckoutDialog";

type Values = Record<string, unknown>;
type Render = (node: ReactNode, values?: Values, api?: Values) => Promise<void>;
type Body = (scope: HTMLElement, render: Render) => Promise<void>;

const at = "2026-11-01T00:00:00Z";
const thread = (id: string, extra: Partial<Session> = {}): Session => ({
  id, title: `Work ${id}`, workspaceId: "w", projectId: "p", agentId: "claude", harnessId: "claude", mode: "code", state: "active",
  workspaceMode: "worktree", workingDirectory: `/work/${id}`, createdAt: at, updatedAt: at, ...extra,
});
const project = { id: "p", name: "Project", workingDirectory: "/work" };
const alerts = (scope: ParentNode) => Array.from(scope.querySelectorAll('[role="alert"]'), (node) => node.textContent ?? "").join(" | ");
const post = (id: string, content: string, createdAt: number, extra: Partial<ChannelMessage> = {}): ChannelMessage => ({ id: id.repeat(64), author: "a".repeat(64), content, createdAt, ...extra });

async function withClipboard(value: unknown, body: () => Promise<void>) {
  const own = Object.getOwnPropertyDescriptor(navigator, "clipboard");
  Object.defineProperty(navigator, "clipboard", { configurable: true, value });
  try { await body(); }
  finally { if (own) Object.defineProperty(navigator, "clipboard", own); else delete (navigator as { clipboard?: unknown }).clipboard; }
}

/** Two channels this person has not joined, on a relay that refuses to let them in. */
async function showChannels(scope: HTMLElement, render: Render) {
  const channels: SharedChannel[] = ["one", "two"].map((name) => ({ id: name, name, description: "", joined: false }));
  const messages = { reads: 0 };
  await render(<ChannelsView />, { projects: [project], projectId: "p" }, {
    relayStatus: async () => ({ connected: true, url: "https://relay.example", preferenceScope: "https://relay.example:feature" }),
    listSharedChannels: async () => channels, channelMembers: async () => [], channelMessages: async () => { messages.reads++; return []; },
    listChannelHarnessJobs: async () => [], channelRouteStatus: async () => ({ jobs: [] }), channelAvatar: async () => undefined,
    channelMembership: async () => { throw new Error("The relay did not accept this change."); },
  });
  await until(() => scope.querySelectorAll(".channel-link").length === 2, "No channels");
  return messages;
}

/** The sign-in dialog with its command running, and a way to print in it. */
async function runLogin(render: Render) {
  const handlers = new Map<string, (payload: unknown) => void>();
  const options: AgentSignInOptions = { harnessId: "claude", canSignOut: false, methods: [{ kind: "terminal", id: "token", name: "Paste a token", argv: ["claude", "setup-token"] }] };
  const claude = { ...PRESET_HARNESSES.find((item) => item.id === "claude")!, runtimeRoute: "direct", readiness: "needs_login", loginState: "logged_out" } as unknown as HarnessStatus;
  await render(<SignInDialog harness={claude} onClose={() => {}} />, { refresh: async () => {}, setTerminalOpen: () => {} }, {
    on: (name: string, handler: (payload: unknown) => void) => { handlers.set(name, handler); return () => {}; },
    agentSignInOptions: async () => options, agentLoginTerminalStart: async () => ({ id: "login", argv: [] }),
    terminalInput: async () => {}, terminalReady: async () => true, terminalResize: async () => {}, terminalStop: async () => {}, terminalAcknowledge: async () => {},
  });
  const dialog = await until(() => document.querySelector<HTMLElement>(".sign-in-dialog"), "No dialog");
  const subtitle = () => dialog.querySelector(".dialog-header p")?.textContent ?? "";
  (await until(() => button(dialog, "Continue"), "No method")).click(); await settle();
  assert(subtitle().includes("Nothing runs until you press Run."), `Before Run it says ${subtitle()}`);
  button(dialog, "Run")!.click();
  await until(() => dialog.querySelector(".login-terminal .xterm"), "No terminal");
  return { dialog, subtitle, print: (data: string) => handlers.get("terminalData")!({ id: "login", data }) };
}

const checks: Record<string, Body> = {
  "undo beside another conversation's apply notice": async (scope, render) => {
    const undone: string[] = [];
    const api = {
      worktreeApplyStatus: async (id: string) => ({ available: true, files: 1, ...(id === "b" ? { lastApply: { at, undoRef: "ref-b", conflicts: [] } } : {}) }),
      applyWorktreeToLocal: async () => ({ applied: true, files: ["x.ts"], conflicts: [], undoRef: "ref-a" }),
      undoApplyToLocal: async (id: string, ref: string) => { undone.push(`${id}:${ref}`); return { ok: false, detail: "no" }; },
    };
    const tree = () => <ApplyToLocalProvider><ApplyToLocalRow /></ApplyToLocalProvider>;
    await render(tree(), { session: thread("a") }, api);
    (await until(() => { const item = scope.querySelector<HTMLButtonElement>(".session-details-action"); return item && !item.disabled && item; }, "Apply is not offered")).click();
    await until(() => scope.querySelector(".apply-toast [data-undo]"), "Applying offers no Undo");
    await render(tree(), { session: thread("b") }, api);
    (await until(() => scope.querySelector<HTMLButtonElement>(".apply-local-last button"), "The earlier apply is not shown")).click();
    await until(() => undone.length, "Undo sent nothing");
    assert(undone.join() === "b:ref-b", `Undo sent ${undone.join()}`);
  },
  "a notice's own Undo names the conversation it came from": async (scope, render) => {
    const undone: string[] = [];
    const api = {
      worktreeApplyStatus: async () => ({ available: true, files: 1 }),
      applyWorktreeToLocal: async () => ({ applied: true, files: ["x.ts"], conflicts: [], undoRef: "ref-a" }),
      undoApplyToLocal: async (id: string, ref: string) => { undone.push(`${id}:${ref}`); return { ok: true, files: [] }; },
    };
    const tree = () => <ApplyToLocalProvider><ApplyToLocalRow /></ApplyToLocalProvider>;
    await render(tree(), { session: thread("a") }, api);
    (await until(() => { const item = scope.querySelector<HTMLButtonElement>(".session-details-action"); return item && !item.disabled && item; }, "Apply is not offered")).click();
    await until(() => scope.querySelector(".apply-toast [data-undo]"), "Applying offers no Undo");
    await render(tree(), { session: thread("b") }, api);
    scope.querySelector<HTMLButtonElement>(".apply-toast [data-undo]")!.click();
    await until(() => undone.length, "Undo sent nothing");
    assert(undone.join() === "a:ref-a", `Undo sent ${undone.join()}`);
  },
  "board cards stop loading": async (scope, render) => {
    const sessions = Array.from({ length: 45 }, (_, index) => thread(`s${String(index).padStart(2, "0")}`));
    const runs = sessions.map((session) => ({ id: `run-${session.id}`, sessionId: session.id, projectId: "p", agentId: "claude", status: "completed", prompt: "", createdAt: at, updatedAt: at }) as Run);
    let reads = 0;
    await render(<BoardView />, { sessions, projectRuns: runs, projects: [project], projectId: "p" }, {
      listRunEventPage: async (id: string) => {
        reads++;
        if (id === "run-s00") throw new Error("Unreadable");
        return { events: [{ id: "e", runId: id, timestamp: at, type: "agent.message", message: `Latest from ${id}`, data: { streamKind: "message" } }], hasMore: false };
      },
    });
    await until(() => scope.textContent?.includes("Latest from run-s39"), "The steps never loaded");
    await settle();
    const loading = Array.from(scope.querySelectorAll<HTMLElement>(".board-card"), (card) => card.querySelector(".board-card-step.loading") && card.dataset.card).filter(Boolean);
    assert(reads === 40, `The board read ${reads} runs`);
    assert(!loading.length, `Still loading: ${loading.join()}`);
  },
  "Same file follows an edit that keeps the totals": async (scope, render) => {
    let version = 1;
    const heard = new Set<() => void>();
    const session = thread("a", { groupId: "g" });
    const read = (): GroupComparison => ({
      group: { id: "g", projectId: "p", kind: "best-of-n", prompt: "Fix it", createdAt: at, candidates: [{ sessionId: "a", harnessId: "claude", model: "" }] },
      candidates: [{ sessionId: "a", title: "a", harnessId: "claude", archived: false, worktree: "present", run: { id: "r", status: "running", createdAt: at }, diff: { files: [{ path: "x.ts", added: 1, removed: 1 }], added: 1, removed: 1 } }],
    });
    await render(<BestOfNProvider><ComparePane /></BestOfNProvider>, { sessions: [session], session, projectId: "p" }, {
      on: (name: string, handler: () => void) => { if (name === "run") heard.add(handler); return () => heard.delete(handler); },
      listThreadGroups: async () => [read().group], compareThreadGroup: async () => read(),
      gitScopedDiff: async () => ({ patch: `diff --git a/x.ts b/x.ts\n--- a/x.ts\n+++ b/x.ts\n@@ -1 +1 @@\n-old\n+version ${version}\n` }),
    });
    (await until(() => button(scope, "Same file"), "No comparison")).click();
    await until(() => scope.textContent?.includes("version 1"), "The first patch never showed");
    version = 2;
    for (const handler of heard) handler();
    await until(() => scope.textContent?.includes("version 2"), "The old patch stayed on screen");
  },
  "a channel run's failed check clears, and a refused action stays": async (scope, render) => {
    let reads = 0;
    await render(<ChannelHarnessAction channelId="c" message={post("c", "Look at this", 1)} />, { projects: [project], projectId: "p", harnesses: [{ id: "codex", name: "Codex" }] }, {
      listChannelHarnessJobs: async () => { if (!reads++) throw new Error("Read failed"); return []; },
      runChannelHarness: async () => { throw new Error("Agent refused"); },
    });
    scope.querySelector("button")!.click();
    const dialog = await until(() => document.querySelector<HTMLElement>(".channel-harness-dialog"), "No dialog");
    await until(() => alerts(dialog).includes("Read failed"), "A failed check says nothing");
    await until(() => reads > 1 && !alerts(dialog), "A later check left the old error");
    fill(dialog.querySelectorAll<HTMLSelectElement>("select")[1]!, "codex"); await settle();
    dialog.querySelector("form")!.requestSubmit();
    await until(() => alerts(dialog).includes("Agent refused"), "A refusal says nothing");
    const seen = reads;
    await until(() => reads > seen + 1, "The checks stopped");
    await settle();
    assert(alerts(dialog).includes("Agent refused"), "The next check wiped the refusal");
  },
  "a message's copy error goes with the next action": async (scope, render) => {
    let refuse = true;
    await withClipboard({ writeText: async () => { if (refuse) throw new Error("denied"); } }, async () => {
      await render(<ChannelMessageActions message={post("d", "Copy me", 1)} author="Alex" />, {}, { channelReactions: async () => { throw new Error("Reactions unavailable"); } });
      const copy = scope.querySelector<HTMLButtonElement>('[aria-label="Copy message"]')!;
      copy.click();
      await until(() => alerts(scope).includes("Could not copy"), "A refused copy says nothing");
      refuse = false;
      copy.click(); await settle();
      assert(!alerts(scope), `A copy that worked left ${alerts(scope)}`);
      refuse = true;
      copy.click();
      await until(() => alerts(scope).includes("Could not copy"), "A refused copy says nothing");
      scope.querySelector<HTMLButtonElement>('[aria-label="Reactions"]')!.click();
      await until(() => alerts(scope).includes("Reactions unavailable"), "The copy error hides why reactions failed");
    });
  },
  "the backdrop card follows light and dark": async (scope, render) => {
    const root = document.documentElement;
    const before = root.dataset.surface;
    const view = (scene: string) => ({ scene, fit: "cover", opacity: 1, blur: 0, dim: 0 });
    const themes = { themes: [], selection: {}, light: "l", dark: "d", backdrop: { light: view("dots"), dark: view("night") } } as unknown as ThemeState;
    try {
      root.dataset.surface = "dark";
      await render(<BackdropCard />, { config: { themes } });
      const chosen = () => scope.querySelector('[role="radio"][aria-checked="true"] [data-scene]')?.getAttribute("data-scene");
      assert(chosen() === "night", `Dark shows ${chosen()}`);
      root.dataset.surface = "light"; await settle();
      assert(chosen() === "dots", `Light still shows ${chosen()}`);
    } finally { if (before) root.dataset.surface = before; else delete root.dataset.surface; }
  },
  "a channel agent's failed check clears, and a refused change stays": async (scope, render) => {
    let reads = 0;
    await render(<ChannelRouteControl channelId="c" useHarness={false} change={() => {}} initialize={() => {}} disabled={false} />, { projects: [project], projectId: "p", harnesses: [{ id: "codex", name: "Codex" }] }, {
      channelRouteStatus: async () => { if (!reads++) throw new Error("Identity unavailable"); return { jobs: [] }; },
      configureChannelRoute: async () => { throw new Error("Agent refused"); },
    });
    await until(() => alerts(scope).includes("Identity unavailable"), "A failed check says nothing");
    await until(() => reads > 1 && !alerts(scope), "A later check left the old error");
    button(scope, "Connect an agent")!.click(); await settle();
    const dialog = document.querySelector<HTMLElement>(".channel-route-dialog")!;
    fill(dialog.querySelectorAll<HTMLSelectElement>("select")[1]!, "codex"); await settle();
    dialog.querySelector<HTMLButtonElement>(".primary")!.click();
    await until(() => alerts(dialog).includes("Agent refused"), "A refusal says nothing");
    const seen = reads;
    await until(() => reads > seen + 1, "The checks stopped");
    await settle();
    assert(alerts(dialog).includes("Agent refused"), "The next check wiped the refusal");
  },
  "Alt+Down starts at the first channel": async (scope, render) => {
    await showChannels(scope, render);
    const current = () => scope.querySelector('.channel-link[aria-current="page"]')?.textContent;
    const down = () => window.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", altKey: true, bubbles: true }));
    assert(!current(), `A channel is already open: ${current()}`);
    down();
    await until(() => current()?.startsWith("one"), "Alt+Down did not open the first channel");
    down();
    await until(() => current()?.startsWith("two"), "A second Alt+Down did not open the next one");
  },
  "a refused join stays on screen": async (scope, render) => {
    const messages = await showChannels(scope, render);
    scope.querySelector<HTMLButtonElement>(".channel-link")!.click();
    await until(() => messages.reads, "The channel's messages were not read");
    (await until(() => button(scope, "Join"), "No Join")).click();
    await until(() => alerts(scope).includes("did not accept"), "A refused join says nothing");
    const seen = messages.reads;
    for (let waited = 0; messages.reads === seen && waited < 8000; waited += 100) await pause(100);
    await settle();
    assert(messages.reads > seen, "The messages were not read again");
    assert(alerts(scope).includes("did not accept"), "The next read wiped why the join was refused");
  },
  "a thread's last reply uses the chosen clock": async (scope, render) => {
    const first = post("e", "Question", 1_790_170_000);
    const feed = () => <ChannelFeed messages={[first, post("f", "Answer", 1_790_170_600, { rootId: first.id })]} members={[]} loaded reply={() => {}} />;
    const last = () => scope.querySelector(".channel-replies")?.textContent?.match(/Last reply (.*)$/)?.[1] ?? "";
    try {
      setDisplayPrefs({ timeFormat: "24h" });
      await render(feed());
      assert(last() && !/[ap]m/i.test(last()), `The 24-hour clock shows ${last()}`);
      setDisplayPrefs({ timeFormat: "12h" });
      await render(<div>{feed()}</div>);
      assert(/[ap]m/i.test(last()), `The 12-hour clock shows ${last()}`);
    } finally { setDisplayPrefs({ timeFormat: "system" }); }
  },
  "a pull request from the default branch keeps its form through the move": async (_scope, render) => {
    const git = { available: true, isRepo: true, branch: "main", dirty: false, changed: 0, summary: "", files: [], branches: ["main"], defaultBranch: "main", ahead: 0, behind: 0, ghAvailable: true };
    const calls: string[] = [];
    let form: object | undefined = {};
    let branch = "main";
    let answer: ((ok: boolean) => void) | undefined;
    let show: () => Promise<void> = async () => {};
    const values = () => ({
      git: { ...git, branch, branches: [...new Set(["main", branch])] }, projectId: "p", project, session: { id: "s", title: "Rate limit" },
      settings: { ...DEFAULT_CAPSULE_SETTINGS, branchPrefix: "capsule" }, pullRequestForm: form, setPullRequestForm: (value?: object) => { form = value; void show(); },
      gitCreateBranch: async (name: string) => { calls.push(`branch:${name}`); branch = name; await show(); return true; },
      gitCreatePullRequest: (input: { title: string; body: string }) => { calls.push(`open:${input.title}:${input.body}`); return new Promise<boolean>((resolve) => { answer = resolve; }); },
      gitFailure: () => "GitHub refused it.",
    });
    const api = { pullRequestStart: async () => ({ title: "From commits", body: "- One", draft: false, head: branch, base: "main", bases: ["main"], commits: 1 }) };
    show = () => render(<NewPullRequest />, values(), api);
    await show();
    const dialog = () => document.querySelector<HTMLElement>(".new-pull-request")!;
    const title = () => dialog().querySelector<HTMLInputElement>('input[type="text"]')!;
    const body = () => dialog().querySelector<HTMLTextAreaElement>("textarea")!;
    await until(() => title()?.value === "From commits", "The form never filled in");
    fill(title(), "My title"); await settle();
    fill(body(), "My words"); await settle();
    button(dialog(), "Open pull request")!.click();
    await until(() => answer, "The pull request was never asked for");
    await settle();
    assert(title().value === "My title" && body().value === "My words", `Moving to a new branch replaced the words with ${title().value}`);
    assert(!button(dialog(), "Open pull request") && button(dialog(), "Opening…")?.disabled, "It can be opened again while the first request runs");
    assert(dialog().textContent?.includes("capsule/my-title into main"), `The form does not name the new branch: ${dialog().querySelector(".new-pull-request-way")?.textContent}`);
    answer!(false);
    await until(() => alerts(dialog()).includes("GitHub refused it."), "A refusal after the move says nothing");
    assert(title().value === "My title" && body().value === "My words", "A refusal lost the words");

    // Closed and opened again on the new branch, the words are still there, and trying again makes no second branch.
    button(dialog(), "Cancel")!.click();
    await until(() => !document.querySelector(".new-pull-request"), "Cancel did not close the form");
    form = {}; answer = undefined;
    await show();
    await until(() => title()?.value === "My title" && body().value === "My words", "The words were left behind on the default branch");
    (await until(() => { const item = button(dialog(), "Open pull request"); return item && !item.disabled && item; }, "It cannot be tried again")).click();
    await until(() => answer, "The second try asked for nothing");
    answer!(true);
    await until(() => !form, "Success did not close the form");
    assert(calls.join() === "branch:capsule/my-title,open:My title:My words,open:My title:My words", `It ran ${calls.join()}`);
    branch = "main"; form = {};
    await show();
    await until(() => title()?.value === "From commits", "An opened pull request's words came back");
  },
  "the MCP example copies without the clipboard API": async (scope, render) => {
    const run = document.execCommand;
    let copied = "";
    document.execCommand = (command: string) => { if (command === "copy") copied = (document.activeElement as HTMLTextAreaElement).value; return true; };
    try {
      await withClipboard(undefined, async () => {
        await render(<McpServersSettings />, { config: { mcpServers: [] } }, { isDesktop: false });
        for (const node of Array.from(scope.querySelectorAll("details"))) node.open = true;
        button(scope, "Copy example")!.click(); await settle();
        assert(copied.startsWith('"mcpServers"') && button(scope, "Copied"), `Nothing was copied: ${alerts(scope)}`);
      });
    } finally { document.execCommand = run; }
  },
  "a message copies without the clipboard API": async (scope, render) => {
    const run = document.execCommand;
    const copied: string[] = [];
    document.execCommand = (command: string) => { if (command === "copy") copied.push((document.activeElement as HTMLTextAreaElement).value); return true; };
    try {
      await withClipboard(undefined, async () => {
        await render(<CopyButton text="A reply" />);
        const copy = scope.querySelector<HTMLButtonElement>('[aria-label="Copy message"]')!;
        copy.focus(); copy.click();
        await until(() => scope.querySelector(".copy-action-feedback")?.textContent === "Copied", "A message was not copied");
        assert(copied.join() === "A reply", `Copied ${copied.join()}`);
        assert(document.activeElement === copy, "Copying took the keyboard away from the button");
      });
    } finally { document.execCommand = run; }
  },
  "revoking the link just made takes it off the screen": async (scope, render) => {
    let made = 0;
    let links = [{ id: "old", sessionId: "s", createdAt: at }];
    await withClipboard({ writeText: async () => {} }, async () => {
      await render(<ShareDialog sessionId="s" onClose={() => {}} />, {}, {
        on: () => () => {}, remoteStatus: async () => ({ reach: "loopback", url: "http://127.0.0.1:5000", controlAvailable: true, devices: [] }),
        listShareLinks: async () => links, revokeShareLink: async (id: string) => { links = links.filter((link) => link.id !== id); },
        createShareLink: async () => { const grant = { id: `new-${made += 1}`, sessionId: "s", createdAt: at }; links = [...links, grant]; return { grant, url: `http://127.0.0.1:5000/s/${grant.id}` }; },
      });
      const rows = () => Array.from(scope.querySelectorAll<HTMLButtonElement>(".share-revoke"));
      const url = () => scope.querySelector<HTMLInputElement>(".share-url")?.value;
      (await until(() => button(scope, "Create link"), "No Create link")).click();
      await until(() => rows().length === 2 && url(), "No new link");
      rows()[0]!.click();
      await until(() => rows().length === 1, "The older link was not revoked");
      assert(url()?.endsWith("new-1"), "Revoking another link took the new one away");
      rows()[0]!.click();
      await until(() => rows().length === 0, "The new link was not revoked");
      assert(!url(), `A revoked link is still shown: ${url()}`);
    });
  },
  "a running sign-in no longer says that nothing runs": async (_scope, render) => {
    const { subtitle } = await runLogin(render);
    assert(!subtitle().includes("Nothing runs"), `While it runs it says ${subtitle()}`);
  },
  "the sign-in terminal is readable on a light page": async (_scope, render) => {
    const root = document.documentElement;
    const before = { theme: root.dataset.theme, surface: root.dataset.surface };
    root.dataset.theme = "light"; root.dataset.surface = "light";
    try {
      const { dialog, print } = await runLogin(render);
      print("\x1b[37mplain\x1b[97mbright\x1b[0m");
      const white = await until(() => dialog.querySelector<HTMLElement>(".xterm-fg-7"), "Nothing was printed");
      const bright = dialog.querySelector<HTMLElement>(".xterm-fg-15")!;
      const theme = terminalTheme();
      assert(getComputedStyle(white).color === theme.white && getComputedStyle(bright).color === theme.brightWhite, `White prints as ${getComputedStyle(white).color} and ${getComputedStyle(bright).color}, not ${theme.white} and ${theme.brightWhite}`);
    } finally {
      if (before.theme) root.dataset.theme = before.theme; else delete root.dataset.theme;
      if (before.surface) root.dataset.surface = before.surface; else delete root.dataset.surface;
    }
  },
  "the sign-in terminal uses the chosen code font": async (_scope, render) => {
    const root = document.documentElement;
    const before = root.style.getPropertyValue("--mono");
    root.style.setProperty("--mono", '"Courier New", monospace');
    try {
      const { dialog, print } = await runLogin(render);
      print("plain");
      const font = getComputedStyle(await until(() => dialog.querySelector(".xterm-rows"), "Nothing was printed")).fontFamily;
      assert(font.includes("Courier New"), `The terminal uses ${font}`);
    } finally { root.style.setProperty("--mono", before); }
  },
  "rejecting a whole file says where it goes back to": async (scope, render) => {
    const patch = "diff --git a/app.ts b/app.ts\n--- a/app.ts\n+++ b/app.ts\n@@ -1,3 +1,3 @@\n one\n-two\n+TWO\n three\n@@ -20,3 +20,4 @@\n twenty\n twenty-one\n+inserted\n twenty-two\n";
    let detail: string | undefined;
    const review = (kind: "unstaged" | "uncommitted") => <ToastProvider><ReviewDiff projectId="p" sessionId="s" thread={`reject-${kind}`} selection={{ kind }} ignoreWhitespace={false} onShowAll={() => {}} /></ToastProvider>;
    const values = { git: { files: [] }, reloadGit: async () => {}, gitApplyHunk: async () => {}, setConfirm: (value?: { detail?: string }) => { detail = value?.detail; } };
    for (const kind of ["unstaged", "uncommitted"] as const) {
      await render(<div key={kind}>{review(kind)}</div>, values, { gitScopedDiff: async () => ({ patch }) });
      (await until(() => button(scope, "Reject all"), "No Reject all")).click();
      assert(detail, "Rejecting a whole file did not ask");
      assert(detail.includes("last commit") === (kind === "uncommitted"), `${kind} says: ${detail}`);
    }
  },
  "plugins and automations say when safe mode is the reason": async (scope, render) => {
    await render(<PluginsPanel />, { config: { plugins: [], safeMode: true } });
    for (const label of ["Folder…", "Zip…", "Inspect", "Load folder for development…", "Validate plugin folder…"]) {
      const item = button(scope, label)!;
      assert(item.disabled && /safe mode/i.test(item.title), `In safe mode “${label}” says: ${item.title}`);
    }
    await render(<AutomationsSettings />, { config: { automations: [], safeMode: true } });
    assert(/safe mode/i.test(button(scope, "New automation")!.title), `In safe mode “New automation” says: ${button(scope, "New automation")!.title}`);
    await render(<PluginsPanel />, { config: { plugins: [] } }, { isDesktop: false });
    assert(button(scope, "Folder…")!.title === "Change this on the desktop.", `On a paired device it says: ${button(scope, "Folder…")!.title}`);
  },
  "an emptied secret says that saving removes it": async (scope, render) => {
    const plugin = { name: "one", enabled: true, problems: [], missing: [], root: "/plugins/one", dev: false, mayApprove: false,
      contents: { commands: [], hooks: [], mcpServers: [], themes: [], profiles: [], styles: [], skills: [] },
      userConfig: [{ key: "token", title: "Token", type: "secret", set: true }, { key: "other", title: "Other", type: "secret" }] } as unknown as PluginView;
    await render(<PluginsPanel />, { config: { plugins: [plugin] } });
    const [secret, unset] = Array.from(scope.querySelectorAll<HTMLInputElement>('input[type="password"]'));
    const says = (field: HTMLInputElement) => field.placeholder;
    assert(says(secret!) === "Saved in the Keychain. Type to replace.", `A saved secret says: ${secret!.placeholder}`);
    fill(secret!, "x"); await settle();
    fill(secret!, ""); await settle();
    fill(unset!, "x"); await settle();
    fill(unset!, ""); await settle();
    assert(!button(scope, "Save options")!.disabled, "An emptied secret cannot be saved");
    assert(says(secret!) === "Saving removes the saved one.", `An emptied secret still says: ${secret!.placeholder}`);
    assert(says(unset!) === "Kept in the Keychain", `A secret never saved says: ${unset!.placeholder}`);
  },
  "a pairing link counts as used only once a device pairs": async (scope, render) => {
    const link = "http://127.0.0.1:5000/#pair=test";
    const base: RemoteAccessStatus = { reach: "loopback", url: "http://127.0.0.1:5000", controlAvailable: true, devices: [] };
    let status = base;
    const heard = new Set<(event: unknown) => void>();
    const api = {
      on: (_name: string, handler: (event: unknown) => void) => { heard.add(handler); return () => { heard.delete(handler); }; },
      remoteStatus: async () => status, terminalCommandStatus: async () => ({}), listShareLinks: async () => [], threadPresence: async () => [],
      remotePair: async () => { status = { ...base, pairingUrl: link, pairingExpiresAt: Date.now() + 300_000 }; return link; },
    };
    const announce = async () => { for (const handler of heard) handler({ command: "remote-updated" }); await settle(); };
    await withClipboard({ writeText: async () => {} }, async () => {
      await render(<RemoteAccessSettings settings={{ ...DEFAULT_CAPSULE_SETTINGS, remoteAccess: "loopback" }} patch={async () => {}} />, {}, api);
      const make = async () => { (await until(() => button(scope, "Create link"), "No Create link")).click(); await until(() => scope.textContent?.includes(link), "No link"); };
      await make();
      // The listener starts again on a new address: the link is gone and nobody paired.
      const phone = { id: "phone", label: "Pixel", transport: "phone" as const, scopes: ["read"], createdAt: Date.now() + 1000, lastSeenAt: Date.now(), expiresAt: Date.now() + 86_400_000 };
      status = { ...base, devices: [phone] };
      await announce();
      await until(() => !scope.textContent?.includes(link), "The link stayed on screen");
      assert(!scope.textContent?.includes("has been used"), "A cancelled link is reported as used");
      assert(scope.textContent?.includes("That link no longer works. Create another to pair a device."), "Nothing says the link stopped working");
      await make();
      status = { ...base, devices: [phone, { ...phone, id: "browser", label: "Safari", transport: "browser" as const, createdAt: Date.now() }] };
      await announce();
      await until(() => scope.textContent?.includes("That link has been used. The device is under Paired devices below."), "A used link is not reported");
    });
  },
  "the shortcuts sheet has room for four keys": async (scope, render) => {
    await render(<div className="dialog shortcuts-sheet">x</div>);
    const sheet = scope.querySelector<HTMLElement>(".shortcuts-sheet")!;
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
    const wide = Math.min(46 * rem, innerWidth - 2 * rem);
    assert(Math.abs(sheet.offsetWidth - wide) < 1, `The shortcuts sheet is ${sheet.offsetWidth}px wide, not ${wide}px`);
  },
  "the pull request checkout dialog keeps its spacing": async (_scope, render) => {
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
    await render(<ToastProvider><PullRequestCheckoutDialog pullRequest={{ number: 4, title: "Rate limit", url: "" } as never} onClose={() => {}} /></ToastProvider>);
    const title = getComputedStyle(await until(() => document.querySelector("p.pr-checkout-title"), "No checkout dialog"));
    const note = getComputedStyle(document.querySelector("p.pr-checkout-note")!);
    assert(parseFloat(title.marginBottom) === rem, `The title has ${title.marginBottom} under it`);
    assert(parseFloat(note.marginTop) > 0 && parseFloat(note.fontSize) < parseFloat(title.fontSize), `The note has ${note.marginTop} above it, at ${note.fontSize}`);
  },
};

window.runControlRegressions = async () => {
  const host = document.getElementById("root")!;
  Object.assign(window, { capsule: { homeDir: "/home/me" } });
  const failures: string[] = [];
  await each(Object.entries(checks).map(([name, body]) => [name, async () => {
    const scope = document.createElement("div");
    host.append(scope);
    const root = createRoot(scope);
    let version = 0;
    try {
      await body(scope, async (node, values, api) => {
        window.testWorkspace = workspace(values, api);
        // A new element each time, so a changed workspace is read again.
        root.render(<div data-version={version += 1}>{node}</div>);
        await settle();
      });
    } finally { root.unmount(); scope.remove(); await settle(); }
  }]), failures);
  if (failures.length) throw new Error(failures.join("\n\n"));
  return "Feature regressions passed";
};
