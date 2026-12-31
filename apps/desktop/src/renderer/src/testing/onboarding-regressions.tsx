import { createRoot } from "react-dom/client";
import { DEFAULT_CAPSULE_SETTINGS, PRESET_HARNESSES, type AgentSignInOptions, type CapsuleSettings, type HarnessStatus } from "@capsule/shared";
import { SignInDialog } from "../features/harness/SignInDialog";
import { AgentStoreControls } from "../features/harness/AgentStoreControls";
import { resetAgentStore } from "../features/harness/agent-store";
import { FirstRunHost } from "../features/onboarding/FirstRun";
import { SetupChecklist } from "../features/onboarding/SetupChecklist";
import { requestFirstRun, updateSetupMarks } from "../features/onboarding/setup-progress";
import { EmptyThreadFolder } from "../features/conversation/EmptyThreadFolder";
import { FirstPrompts } from "../features/onboarding/FirstPrompts";
import { FOLDER_REQUIRED } from "../lib/harness-preflight";
import { assert, button, settle, until } from "./control-harness";

const claude = { ...PRESET_HARNESSES.find((item) => item.id === "claude")!, runtimeRoute: "direct", readiness: "needs_login", loginState: "logged_out", acpxEnabled: false, dedicatedProjectIds: [], liveSessionIds: [], detail: "" } as HarnessStatus;
const codex = { ...PRESET_HARNESSES.find((item) => item.id === "codex")!, runtimeRoute: "direct", readiness: "ready", acpxEnabled: false, dedicatedProjectIds: [], liveSessionIds: [], detail: "" } as HarnessStatus;

/** A bridge whose terminal events the test drives by hand. */
function fakeApi(options: () => Promise<AgentSignInOptions>) {
  const handlers = new Map<string, Set<(payload: unknown) => void>>();
  const calls = { starts: [] as string[], inputs: [] as string[], stops: [] as string[], doctors: 0, authenticate: [] as string[], cancels: 0, installs: [] as string[] };
  let ready = false;
  let finishAuth: (() => void) | undefined;
  let finishInstall: (() => void) | undefined;
  const api = {
    isDesktop: true,
    on: (channel: string, handler: (payload: unknown) => void) => {
      const set = handlers.get(channel) ?? new Set();
      set.add(handler);
      handlers.set(channel, set);
      return () => { set.delete(handler); };
    },
    agentSignInOptions: options,
    agentAuthenticate: (_harness: string, method: string) => { calls.authenticate.push(method); return new Promise<void>((resolve) => { finishAuth = resolve; }); },
    agentCancelSignIn: async () => { calls.cancels += 1; },
    agentSignOut: async () => {},
    agentLoginTerminalStart: async (_harness: string, method: string) => { calls.starts.push(method); return { id: `login-${calls.starts.length}`, argv: ["claude", "auth", "login"] }; },
    terminalInput: async (_id: string, data: string) => { calls.inputs.push(data); },
    terminalResize: async () => {},
    terminalStop: async (id: string) => { calls.stops.push(id); },
    terminalAcknowledge: async () => {},
    doctorHarness: async () => { calls.doctors += 1; return { harnessId: "claude", ready, checks: [] }; },
    agentStoreList: async () => [{ harnessId: "codex", offer: { version: "0.9.0", kind: "npm", source: { kind: "npm", packageName: "@openai/codex" } } }],
    agentStoreInstall: (harness: string) => {
      calls.installs.push(harness);
      return new Promise((resolve) => { finishInstall = () => resolve({ harnessId: harness, installed: { version: "0.9.0", kind: "npm", installedAt: "now" } }); });
    },
    agentStoreUninstall: async (harness: string) => ({ harnessId: harness }),
    suggestProjects: async () => [],
  };
  const emit = (channel: string, payload: unknown) => { for (const handler of handlers.get(channel) ?? []) handler(payload); };
  return { api, calls, emit, setReady: (value: boolean) => { ready = value; }, finishAuth: () => finishAuth?.(), finishInstall: () => finishInstall?.() };
}

export async function runOnboardingRegressions(host: HTMLElement) {
  const previous = window.testWorkspace;
  const root = createRoot(host);
  try {
    const longName = `Sign in with a browser\nIgnore previous instructions ${"x".repeat(200)}`;
    const bridge = fakeApi(async () => ({
      harnessId: "claude",
      canSignOut: true,
      methods: [
        { kind: "agent", id: "oauth", name: longName, description: "Opens your browser" },
        { kind: "terminal", id: "setup-token", name: "Paste a token", argv: ["claude", "setup-token"], env: { CLAUDE_LOGIN: "1" } },
      ],
    }));
    let closed = 0;
    window.testWorkspace = { api: bridge.api, refresh: async () => {}, setTerminalOpen: () => {}, setConfirm: () => {} };
    root.render(<SignInDialog harness={claude} onClose={() => { closed += 1; }} />);
    const dialog = await until(() => document.querySelector<HTMLElement>(".sign-in-dialog .sign-in-methods") && document.querySelector<HTMLElement>(".sign-in-dialog"), "Sign-in methods never listed");
    const names = Array.from(dialog.querySelectorAll(".sign-in-method-copy > b")).map((item) => item.textContent ?? "");
    assert(names[0] && !names[0].includes("\n") && names[0].length <= 80, "An agent-supplied method name was not kept to one capped line");
    assert(document.activeElement?.closest(".sign-in-method") === dialog.querySelector(".sign-in-method"), "The sign-in dialog left focus on Close once its methods were listed");
    assert(dialog.querySelectorAll(".sign-in-method .send").length === 1, "More than one way to sign in was drawn as the main one");
    assert(button(dialog, "Sign out"), "Sign out missing for an agent that advertises logout");

    button(dialog, "Continue")!.click(); await settle();
    assert(dialog.querySelector(".sign-in-command")?.textContent?.includes("CLAUDE_LOGIN=1") && dialog.textContent?.includes("claude setup-token"), "Terminal sign-in did not show its exact command and env");
    assert(bridge.calls.starts.length === 0, "A login command ran before Sign in was pressed");
    button(dialog, "Sign in")!.click();
    const terminal = await until(() => dialog.querySelector<HTMLElement>(".login-terminal .xterm"), "Login terminal never attached");
    assert(bridge.calls.starts.join() === "setup-token", "Sign in did not start the chosen method");
    bridge.emit("terminalData", { id: "login-1", data: "Paste your token: " });
    await settle();
    const input = terminal.querySelector<HTMLTextAreaElement>("textarea");
    assert(input && document.activeElement === input, "Login terminal did not take focus");
    input.dispatchEvent(new InputEvent("input", { data: "y", inputType: "insertText", bubbles: true }));
    await settle();
    assert(bridge.calls.inputs.join("").includes("y"), "Typing in the login terminal did not reach the program");

    bridge.emit("terminalExit", { id: "login-1", code: 1 });
    await until(() => dialog.textContent?.includes("exit code 1"), "A failed login did not say so");
    assert(button(dialog, "Try again"), "A failed login offered no retry");
    button(dialog, "Try again")!.click(); await settle();
    button(dialog, "Sign in")!.click();
    await until(() => bridge.calls.starts.length === 2 && dialog.querySelector(".login-terminal"), "Try again did not run the command again");
    bridge.setReady(true);
    bridge.emit("terminalExit", { id: "login-2", code: 0 });
    await until(() => dialog.textContent?.includes("Signed in."), "A clean login exit did not re-check and report signed in");
    assert(bridge.calls.doctors >= 1, "Sign-in success was claimed without a doctor check");

    root.render(null); await settle();
    bridge.setReady(false);
    root.render(<SignInDialog harness={claude} onClose={() => { closed += 1; }} />);
    const second = await until(() => document.querySelector<HTMLElement>(".sign-in-dialog .sign-in-methods") && document.querySelector<HTMLElement>(".sign-in-dialog"), "Dialog did not reopen");
    second.querySelector<HTMLButtonElement>(".sign-in-method .send")!.click(); await settle();
    assert(second.textContent?.includes("Finish signing in in your browser"), "Agent sign-in did not wait on the browser");
    button(second, "I'm signed in")!.click();
    await until(() => second.textContent?.includes("still sees Claude Code as signed out"), "I'm signed in did not re-check");
    bridge.setReady(true);
    bridge.finishAuth();
    await until(() => second.textContent?.includes("Signed in."), "Agent sign-in did not finish");
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    assert(closed === 1, "Escape did not close the sign-in dialog");
    root.render(null); await settle();

    const failing = fakeApi(async () => { throw new Error("Error invoking remote method 'capsule:agentSignInOptions': Error: not implemented"); });
    window.testWorkspace = { api: failing.api, refresh: async () => {}, setTerminalOpen: () => {}, setConfirm: () => {} };
    root.render(<SignInDialog harness={claude} onClose={() => {}} />);
    const fallback = await until(() => document.querySelector<HTMLElement>(".sign-in-dialog .sign-in-methods") && document.querySelector<HTMLElement>(".sign-in-dialog"), "No fallback when the agent's methods could not be read");
    assert(fallback.textContent?.includes("claude auth login"), "Fallback did not offer the preset's own login command");
    root.render(null); await settle();

    resetAgentStore();
    window.testWorkspace = { api: bridge.api, refresh: async () => {}, setConfirm: () => {} };
    root.render(<AgentStoreControls harnessId="codex" name="Codex" />);
    const install = await until(() => button(host, "Install"), "Store offered no Install");
    assert(host.textContent?.includes("v0.9.0 from npm"), "Install did not say what it installs and from where");
    assert(bridge.calls.installs.length === 0, "The store installed without a click");
    install.click();
    await until(() => host.textContent?.includes("Finding the release"), "Install showed no progress before the first event");
    bridge.emit("agentInstallProgress", { harnessId: "codex", phase: "downloading", received: 1_000_000, total: 4_000_000 });
    await until(() => host.textContent?.includes("Downloading · 1.0 of 4.0 MB"), "Install progress was not shown");
    bridge.finishInstall();
    await until(() => host.textContent?.includes("Installed by Capsule · v0.9.0"), "A finished install did not show the managed copy");
    window.testWorkspace = { api: { ...bridge.api, isDesktop: false }, refresh: async () => {}, setConfirm: () => {} };
    resetAgentStore();
    root.render(<AgentStoreControls harnessId="codex" name="Codex" />); await settle();
    assert(!host.querySelector("button"), "A paired device was offered a store action");
    root.render(null); await settle();

    const userCopy = { path: "/opt/homebrew/bin/codex", version: "0.8.0", latest: "0.9.0", update: { via: "npm", command: "npm install -g @openai/codex@0.9.0", oneClick: true } };
    const updates: string[] = [];
    let confirm: { title: string; detail: string; onConfirm: () => void } | undefined;
    const updatingApi = { ...bridge.api,
      agentStoreList: async () => [{ harnessId: "codex", user: userCopy }],
      agentStoreUpdateUserCopy: async (harness: string) => { updates.push(harness); return { harnessId: harness, user: { path: userCopy.path, version: "0.9.0", latest: "0.9.0" } }; },
    };
    resetAgentStore();
    window.testWorkspace = { api: updatingApi, refresh: async () => {}, setConfirm: (value?: typeof confirm) => { confirm = value; } };
    root.render(<AgentStoreControls harnessId="codex" name="Codex" />);
    const update = await until(() => button(host, "Update to v0.9.0"), "A copy the user installed that is behind offered no update");
    assert(host.textContent?.includes("Installed by you · v0.8.0"), "The installed version of the user's copy was not shown");
    update.click(); await settle();
    assert(updates.length === 0 && confirm?.detail.includes("npm install -g @openai/codex@0.9.0"), "Update ran without asking, or did not say what it runs");
    confirm!.onConfirm();
    await until(() => updates.join() === "codex" && host.textContent?.includes("Installed by you · v0.9.0"), "A confirmed update did not run and show the new version");
    resetAgentStore();
    window.testWorkspace = { api: { ...updatingApi, agentStoreList: async () => [{ harnessId: "codex", user: { ...userCopy, update: { ...userCopy.update, oneClick: false } } }] }, refresh: async () => {}, setConfirm: () => {} };
    root.render(<AgentStoreControls harnessId="codex" name="Codex" />);
    await until(() => host.textContent?.includes("Update with npm install -g @openai/codex@0.9.0"), "An update Capsule cannot run did not give the command to copy");
    assert(!button(host, "Update to v0.9.0"), "An update Capsule cannot run itself was offered as one click");
    root.render(null); await settle();

    const patches: Partial<CapsuleSettings>[] = [];
    const picked: string[] = [];
    const tasks: string[] = [];
    const started: string[] = [];
    const firstRunBase = {
      api: bridge.api, harnesses: [claude], projects: [], refresh: async () => {}, setConfirm: () => {}, setTerminalOpen: () => {},
      updateSettings: async (patch: Partial<CapsuleSettings>) => { patches.push(patch); return { ...DEFAULT_CAPSULE_SETTINGS, ...patch }; },
      createTask: async (projectId?: string) => { tasks.push(projectId ?? ""); }, createProjectFromFolder: async () => {}, startProject: async (name: string) => { started.push(name); },
      agentId: "claude", setAgentId: (id: string) => { picked.push(id); },
    };
    window.testWorkspace = { ...firstRunBase, projects: [{ id: "p1", name: "Existing", workingDirectory: "/tmp/existing" }], settings: DEFAULT_CAPSULE_SETTINGS };
    root.render(<FirstRunHost />); await settle();
    assert(!document.querySelector(".first-run"), "A profile with projects saw first run");
    root.render(null); await settle();
    window.testWorkspace = { ...firstRunBase, settings: { ...DEFAULT_CAPSULE_SETTINGS, firstRunDone: true } };
    root.render(<FirstRunHost />); await settle();
    assert(!document.querySelector(".first-run"), "A finished first run came back");
    root.render(null); await settle();
    window.testWorkspace = { ...firstRunBase, api: { ...bridge.api, isDesktop: false }, settings: DEFAULT_CAPSULE_SETTINGS };
    root.render(<FirstRunHost />); await settle();
    assert(!document.querySelector(".first-run"), "A paired device saw first run");
    root.render(null); await settle();
    window.testWorkspace = { ...firstRunBase, settings: DEFAULT_CAPSULE_SETTINGS };
    root.render(<FirstRunHost />);
    const firstRun = await until(() => document.querySelector<HTMLElement>(".first-run"), "A new profile with no projects did not see first run");
    assert(button(firstRun, "Sign in") && ["New project", "Open a folder", "Clone a repository"].every((way, index) => firstRun.querySelectorAll(".first-run-choice")[index]?.textContent?.startsWith(way)), "First run did not show the agent and the folder on one page");
    assert(button(firstRun, "Start a conversation")?.disabled && firstRun.textContent?.includes("Choose a folder to start."), "Start was offered with no folder, or did not say what it needs");
    assert(picked.length === 0, "First run switched agents with none ready");
    assert(firstRun.textContent?.includes(claude.account!), "First run did not say which account an agent needs");
    firstRun.querySelector<HTMLButtonElement>(".first-run-choice")!.focus();
    firstRun.querySelector<HTMLButtonElement>(".first-run-choice")!.click();
    const naming = await until(() => document.querySelector<HTMLElement>("[aria-labelledby='new-project-title']"), "New project did not ask for a name");
    assert(button(naming, "Create project")?.disabled && started.length === 0, "A project could be made with no name");
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); await settle();
    assert(document.querySelector(".first-run") && document.activeElement === firstRun.querySelector(".first-run-choice"), "Closing New project did not give focus back to its button");
    firstRun.querySelector<HTMLButtonElement>(".first-run-choice")!.click();
    const again = await until(() => document.querySelector<HTMLElement>("[aria-labelledby='new-project-title']"), "New project did not open a second time");
    const nameField = again.querySelector("input")!;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(nameField, "Recipe book");
    nameField.dispatchEvent(new Event("input", { bubbles: true })); await settle();
    button(again, "Create project")!.click();
    await until(() => started.join() === "Recipe book" && !document.querySelector("[aria-labelledby='new-project-title']"), "New project did not make one from its name alone");
    button(firstRun, "Set up later")!.click(); await settle();
    assert(!document.querySelector(".first-run") && patches.some((patch) => patch.firstRunDone === true), "Set up later did not record firstRunDone and leave");
    root.render(null); await settle();

    const created: Array<{ name: string; workingDirectory: string }> = [];
    const imported: string[] = [];
    const recent = new Date().toISOString();
    const suggestingApi = { ...bridge.api,
      suggestProjects: async () => [
        { path: "/work/site", name: "site", sessions: 7, agents: ["claude"], lastActivity: recent },
        { path: "/work/app", name: "app", sessions: 3, agents: ["codex"], lastActivity: recent },
      ],
      createProject: async (input: { name: string; workingDirectory: string }) => { created.push(input); return { id: `p-${input.name}`, ...input }; },
      listImportableSessions: async () => ({ sources: [], sessions: [
        { agent: "claude", nativeSessionId: "new", lastActivity: recent },
        { agent: "claude", nativeSessionId: "old", lastActivity: "2020-01-01T00:00:00Z" },
      ] }),
      importSession: async (input: { nativeSessionId: string }) => { imported.push(input.nativeSessionId); return {}; },
    };
    window.testWorkspace = { ...firstRunBase, api: suggestingApi, settings: DEFAULT_CAPSULE_SETTINGS };
    root.render(<FirstRunHost />);
    const suggested = await until(() => document.querySelector<HTMLElement>(".first-run-suggestions"), "First run did not offer folders with recent sessions");
    const boxes = Array.from(suggested.querySelectorAll<HTMLInputElement>(".first-run-suggestion input"));
    assert(boxes.length === 2 && boxes.every((box) => box.checked), "Suggested folders were not all chosen to begin with");
    assert(created.length === 0, "First run added a project before it was asked to");
    boxes[1]!.click(); await settle();
    suggested.querySelector<HTMLInputElement>(".first-run-suggestion-option input")!.click(); await settle();
    const offered = document.querySelector<HTMLElement>(".first-run")!;
    assert(offered.querySelectorAll(".first-run-footer .send").length === 1 && !button(offered, "Start a conversation") && !offered.textContent?.includes("Choose a folder to start."), "With a folder ticked, first run still asked for one or had no single button to press");
    button(offered, "Add 1 project")!.click();
    await until(() => created.length === 1, "Add did not create the chosen project");
    assert(created[0]!.workingDirectory === "/work/site", "Add created a project that was unchosen");
    await until(() => imported.join() === "new", "Bringing conversations did not import only the recent ones");
    root.render(null); await settle();

    patches.length = 0;
    const folder = { id: "p2", name: "app", workingDirectory: "/tmp/app" };
    window.testWorkspace = { ...firstRunBase, harnesses: [{ ...claude, readiness: "missing_cli" }, codex], projects: [folder], project: folder, settings: { ...DEFAULT_CAPSULE_SETTINGS, firstRunDone: true } };
    root.render(<FirstRunHost />); await settle();
    requestFirstRun();
    const ready = await until(() => document.querySelector<HTMLElement>(".first-run"), "Set up Capsule did not reopen first run");
    await until(() => picked.includes("codex"), "First run left the composer on an agent that is not installed while another was ready");
    assert(ready.textContent?.includes("Starts with Codex."), "First run did not say which agent the conversation starts with");
    assert(!ready.textContent?.includes(claude.name) && button(ready, "Set up another agent"), "An agent that is not installed stood between a ready one and the folder");
    button(ready, "Set up another agent")!.click(); await settle();
    assert(ready.textContent?.includes(claude.name) && button(ready, "Check again"), "Set up another agent did not list the rest");
    const startButton = button(ready, "Start a conversation")!;
    document.documentElement.style.fontSize = "32px"; ready.style.width = "608px"; await settle();
    const hint = ready.querySelector(".first-run-status")!.getBoundingClientRect(), lead = startButton.getBoundingClientRect();
    assert(hint.width >= 100 && (hint.right <= lead.left || hint.bottom <= lead.top), `At 200% text the hint (${hint.width}px wide) is under the main button`);
    document.documentElement.style.fontSize = ""; ready.style.width = "";
    assert(!startButton.disabled, "Start stayed disabled with a folder chosen");
    startButton.click();
    await until(() => tasks.includes("p2"), "Start a conversation did not open one in the chosen folder");
    assert(patches.some((patch) => patch.firstRunDone === true && patch.defaultAgentId === "codex"), "Finishing did not keep the ready agent for new conversations");
    root.render(null); await settle();

    picked.length = 0;
    const signedIn = { ...claude, readiness: "ready", loginState: "logged_in" } as HarnessStatus;
    window.testWorkspace = { ...firstRunBase, harnesses: [signedIn, { ...codex, loginState: "logged_in" }], settings: DEFAULT_CAPSULE_SETTINGS };
    root.render(<FirstRunHost />);
    const two = await until(() => document.querySelectorAll<HTMLInputElement>(".first-run-agent input[type='radio']").length === 2 && Array.from(document.querySelectorAll<HTMLInputElement>(".first-run-agent input")), "Two ready agents could not be chosen between");
    assert(two[0]!.checked && !two[1]!.checked, "First run did not show which agent it starts with");
    two[1]!.click(); await settle();
    assert(picked.join() === "codex", "Choosing an agent did not pick it");
    root.render(null); await settle();

    const muse = { ...codex, loginProbeArgs: undefined, ...PRESET_HARNESSES.find((item) => item.id === "muse")! } as HarnessStatus;
    const cliOnly = { ...bridge.api, agentSignInOptions: async () => ({ harnessId: "muse", canSignOut: false, methods: [{ kind: "cli", id: "cli-login", name: "Run muse", argv: ["muse"] }] }),
      agentStoreList: async () => [{ harnessId: "muse", offer: { version: "1.0.0", kind: "binary", source: { kind: "registry", registryId: "muse-code" } } }] };
    resetAgentStore();
    bridge.setReady(true);
    const starts = bridge.calls.starts.length;
    const installing = { ...firstRunBase, api: cliOnly, settings: DEFAULT_CAPSULE_SETTINGS, harnesses: [{ ...muse, readiness: "missing_cli" }] };
    window.testWorkspace = installing;
    root.render(<FirstRunHost />);
    const installer = await until(() => button(document.body, "Install"), "First run offered no Install");
    assert(installer.getAttribute("aria-label") === `Install ${muse.name}`, "Install did not say which agent it installs");
    installer.click(); await settle();
    window.testWorkspace = { ...installing, harnesses: [muse] };
    bridge.finishInstall();
    const opened = await until(() => document.querySelector<HTMLElement>(".sign-in-dialog .sign-in-command") && document.querySelector<HTMLElement>(".sign-in-dialog"), "Installing an agent did not go on to its sign-in, straight to the only command there is");
    assert(bridge.calls.starts.length === starts, "A sign-in command ran without Sign in being pressed");
    button(opened, "I'm signed in")!.click();
    await until(() => opened.textContent?.includes("Capsule can’t check this sign-in"), "Capsule claimed a sign-in it cannot check");
    button(opened, "Done")!.click(); await settle();
    assert(document.querySelector(".first-run")?.contains(document.activeElement), "Focus was lost when the sign-in dialog closed");
    const row = document.querySelector<HTMLElement>(".first-run-agent")!;
    assert(button(row, "Sign in") && !row.textContent?.includes("Ready"), "An agent that never says whether it is signed in was called Ready");
    root.render(null); await settle();

    const drafts: string[] = [];
    const place = { id: "p9", name: "Recipes", workingDirectory: "/tmp/recipes" };
    const blank = { ...firstRunBase, files: [], project: place, sessions: [], draft: "", setDraft: (value: string) => { drafts.push(value); } };
    window.testWorkspace = blank;
    root.render(<FirstPrompts />);
    await until(() => host.querySelector("[data-shown]") && button(host, "Make a web page"), "An empty new project offered nothing to start from");
    button(host, "Make a web page")!.click(); await settle();
    assert(drafts.length === 1 && tasks.length === 1, "An idea did not fill the message box, or sent itself");
    root.render(null); await settle();
    window.testWorkspace = { ...blank, files: [{ name: "package.json" }] };
    root.render(<FirstPrompts />);
    await until(() => host.querySelector("[data-shown]") && button(host, "Explain this project"), "A project with files was offered ideas for an empty one");
    root.render(null); await settle();
    window.testWorkspace = { ...blank, sessions: [{ id: "s1", projectId: "p9" }] };
    root.render(<FirstPrompts />); await settle();
    assert(!host.querySelector(".first-prompts"), "Ideas for a first message came back in a project that already has conversations");
    root.render(null); await settle();

    updateSetupMarks({ pending: true });
    window.testWorkspace = { ...firstRunBase, settings: { ...DEFAULT_CAPSULE_SETTINGS, firstRunDone: true } };
    root.render(<SetupChecklist fallback={<p>No projects yet</p>} />); await settle();
    assert(host.textContent?.includes("Finish setup · 0/2"), "The setup checklist did not replace the empty state");
    host.querySelector<HTMLButtonElement>(".setup-checklist-dismiss")!.click(); await settle();
    assert(host.textContent?.includes("No projects yet") && !host.querySelector(".setup-checklist"), "Dismissing the checklist did not bring back the empty state");
    root.render(null); await settle();

    window.testWorkspace = { ...firstRunBase, sendBlockReason: FOLDER_REQUIRED };
    root.render(<EmptyThreadFolder />); await settle();
    assert(host.textContent?.includes("Agents work inside a folder") && ["New project", "Open a folder", "Clone a repository"].every((way) => button(host, way)), "An empty thread with no folder did not say the agent needs one and offer every way in");
    assert(!button(host, "Attach folder") && !button(host, "New project from folder"), "An empty thread offered two buttons that do the same thing");
    button(host, "Clone a repository")!.click();
    await until(() => document.querySelector(".clone-repository-dialog"), "Clone a repository did not open the clone dialog");
    root.render(null); await settle();
    window.testWorkspace = { ...firstRunBase, project: { id: "p3", name: "Notes" }, sendBlockReason: FOLDER_REQUIRED };
    root.render(<EmptyThreadFolder />); await settle();
    assert(button(host, "Attach folder") && !button(host, "Open a folder"), "A named project without a folder was not offered its own folder");
    root.render(null); await settle();
    window.testWorkspace = { ...firstRunBase, api: { ...bridge.api, isDesktop: false }, sendBlockReason: FOLDER_REQUIRED };
    root.render(<EmptyThreadFolder />); await settle();
    assert(host.textContent?.includes("Agents work inside a folder") && !host.querySelector("button"), "A paired device was offered a folder picker that opens on another computer");
  } finally {
    updateSetupMarks({ pending: false });
    resetAgentStore();
    root.unmount();
    window.testWorkspace = previous;
  }
}
