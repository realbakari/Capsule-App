import type { ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { BACKDROP_SCENES, DEFAULT_CAPSULE_SETTINGS, PRESET_HARNESSES, type AgentStoreEntry, type CapsuleSettings, type HarnessStatus, type PluginView } from "@capsule/shared";
import { BackdropCard } from "../features/appearance/BackdropCard";
import { AutomationsSettings } from "../features/automations/AutomationsSettings";
import { customizationCommands } from "../features/customization/customization-commands";
import { CustomizationNotices } from "../features/customization/CustomizationNotices";
import { AgentLaunchSettings } from "../features/harness/AgentLaunchSettings";
import { AgentStoreControls } from "../features/harness/AgentStoreControls";
import { resetAgentStore } from "../features/harness/agent-store";
import { InstalledAgents } from "../features/harness/InstalledAgents";
import { ToastProvider, useToasts } from "../lib/toasts";
import { McpServersSettings } from "../features/customization/McpServersSettings";
import { Troubleshooting } from "../features/settings/Troubleshooting";
import { ProviderQuota } from "../features/library/ProviderQuota";
import { UsageView } from "../features/library/UsageView";
import { ProcessMonitor } from "../features/settings/ProcessMonitor";
import { SkillsDirectory } from "../features/library/SkillsDirectory";
import { FirstRunHost } from "../features/onboarding/FirstRun";
import { PluginsPanel } from "../features/plugins/PluginsPanel";
import { AppearanceSettings } from "../features/settings/AppearanceSettings";
import { GitCard } from "../features/settings/ConfigurationSettings";
import { KeybindingsSettings } from "../features/settings/KeybindingsSettings";
import { revealSetting } from "../features/settings/reveal";
import { SETTINGS_SEARCH_ITEMS, SETTINGS_SECTION_LABELS } from "../features/settings/settings-search";
import { SettingsView } from "../features/settings/SettingsView";
import { ProjectView } from "../features/project/ProjectView";
import { SourceControlTools } from "../features/settings/SourceControlTools";
import { StatusLineSettings } from "../features/status-line/StatusLineSettings";
import { effectiveKeymap } from "../lib/keybindings";
import { assert, button, fill, pause, press, settle, until, workspace } from "./control-harness";

type Confirm = { onConfirm: () => void; title: string; detail?: string } | undefined;
const claude = { ...PRESET_HARNESSES.find((item) => item.id === "claude")!, runtimeRoute: "direct", readiness: "missing_cli", loginState: "logged_out", acpxEnabled: false, dedicatedProjectIds: [], liveSessionIds: [], detail: "" } as unknown as HarnessStatus;
const inbox = { id: "inbox", name: "Inbox", workingDirectory: "/home/me/Documents/Capsule" };
const shop = { id: "shop", name: "Shop", workingDirectory: "/home/me/shop" };
const reject = (message: string) => async () => { throw new Error(message); };

/** Every check runs, and each that fails is named, so one break does not hide the next. */
export async function runSettingsRegressions(host: HTMLElement) {
  const failures: string[] = [];
  Object.assign(window, { capsule: { homeDir: "/home/me" } });
  const check = async (name: string, body: (scope: HTMLElement, render: (node: ReactNode, values?: Record<string, unknown>, api?: Record<string, unknown>) => Promise<void>) => Promise<void>) => {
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
    } catch (error) { failures.push(`${name}: ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
    finally { root.unmount(); scope.remove(); await settle(); }
  };
  const settingsPage = (tab: string, values: Record<string, unknown> = {}) => ({ settingsTab: tab, agents: [], newProjectName: "", setNewProjectName: () => {}, refresh: async () => {}, updateSettings: async () => {}, setConfigValue: async () => ({}), ...values });
  const alert = (scope: ParentNode, text: string) => until(() => Array.from(scope.querySelectorAll('[role="alert"]')).some((node) => node.textContent?.includes(text)), `No message for “${text}”`);

  /** Restore defaults sits in the section's menu, one step away from a stray click. */
  const restore = async (scope: ParentNode) => {
    assert(!button(scope, "Restore defaults"), "Restore defaults is still a header button");
    (await until(() => scope.querySelector<HTMLButtonElement>('[aria-label^="More actions for"]'), "No section menu")).click();
    (await until(() => button(document, "Restore defaults"), "Restore defaults is not in the menu")).click();
    await settle();
  };

  /** Opens every fold, as a click on each would; a control in a closed one cannot take focus. */
  const unfold = (scope: ParentNode) => { for (const node of Array.from(scope.querySelectorAll("details"))) node.open = true; };

  await check("first run ignores the Inbox", async (_scope, render) => {
    await render(<FirstRunHost />, { harnesses: [claude], projects: [inbox], project: inbox, refresh: async () => {}, updateSettings: async () => {}, setAgentId: () => {} },
      { suggestProjects: async () => [{ name: "shop", path: "/home/me/shop", sessions: 4 }] });
    const dialog = await until(() => document.querySelector<HTMLElement>(".first-run"), "First run did not open for a profile with only the Inbox");
    assert(!button(dialog, "Start a conversation") || button(dialog, "Start a conversation")!.disabled, "The Inbox counted as the folder");
    await until(() => dialog.textContent?.includes("/home/me/shop"), "Suggested projects stayed hidden");
  });

  await check("one failed suggestion does not stop the rest", async (_scope, render) => {
    const created: string[] = [];
    const values = { harnesses: [claude], projects: [inbox], project: inbox, refresh: async () => {}, updateSettings: async () => {}, setAgentId: () => {} };
    const api = {
      suggestProjects: async () => ["one", "two", "three"].map((name) => ({ name, path: `/home/me/${name}`, sessions: 4 })),
      createProject: async ({ name }: { name: string }) => { if (name === "two") throw new Error("Folder is gone"); created.push(name); return { id: name }; },
    };
    await render(<FirstRunHost />, values, api);
    const dialog = await until(() => document.querySelector<HTMLElement>(".first-run"), "First run did not open");
    (await until(() => button(dialog, "Add 3 projects"), "No suggestions")).click();
    await until(() => created.join() === "one,three", `Only ${created.join()} was added`);
    await render(<FirstRunHost />, { ...values, projects: [inbox, { id: "one", name: "one", workingDirectory: "/home/me/one" }] }, api);
    await alert(document.querySelector(".first-run")!, "two");
  });

  await check("leaving a text setting unchanged writes nothing", async (scope, render) => {
    const saved: unknown[] = [];
    await render(<GitCard settings={{ ...DEFAULT_CAPSULE_SETTINGS, branchPrefix: "me" }} onPatch={(next) => saved.push(next)} />);
    for (const field of Array.from(scope.querySelectorAll<HTMLInputElement>("input.field-select, textarea.field-select"))) { field.focus(); field.blur(); }
    assert(saved.length === 0, `Tabbing through wrote ${JSON.stringify(saved)}`);
    const prefix = scope.querySelector<HTMLInputElement>('[aria-label="Branch prefix"]')!;
    prefix.focus(); fill(prefix, "team"); prefix.blur();
    assert(JSON.stringify(saved) === '[{"branchPrefix":"team"}]', `An edit saved ${JSON.stringify(saved)}`);
  });

  await check("Shortcuts offers no reset that does nothing", async (scope, render) => {
    await render(<SettingsView />, settingsPage("shortcuts", { config: { keybindings: [] }, keyBindings: effectiveKeymap([]), commands: { list: { commands: [] } } }));
    assert(!button(scope, "Restore defaults") && !scope.querySelector('[aria-label^="More actions for"]'), "Shortcuts offers Restore defaults");
  });

  await check("Skills opens the library", async (scope, render) => {
    const views: string[] = [];
    await render(<SettingsView />, settingsPage("skills", { setView: (view: string) => views.push(view), commands: { list: { commands: [], sources: [], problems: [] } } }));
    button(scope, "Open skills library")!.click();
    assert(views.join() === "skills", "Open skills library went nowhere");
  });

  await check("Appearance resets its theme and status line, and says when it cannot", async (scope, render) => {
    let confirm: Confirm; const cleared: string[] = []; const reset: string[] = [];
    const themes = { themes: [], selection: {}, overrides: {}, light: "capsule-light", dark: "capsule-dark", backdrop: {} };
    const values = settingsPage("appearance", { config: { themes, provenance: Object.fromEntries(["theme", "themeOverrides", "statusLine"].map((key) => [key, { scope: "user", path: "/settings.json" }])), statusLine: { items: [], renders: [] } }, setConfirm: (value: Confirm) => { confirm = value; },
      resetSettingsSection: async (section: string) => { reset.push(section); }, setConfigValue: async (input: { key: string; value: unknown; scope: string }) => { if (input.value === undefined && input.scope === "user") cleared.push(input.key); return {}; } });
    await render(<SettingsView />, values);
    await restore(scope);
    assert(/^Status line, Themes, Customize colours, Backdrop go back/.test(confirm!.detail ?? ""), `Reset did not name what it clears: ${confirm!.detail}`);
    confirm!.onConfirm();
    await until(() => ["theme", "themeOverrides", "statusLine"].every((key) => cleared.includes(key)) && reset[0] === "appearance", `Reset cleared only ${cleared.join()}`);
    await render(<SettingsView />, { ...values, resetSettingsSection: reject("Safe mode is on") });
    await restore(scope);
    confirm!.onConfirm();
    await alert(scope, "Safe mode is on");
  });

  await check("rare sections are folded, say what they hold, and search opens them", async (scope, render) => {
    const saved: Partial<CapsuleSettings>[] = [];
    const settings = { ...DEFAULT_CAPSULE_SETTINGS, composerPrompts: [{ name: "Review", prompt: "Look" }], prAutoMerge: true, startInPlanMode: true,
      appearanceDark: { ...DEFAULT_CAPSULE_SETTINGS.appearanceDark, contrast: 5, translucentSidebar: !DEFAULT_CAPSULE_SETTINGS.appearanceDark!.translucentSidebar } } as CapsuleSettings;
    const values = (tab: string) => settingsPage(tab, { settings, harnesses: [claude], sessions: [{ id: "s", tags: ["blue", "red"] }], updateSettings: async (next: Partial<CapsuleSettings>) => { saved.push(next); },
      config: { provenance: {}, profiles: [], styles: { styles: [{ id: "concise", name: "Concise", source: "builtin" }], selected: "concise" }, themes: { themes: [], selection: {}, overrides: {}, light: "capsule-light", dark: "capsule-dark", backdrop: {} }, statusLine: { items: [], renders: [] } } });
    const api = { analyticsStatus: async () => ({ enabled: false, pending: 0 }), getDiagnostics: async () => ({}), processMetrics: async () => { polled += 1; return new Promise(() => {}); }, processHistory: async () => [], hostState: async () => ({}), storageUse: async () => undefined };
    let polled = 0;
    const fold = (title: string) => Array.from(scope.querySelectorAll<HTMLDetailsElement>("details")).find((node) => node.querySelector(":scope > summary")?.textContent?.startsWith(title));
    const folded = (title: string, says: string) => {
      const node = fold(title);
      assert(node && !node.open, `${title} is not folded`);
      assert(node.querySelector("summary")!.textContent!.includes(says), `${title} says ${node.querySelector("summary")!.textContent}`);
    };
    await render(<SettingsView key="general" />, values("general"), api);
    folded("Voice", ""); folded("Saved prompts", "1 prompt"); folded("Tags", "2 tags"); folded("Help improve Capsule", "Off");
    const conversations = Array.from(scope.querySelectorAll(".card")).find((card) => card.querySelector("h3")?.textContent === "Conversations")!;
    assert(conversations.querySelector('[aria-label="Confirm before deleting"]') && conversations.querySelector('[aria-label="Confirm before archiving"]'), "Confirmations are not with Conversations");
    scope.querySelector<HTMLInputElement>('[aria-label="Follow agent in Files"]')!.click(); await settle();
    assert(JSON.stringify(saved) === '[{"followAgent":true}]', `Follow agent saved ${JSON.stringify(saved)}`);
    await render(<SettingsView key="agents" />, values("agents"), api);
    folded("Plan mode", "Starts in Plan"); folded("Profiles", "None"); folded("Response style", "Concise"); folded("Permission rules", "None");
    assert(scope.querySelector('.installed-agents [aria-label="Available agents"]') && !button(scope, "Open Agents"), "the installed agents are not in Settings, or it still points to another page for them");
    await render(<SettingsView key="appearance" />, values("appearance"), api);
    folded("Customize colours", "Light: default"); folded("Customize colours", "Dark: 2 changes");
    assert(scope.querySelectorAll(".appearance-editor").length === 2 && !scope.querySelector('[aria-label="Follow agent in Files"]'), "Appearance lost an editor or kept Follow agent");
    await render(<SettingsView key="sourceControl" />, values("sourceControl"), { ...api, sourceControlTools: async () => [] });
    assert(scope.querySelector('[aria-label="Auto-merge when ready"]')!.closest("details")!.querySelector("summary")!.textContent!.includes("Auto-merge"), "A folded switch that acts on its own is not named");
    await render(<SettingsView key="diagnostics" />, values("diagnostics"), api);
    folded("Advanced", ""); await pause(50);
    assert(!polled, "The closed process monitor still samples");
    fold("Advanced")!.open = true;
    await until(() => polled, "The process monitor never started");

    // Every folded setting search names is found, opened and marked.
    const inFolds = SETTINGS_SEARCH_ITEMS.filter((item) => ["general", "agents", "appearance", "sourceControl", "diagnostics"].includes(item.section));
    for (const section of Array.from(new Set(inFolds.map((item) => item.section)))) {
      await render(<SettingsView key={`search-${section}`} />, values(section), { ...api, sourceControlTools: async () => [] });
      for (const item of inFolds.filter((entry) => entry.section === section)) {
        for (const node of Array.from(scope.querySelectorAll("details"))) node.open = false;
        revealSetting(item.title);
        const row = await until(() => scope.querySelector(".is-revealed"), `${SETTINGS_SECTION_LABELS[section]}: search cannot find ${item.title}`);
        assert(!row.closest("details:not([open])"), `${item.title} stayed folded`);
        row.classList.remove("is-revealed");
      }
    }
  });

  await check("the Inbox cannot be deleted, and project errors show", async (scope, render) => {
    await render(<SettingsView />, settingsPage("projects", { projects: [inbox, { ...shop, iconPath: "/x.png" }], deleteProject: () => {} }), {
      openPath: reject("That folder is missing"), updateProject: reject("Icon not saved"),
    });
    const rows = Array.from(scope.querySelectorAll<HTMLElement>(".project-settings-row"));
    assert(rows.length === 1 && rows[0]!.textContent!.includes(shop.name) && button(rows[0]!, "Delete…"), "Settings lists the Inbox as a project that can be deleted, or offers no Delete on a real one");
    assert(button(scope, "Create")!.disabled, "A project can be created without a name");
    (button(scope, "Reveal in Finder") ?? button(scope, "Reveal in file manager"))!.click();
    await alert(scope, "That folder is missing");
    let went = "", chosen = "";
    await render(<SettingsView />, settingsPage("projects", { projects: [inbox, shop], setProjectId: (id: string) => { chosen = id; }, setView: (view: string) => { went = view; } }));
    scope.querySelector<HTMLButtonElement>(".project-settings-name")!.click();
    assert(went === "project" && chosen === shop.id, "A project's name does not open its settings");
  });

  await check("a project's own page changes its icon, and says when it cannot", async (scope, render) => {
    let notice = "";
    await render(<ProjectView />, { project: { ...shop, workingDirectory: undefined, iconPath: "/x.png" }, projects: [inbox, shop], projectId: shop.id, agents: [], harnesses: [], sessions: [], refresh: async () => {}, setNotice: (value: string) => { notice = value; } }, { updateProject: reject("Icon not saved") });
    button(scope, "Automatic")!.click(); await settle();
    assert(notice.includes("Icon not saved"), `A refused icon said ${notice || "nothing"}`);
  });

  const plugin = (name: string): PluginView => ({ name, enabled: true, problems: [], missing: [], root: `/plugins/${name}`, dev: false, mayApprove: false,
    contents: { commands: [], hooks: [], mcpServers: [], themes: [], profiles: [], styles: [], skills: [] },
    userConfig: [{ key: "token", title: "Token", type: "string" }, { key: "loud", title: "Loud", type: "boolean" }] } as unknown as PluginView);
  await check("uninstalling a plugin closes its question", async (scope, render) => {
    let confirm: Confirm; const removed: string[] = [];
    await render(<PluginsPanel />, { config: { plugins: [plugin("one")] }, setConfirm: (value: Confirm) => { confirm = value; } }, { pluginsUninstall: async (name: string) => { removed.push(name); }, openPath: reject("Folder is gone") });
    button(scope, "Uninstall")!.click();
    confirm!.onConfirm(); await settle();
    assert(!confirm && removed.join() === "one", "The question stayed open after uninstalling");
    button(scope, "Open folder")!.click();
    await alert(scope, "Folder is gone");
  });
  await check("plugin options have their own labels", async (scope, render) => {
    await render(<PluginsPanel />, { config: { plugins: [plugin("one"), plugin("two")] } });
    const ids = Array.from(scope.querySelectorAll("[id]"), (node) => node.id);
    assert(new Set(ids).size === ids.length, `Repeated ids: ${ids.join()}`);
    const lost = Array.from(scope.querySelectorAll<HTMLLabelElement>("label")).filter((label) => label.htmlFor && !label.control);
    assert(!lost.length, `Labels for nothing: ${lost.map((label) => label.textContent).join()}`);
  });

  await check("Try again repeats what failed", async (scope, render) => {
    const calls: string[] = [];
    const entry = { harnessId: "claude", offer: { version: "2.0.0", kind: "npm", source: { kind: "npm", packageName: "x" } }, installed: { version: "2.0.0", kind: "npm", installedAt: "2026-11-01T00:00:00Z" } } as unknown as AgentStoreEntry;
    let confirm: Confirm;
    resetAgentStore();
    await render(<AgentStoreControls harnessId="claude" name="Claude" />, { refresh: async () => {}, setConfirm: (value: Confirm) => { confirm = value; } }, {
      agentStoreList: async () => [entry], doctorHarness: async () => ({}),
      agentStoreInstall: async () => { calls.push("install"); return entry; }, agentStoreUninstall: async () => { calls.push("uninstall"); throw new Error("In use"); },
    });
    (await until(() => button(scope, "Remove"), "No Remove")).click();
    confirm!.onConfirm();
    (await until(() => button(scope, "Try again"), "No Try again")).click();
    await until(() => calls.length === 2, "Try again did nothing");
    assert(calls.join() === "uninstall,uninstall", `Try again ran ${calls[1]}`);
    (await until(() => button(scope, "Dismiss"), "A failure cannot be dismissed")).click();
    await until(() => button(scope, "Remove"), "Dismiss did not bring the controls back");
  });

  await check("the agent store looks again after being offline", async (scope, render) => {
    const entry = { harnessId: "claude", offer: { version: "2.0.0", kind: "npm", source: { kind: "npm", packageName: "x" } } };
    let online = false;
    const api = { agentStoreList: async (refresh?: boolean) => [online && refresh ? entry : { ...entry, unavailable: "Check your connection, then refresh." }], doctorHarness: async () => ({}), suggestProjects: async () => [] };
    resetAgentStore();
    await render(<FirstRunHost />, { harnesses: [claude], refresh: async () => {}, updateSettings: async () => {}, setAgentId: () => {} }, api);
    const dialog = await until(() => document.querySelector<HTMLElement>(".first-run"), "First run did not open");
    await until(() => dialog.textContent?.includes("Check your connection"), "Offline reason missing");
    online = true;
    button(dialog, "Check again")!.click();
    await until(() => button(dialog, "Install"), "Check again never asked the store again");
    resetAgentStore();
    let fail = true;
    await render(<AgentStoreControls harnessId="claude" name="Claude" />, { refresh: async () => {} }, { agentStoreList: async () => { if (fail) throw new Error("No network"); return [entry]; } });
    await until(() => scope.textContent?.includes("No network"), "A failed list says nothing");
    fail = false;
    button(scope, "Try again")!.click();
    await until(() => button(scope, "Install"), "The list was not read again");
  });

  await check("a colour that is not one is put back", async (scope, render) => {
    const saved: Partial<CapsuleSettings>[] = [];
    const settings = { ...DEFAULT_CAPSULE_SETTINGS, appearanceLight: { ...DEFAULT_CAPSULE_SETTINGS.appearanceLight, background: "#ABCDEF" } } as CapsuleSettings;
    await render(<AppearanceSettings settings={settings} onPatch={(next) => { saved.push(next); }} />);
    unfold(scope);
    const field = scope.querySelector<HTMLInputElement>('[data-kind="light"] [data-color-field="Background"]')!;
    field.focus(); field.blur();
    assert(!saved.length, "Leaving a colour unchanged saved it");
    field.focus(); fill(field, "#12"); await settle(); field.blur(); await settle();
    assert(!saved.length && field.value === "#ABCDEF", `An invalid colour saved ${JSON.stringify(saved)} and shows ${field.value}`);
    field.focus(); fill(field, "112233"); await settle(); field.blur(); await settle();
    assert(saved[0]?.appearanceLight?.background.toUpperCase() === "#112233", "A valid colour was not saved");
    const unnamed = Array.from(scope.querySelectorAll<HTMLElement>("select, input")).filter((node) => !node.getAttribute("aria-label") && !(node as HTMLInputElement).labels?.length);
    assert(!unnamed.length, `${unnamed.length} Appearance controls have no name`);
    const hex = Array.from(scope.querySelectorAll<HTMLInputElement>(".color-hex"), (node) => node.getAttribute("aria-label"));
    assert(hex.every(Boolean) && new Set(hex).size === hex.length, `Hex fields share names: ${hex.join()}`);
  });
  await check("one Code font covers both themes and a font of your own", async (scope, render) => {
    const saved: Partial<CapsuleSettings>[] = [];
    await render(<AppearanceSettings settings={DEFAULT_CAPSULE_SETTINGS} onPatch={(next) => { saved.push(next); }} />);
    const rows = Array.from(scope.querySelectorAll(".setting-label")).filter((node) => /code font/i.test(node.textContent ?? ""));
    assert(rows.length === 1, `${rows.length} code font controls`);
    fill(scope.querySelector<HTMLSelectElement>('select[aria-label="Code font"]')!, "menlo");
    assert(saved[0]?.appearanceLight?.codeFont === "menlo" && saved[0]?.appearanceDark?.codeFont === "menlo" && saved[0]?.customCodeFont === "", `Code font saved ${JSON.stringify(saved[0])}`);
    await render(<AppearanceSettings settings={{ ...DEFAULT_CAPSULE_SETTINGS, customCodeFont: "Iosevka" }} onPatch={(next) => { saved.push(next); }} />);
    assert(scope.querySelector<HTMLInputElement>('input[aria-label="Code font name"]')?.value === "Iosevka", "A saved custom font is not shown");
  });

  await check("status line edits stay your own", async (scope, render) => {
    const writes: Array<{ value?: { items?: string[]; command?: string } }> = [];
    let finish: Array<() => void> = [];
    const values = { config: { provenance: { statusLine: { scope: "plugin", path: "/plugins/one/capsule-plugin.json" } }, statusLine: { items: ["branch"], command: "/plugins/one/line.sh", renders: [] } },
      setConfigValue: (input: { value?: { items?: string[] } }) => { writes.push(input); return new Promise<void>((resolve) => { finish.push(resolve); }); } };
    await render(<StatusLineSettings />, values);
    const box = (label: string) => Array.from(scope.querySelectorAll("label")).find((node) => node.textContent?.trim() === label)!.querySelector("input")!;
    box("Model").click();
    await until(() => writes.length === 1, "The item was not written");
    assert(!writes[0]!.value?.command, "A plugin's command was copied into your file");
    box("Agent").click(); await settle();
    finish.shift()!();
    await until(() => writes.length === 2, "The second edit was not written");
    assert(writes[1]!.value?.items?.join() === "branch,model,harness", `A fast second edit wrote ${writes[1]!.value?.items?.join()}`);
    finish.shift()!(); finish = []; await settle();
    await render(<StatusLineSettings key="project" />, { ...values, config: { ...values.config, provenance: {}, project: { projectId: "p", provenance: { statusLine: { scope: "project", path: "/home/me/shop/.capsule/settings.json" } } } } });
    assert(box("Model").disabled && scope.textContent?.includes("This project"), "Items can be ticked although the project's file wins");
  });

  await check("a failed save keeps a prompt's text", async (scope, render) => {
    await render(<SettingsView />, settingsPage("general", { updateSettings: reject("Disk full"), config: { provenance: {} } }));
    unfold(scope);
    button(scope, "Add prompt")!.click(); await settle();
    const form = scope.querySelector<HTMLFormElement>(".saved-prompt-form")!;
    fill(form.querySelector("input")!, "Review"); fill(form.querySelector("textarea")!, "Read this closely"); await settle();
    button(form, "Save prompt")!.click();
    await alert(scope, "Disk full");
    assert(scope.querySelector<HTMLTextAreaElement>(".saved-prompt-form textarea")?.value === "Read this closely", "The text was lost");
  });

  /* This used to expect that leaving saved nothing, so the keys were lost without a word, though waiting a moment longer saved them. */
  await check("Enter or leaving the recorder finishes with the keys pressed", async (scope, render) => {
    const edits: unknown[] = [];
    const count = () => edits.length;
    await render(<KeybindingsSettings />, { config: { keybindings: [] }, keyBindings: effectiveKeymap([]), commands: { list: { commands: [] } } }, { keybindingsSet: async (edit: unknown) => { edits.push(edit); return {}; } });
    const keys = Array.from(scope.querySelectorAll<HTMLElement>(".shortcut-setting")).find((node) => node.querySelector(".setting-label")?.textContent === "Toggle terminal")!.querySelector<HTMLButtonElement>("button.shortcut-keys")!;
    keys.focus(); keys.click(); await settle();
    keys.dispatchEvent(new KeyboardEvent("keydown", { key: "9", code: "Digit9", metaKey: true, altKey: true, bubbles: true, cancelable: true })); await settle();
    assert(keys.textContent?.includes("Press a second key, or Enter to finish"), `The recorder says ${keys.textContent}`);
    keys.blur(); await settle();
    assert(JSON.stringify(edits).includes('"sequence":"cmd+alt+9"') && count() === 1, `Clicking away saved ${JSON.stringify(edits)}`);
    const record = async (key: string, code: string) => { keys.focus(); keys.click(); await settle(); keys.dispatchEvent(new KeyboardEvent("keydown", { key, code, metaKey: true, altKey: true, bubbles: true, cancelable: true })); await settle(); };
    await record("8", "Digit8");
    keys.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", code: "Enter", bubbles: true, cancelable: true })); await settle();
    assert(count() === 2 && JSON.stringify(edits[1]).includes('"sequence":"cmd+alt+8"'), `Enter saved ${JSON.stringify(edits.slice(1))}`);
    await record("7", "Digit7");
    keys.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })); await settle();
    keys.blur(); await pause(1700);
    assert(count() === 2, `Escape still saved ${JSON.stringify(edits.slice(2))}`);
    button(scope, "Record keys to find")!.click(); await settle();
    const box = () => scope.querySelector<HTMLElement>('[aria-label="Search by keys"]')!;
    const find = async (key: string, code: string) => { box().dispatchEvent(new KeyboardEvent("keydown", { key, code, metaKey: true, bubbles: true, cancelable: true })); await settle(); box().dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })); await settle(); };
    await find("b", "KeyB"); const first = box().textContent;
    await find("j", "KeyJ");
    assert(first && box().textContent && first !== box().textContent && scope.querySelector(".shortcut-setting"), `A second search by keys did not start: ${first} then ${box().textContent}`);
  });

  await check("failed agent and tool changes say so", async (scope, render) => {
    const ready = { ...claude, readiness: "ready", binaryPath: "/bin/claude" } as HarnessStatus;
    await render(<AgentLaunchSettings harness={ready} />, { updateSettings: reject("Settings file is broken") });
    scope.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click();
    await alert(scope, "Settings file is broken");
    resetAgentStore();
    const notices: string[] = [];
    const view = { allHarnesses: [ready], harnesses: [ready], harnessSessions: [], harnessStatuses: {}, doctors: {}, connected: false, setNotice: (text: string) => notices.push(text), dedicateHarness: reject("Refused") };
    await render(<InstalledAgents />, { ...view, project: shop, projectId: "shop" }, { agentStoreList: async () => [] });
    const use = () => scope.querySelector<HTMLInputElement>('[aria-label^="Use "]')!;
    use().click();
    await until(() => notices.join().includes("Refused"), "Use for this project failed silently");
    await render(<InstalledAgents key="none" />, view, { agentStoreList: async () => [] });
    assert(use().disabled, "Use for this project works with no project");
    await render(<SourceControlTools />, {}, { sourceControlTools: reject("git would not start") });
    await alert(scope, "git would not start");
    assert(!scope.querySelector(".muted")?.textContent?.includes("Checking"), "Still says Checking");
    await render(<CustomizationNotices />, { config: { safeMode: true } }, { appRestart: reject("Could not restart") });
    button(scope, "Restart normally")!.click();
    await alert(scope, "Could not restart");
  });

  await check("the skill dialog holds the keyboard", async (scope, render) => {
    const skill = { id: "s", name: "Tidy", description: "Tidies", source: "local", status: "installed", content: "# Tidy" };
    await render(<SkillsDirectory />, { skills: [skill], view: "skills", refresh: async () => {} }, { fetchSkillDetail: async () => "# Tidy", searchSkillCatalog: async () => ({ entries: [], errors: [] }) });
    const row = await until(() => scope.querySelector<HTMLButtonElement>("[data-skill-row]"), "No skill row");
    row.focus(); row.click();
    const dialog = await until(() => document.querySelector<HTMLElement>(".skill-inspect-modal"), "The skill did not open");
    for (let step = 0; step < 14; step += 1) { await press("Tab"); assert(dialog.contains(document.activeElement), `Tab ${step + 1} left the dialog`); }
    dialog.querySelector<HTMLButtonElement>(".dialog-close")!.click(); await settle();
    await until(() => document.activeElement === row, "Closing did not return focus");
  });

  await check("the skills that came with Capsule are together, ahead of the rest", async (scope, render) => {
    const skill = (name: string, source: string, more = {}) => ({ id: name, name, description: name, source, status: "installed", content: "", ...more });
    const chemistry = { provider: { name: "Chemistry" }, tags: ["gemini-plugin-chemistry"] };
    await render(<SkillsDirectory />, { skills: [skill("bonds", "Chemistry", chemistry), skill("tidy-change", "Capsule"), skill("plan-change", "Capsule"), skill("mine", "Shared")], view: "skills", refresh: async () => {} }, { searchSkillCatalog: async () => ({ entries: [], errors: [] }) });
    const names = () => Array.from(scope.querySelectorAll("[data-collection] .installed-skill-name")).map((node) => node.textContent);
    await until(() => names().length === 2, "The collections are not there");
    assert(names().join() === "Capsule,Chemistry", `The collections are ${names().join()}`);
    scope.querySelector<HTMLButtonElement>('[data-collection="Capsule"]')!.click(); await settle();
    const rows = Array.from(scope.querySelectorAll(".installed-skill-list .installed-skill-name")).map((node) => node.textContent).sort();
    assert(rows.join() === "plan-change,tidy-change", `Capsule holds ${rows.join()}`);
  });

  await check("importing a theme from the palette chooses it", async () => {
    const set: unknown[] = []; const said: string[] = [];
    const items = customizationCommands({
      api: { isDesktop: true, themesImport: async () => ({ imported: true, id: "dusk", name: "Dusk", appearance: "dark", problems: [{ message: "One colour was skipped." }] }), configGetEffective: async () => ({ themes: { selection: { light: "paper" }, backdrop: {} } }), configSetValue: async (input: unknown) => { set.push(input); return {}; } } as never,
      // What was chosen before the file dialog opened; the theme in use has changed since.
      config: { themes: { selection: { light: "meadow" }, backdrop: {} } } as never, showProblems: () => {}, openPlugins: () => {}, onError: (message) => said.push(message),
    });
    items.find((item) => item.id === "theme-import")!.onSelect();
    await until(() => said.length, "The import said nothing");
    assert(JSON.stringify(set) === '[{"key":"theme","value":{"light":"paper","dark":"dusk"},"scope":"user"}]' && said[0]!.includes("Dusk") && said[0]!.includes("One colour was skipped."), `Import wrote ${JSON.stringify(set)} and said ${said[0]}`);
    assert(!items.some((item) => item.id === "config-open-hooks"), "Two palette rows open the same file");
  });

  await check("two quick theme changes both stay", async (scope, render) => {
    const writes: Array<{ value: { backdrop?: Record<string, unknown> } }> = []; const finish: Array<() => void> = [];
    // A scene is in use, since None has nothing to dim.
    const drawn = { scene: BACKDROP_SCENES[1], opacity: 1, dim: 0, blur: 0 };
    const themes = { themes: [], selection: {}, overrides: {}, light: "capsule-light", dark: "capsule-dark", backdrop: { light: drawn, dark: drawn } };
    await render(<BackdropCard />, { config: { themes }, setConfigValue: (input: { value: { backdrop?: Record<string, unknown> } }) => { writes.push(input); return new Promise<void>((resolve) => { finish.push(resolve); }); } });
    const slide = async (name: string, value: string) => { const node = scope.querySelector<HTMLInputElement>(`[aria-label="Backdrop ${name}"]`)!; fill(node, value); await settle(); node.dispatchEvent(new PointerEvent("pointerup", { bubbles: true })); await settle(); };
    scope.querySelectorAll<HTMLButtonElement>(".backdrop-tile")[1]!.click(); await settle();
    await slide("dim", "0.5");
    assert(scope.querySelector<HTMLInputElement>('[aria-label="Backdrop dim"]')!.value === "0.5", "The slider jumped back");
    finish.shift()!();
    await until(() => writes.length === 2, "The second change was not written");
    const last = writes[1]!.value.backdrop!;
    assert(last.dim === 0.5 && last.scene, `The second change dropped the first: ${JSON.stringify(last)}`);
    finish.shift()!(); await settle();

    /* One Tab stop, arrows move without choosing, and the picture in use is shown, not offered. */
    const image = { imageUrl: "data:image/gif;base64,R0lGODlhAQABAAAAACw=", imageName: "Beach.png", opacity: 1, dim: 0, blur: 0, fit: "cover" };
    await render(<BackdropCard key="image" />, { config: { themes: { ...themes, backdrop: { light: image, dark: image } } } });
    const radios = Array.from(scope.querySelectorAll<HTMLButtonElement>('.backdrop-tiles [role="radio"]'));
    assert(radios.filter((node) => node.tabIndex === 0).length === 1, "The backdrop choices are more than one Tab stop");
    assert(scope.querySelector(".backdrop-tiles")!.textContent?.includes("Beach.png") && !radios.some((node) => node.textContent?.includes("Beach.png")), "Your own picture is a choice that does nothing");
    radios[0]!.focus(); radios[0]!.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true })); await settle();
    await until(() => document.activeElement === radios[1] && writes.length === 2, "Arrow keys did not move between backdrops, or chose one");
  });

  await check("automation times match the scheduler", async (scope, render) => {
    const view = { key: "a", id: "a", name: "Often", schedule: "", scheduleText: "Every 5 minutes", enabled: true, running: false, source: { scope: "user" }, history: [], missed: { count: 1000, first: "2026-12-01T00:00:00Z", last: "2026-12-20T00:00:00Z" } };
    await render(<AutomationsSettings />, { config: { automations: [view] }, git: undefined });
    assert(scope.textContent?.includes("1,000+"), "A capped count reads as exact");
    button(scope, "New automation")!.click(); await settle();
    fill(scope.querySelector<HTMLSelectElement>(".automation-form select")!, "minutes"); await settle();
    const shown = scope.querySelector(".automation-form-preview")!.textContent!;
    const minutes = /(\d{1,2}):(\d{2})/.exec(shown.split("First run")[1] ?? "");
    const wanted = new Date(Date.now() + 30 * 60_000).getMinutes();
    assert(minutes && [0, 1, 59].includes((wanted - Number(minutes[2]) + 60) % 60), `Every 30 minutes previews ${shown}`);
  });

  await check("theme cards show the chosen theme, and a translucent colour as it looks", async (scope, render) => {
    const glass = { id: "glass", name: "Glass", appearance: "dark", builtin: false, source: "user", contrast: [], tokens: { base: "#102030", accent: "#ffffff80", text: "#eeeeee" } };
    const saved: Partial<CapsuleSettings>[] = [];
    await render(<AppearanceSettings settings={DEFAULT_CAPSULE_SETTINGS} onPatch={(next) => { saved.push(next); }} />,
      { config: { themes: { themes: [glass, { ...glass, id: "capsule-light", name: "Capsule Light", appearance: "light", builtin: true, tokens: {} }], selection: { dark: "glass" }, overrides: {}, light: "capsule-light", dark: "glass", backdrop: {} } } });
    const mini = Array.from(scope.querySelectorAll<HTMLElement>(".theme-card")).find((node) => node.textContent?.includes("Dark"))!.querySelector<HTMLElement>(".theme-mini")!;
    assert(mini.style.background.includes("16, 32, 48") || mini.style.background.includes("#102030"), `The Dark card shows ${mini.style.background}`);
    const accent = scope.querySelector<HTMLInputElement>('[data-kind="dark"] [data-color-field="Accent"]')!.value;
    assert(accent.toUpperCase() === "#889098", `A half-clear white accent reads ${accent}`);
    const picker = scope.querySelector(".theme-picker")!;
    assert(picker.closest(".card") === scope.querySelector(".theme-lists")?.closest(".card"), "The mode and its themes are in two cards");
    assert(!scope.querySelector(".theme-lists")!.closest(".card")!.querySelector('[aria-label="Text size"]'), "Text settings sit between the mode and its themes");
    const share = Array.from(scope.querySelectorAll<HTMLDetailsElement>("details")).find((item) => item.querySelector(".settings-fold-title")?.textContent === "Import and share");
    assert(share && !share.open, "Import and share is not one closed row");
    for (const name of ["Import", "Import file…", "Open themes folder", "Copy Light theme", "Copy Dark theme"]) assert(share!.contains(button(scope, name) ?? null), `${name} is outside Import and share`);
    const fonts = Array.from(scope.querySelectorAll(".setting-label")).filter((node) => node.textContent === "Interface font");
    assert(fonts.length === 1, `${fonts.length} Interface font rows`);
    fill(scope.querySelector<HTMLSelectElement>('select[aria-label="Interface font"]')!, "serif");
    assert(saved[0]?.appearanceLight?.uiFont === "serif" && saved[0]?.appearanceDark?.uiFont === "serif", `Interface font saved ${JSON.stringify(saved[0])}`);
  });

  await check("first run stays while adding, and starts in the newest project", async (_scope, render) => {
    let release = () => {}; const opened: string[] = []; const views: string[] = [];
    const stuck = { ...claude, id: "codex", name: "Codex", featured: true, readiness: "gateway_offline" };
    const values = { harnesses: [{ ...claude, featured: true }, stuck], projects: [inbox], project: inbox, refresh: async () => {}, updateSettings: async () => {}, setAgentId: () => {}, setView: (view: string) => views.push(view), createTask: async (id: string) => { opened.push(id); }, createProjectFromFolder: async () => {} };
    const api = { agentStoreList: async () => [], suggestProjects: async () => [{ name: "old", path: "/home/me/old", sessions: 9, lastActivity: "2026-12-01T00:00:00Z" }, { name: "new", path: "/home/me/new", sessions: 4, lastActivity: "2026-12-20T00:00:00Z" }],
      createProject: ({ name }: { name: string }) => new Promise((resolve) => { release = () => resolve({ id: name }); }) };
    await render(<FirstRunHost />, values, api);
    const dialog = await until(() => document.querySelector<HTMLElement>(".first-run"), "First run did not open");
    assert(button(dialog, "Open Agents"), "An agent that is not usable offers nothing to do");
    (await until(() => button(dialog, "Add 2 projects"), "No suggestions")).click();
    await until(() => dialog.textContent?.includes("Adding 1 of 2"), "No progress");
    assert(button(dialog, "Set up later")!.disabled, "Set up later can hide a failure");
    const choices = Array.from(dialog.querySelectorAll<HTMLButtonElement>(".first-run-choice"));
    assert(choices.length === 3 && choices.every((choice) => choice.disabled), "A folder can be made, opened or cloned while projects are being added");
    dialog.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })); await settle();
    assert(document.querySelector(".first-run"), "Escape closed first run while adding");
    release(); await until(() => dialog.textContent?.includes("Adding 2 of 2"), "Progress stopped"); release();
    await until(() => !button(dialog, "Set up later")!.disabled, "Adding never ended");
    await render(<FirstRunHost />, { ...values, projects: [inbox, { id: "other", name: "other", workingDirectory: "/home/me/other" }, { id: "old", name: "old", workingDirectory: "/home/me/old" }, { id: "new", name: "new", workingDirectory: "/home/me/new" }] }, api);
    const choice = await until(() => document.querySelector<HTMLSelectElement>('.first-run [aria-label="Folder to start in"]'), "The added projects are not listed");
    assert(choice.value === "new", `First run starts in ${choice.value}`);
    fill(choice, "old"); await settle();
    // Cancelled: nothing was picked, so the choice stands.
    button(document.querySelector(".first-run")!, "Choose another")!.click(); await settle();
    assert(document.querySelector<HTMLSelectElement>('.first-run [aria-label="Folder to start in"]')?.value === "old", "Cancelling the folder dialog changed where it starts");
    button(document.querySelector(".first-run")!, "Start a conversation")!.click();
    await until(() => opened.join() === "old", `Started in ${opened.join()}`);
  });

  await check("usage never shows one range under another's name", async (scope, render) => {
    localStorage.setItem("capsule.usageWindowDays", "7");
    const usage = (tokens: number) => ({ totals: { input: tokens }, requests: 1, sessions: 1, byDay: [], byProvider: [], byModel: [] });
    await render(<UsageView />, {}, { providerUsage: async () => ({ reports: [], truncated: false }), usageSummary: async (days: number) => { if (days !== 7) throw new Error("Disk busy"); return usage(7_000_000); } });
    await until(() => scope.querySelector(".usage-tiles")?.textContent?.includes("7M"), "No figures");
    button(scope, "30 days")!.click();
    await alert(scope, "Disk busy");
    assert(!scope.querySelector(".usage-tiles"), "The 7-day total stands under 30 days");
    button(scope, "7 days")!.click(); await settle();
    assert(scope.querySelector(".usage-tiles")?.textContent?.includes("7M") && !scope.querySelector('[role="alert"]')?.textContent?.includes("Disk busy"), "Going back lost the figures, or kept the other range's error");
    localStorage.removeItem("capsule.usageWindowDays");
  });

  await check("limits past their reset are not at limit, and the card stays put", async (scope, render) => {
    const now = Date.now(); let changed: (payload: unknown) => void = () => {};
    const source = (id: string, used: number, at: number) => ({ sessionId: id, title: id, report: { providerId: "muse", tier: "Pro", observedAtMs: at, window: { usedPercent: used, resetsAtMs: at - 1000, windowDurationMins: 300 }, weekly: { usedPercent: 10, resetsAtMs: now + 86_400_000 } } });
    let reports = [source("first", 100, now)];
    await render(<ProviderQuota />, {}, { providerUsage: async () => ({ reports }), on: (event: string, listen: (payload: unknown) => void) => { if (event === "state") changed = listen; return () => {}; } });
    const windowed = await until(() => scope.querySelector<HTMLElement>(".provider-quota-window"), "No limits");
    assert(windowed.dataset.tone !== "over" && !windowed.textContent?.includes("at limit"), "An expired limit still says at limit");
    reports = [source("second", 20, now + 1000), ...reports];
    changed({ command: "provider-usage" });
    const select = await until(() => scope.querySelector<HTMLSelectElement>(".provider-quota-select select"), "No choice of source");
    assert(select.value === "first", "A newer report changed the conversation on its own");
  });

  await check("the process monitor rests while hidden and is brief", async (scope, render) => {
    let reads = 0; let hidden = false;
    // It samples every two seconds; a tenth of that shows the same rest.
    const every = window.setInterval;
    window.setInterval = ((run: TimerHandler, ms?: number) => every(run, ms === 2000 ? 100 : ms)) as typeof window.setInterval;
    Object.defineProperty(document, "hidden", { configurable: true, get: () => hidden });
    try {
      await render(<ProcessMonitor />, {}, { processMetrics: async () => { reads += 1; return { sampledAt: Date.now(), app: [], agents: [] }; }, processHistory: async () => [], hostState: async () => ({ onBattery: false, thermalState: "nominal", idleState: "active", idleSeconds: 0 }) });
      await until(() => scope.querySelector(".usage-totals"), "No sample");
      assert(!scope.textContent?.includes("Session") && !scope.textContent?.includes("Sampled"), "Session or Sampled still shows");
      hidden = true; document.dispatchEvent(new Event("visibilitychange"));
      const before = reads; await pause(350);
      assert(reads === before, "It kept reading while hidden");
      hidden = false; document.dispatchEvent(new Event("visibilitychange"));
      await until(() => reads > before, "It did not resume");
    } finally { window.setInterval = every; delete (document as { hidden?: boolean }).hidden; }
  });

  await check("skill tabs take arrow keys and an install is a toast", async (scope, render) => {
    let toasts: Array<{ title: string }> = [];
    const Capture = () => { toasts = useToasts().toasts; return null; };
    const skill = { id: "s", name: "Tidy", description: "Tidies", source: "local", status: "installed", content: "# Tidy" };
    let confirm: Confirm;
    await render(<ToastProvider><Capture /><SkillsDirectory /></ToastProvider>, { skills: [skill], view: "skills", refresh: async () => {},
      setConfirm: (value: Confirm) => { confirm = value; }, uninstallSkill: async () => {} }, { fetchSkillDetail: async () => "# Tidy", searchSkillCatalog: async () => ({ entries: [], errors: [] }), uninstallSkill: async () => {} });
    (await until(() => scope.querySelector<HTMLButtonElement>("[data-skill-row]"), "No skill row")).click();
    const tabs = await until(() => document.querySelector<HTMLElement>('.skill-inspect-modal [role="tablist"]'), "No tabs");
    const all = () => Array.from(tabs.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
    all()[0]!.focus();
    all()[0]!.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true })); await settle();
    await until(() => document.activeElement === all()[1] && all()[1]!.getAttribute("aria-selected") === "true" && all()[0]!.tabIndex === -1, "An arrow key did not move between tabs");
    const remove = Array.from(document.querySelectorAll<HTMLButtonElement>(".skill-inspect-modal button")).find((node) => /Uninstall/.test(node.textContent ?? ""));
    remove!.click(); await settle(); confirm?.onConfirm();
    await until(() => toasts.some((toast) => toast.title.includes("Tidy")), "Removing a skill showed no toast");
    assert(!scope.querySelector(".skills-notice"), "The message stays on the page");
  });

  await check("the MCP example can be copied", async (scope, render) => {
    let copied = "";
    const clipboard = Object.getOwnPropertyDescriptor(navigator, "clipboard");
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async (text: string) => { copied = text; } } });
    try {
      await render(<McpServersSettings />, { config: { mcpServers: [] } });
      button(scope, "Copy example")!.click();
      await until(() => button(scope, "Copied"), "Nothing says it was copied");
      assert(copied.startsWith('"mcpServers"'), "The wrong text was copied");
    } finally { if (clipboard) Object.defineProperty(navigator, "clipboard", clipboard); else delete (navigator as { clipboard?: unknown }).clipboard; }
  });

  await check("a server is added from the form, tested, and removed only after asking", async (scope, render) => {
    const added: unknown[] = [], tested: string[] = [], removed: string[] = [];
    let confirm: { onConfirm: () => void } | undefined;
    const mine = { name: "docs", transport: "stdio", detail: "docs-mcp", source: { scope: "user" }, enabled: true, status: { state: "offered" } };
    const shared = { ...mine, name: "team", source: { scope: "project" } };
    await render(<McpServersSettings />, { config: { mcpServers: [mine, shared] }, setConfirm: (next: typeof confirm) => { confirm = next; } },
      { mcpAdd: async (input: unknown) => { added.push(input); }, mcpRemove: async (name: string) => { removed.push(name); },
        mcpTest: async ({ name }: { name: string }) => { tested.push(name); return { ok: true, tools: [], durationMs: 1 }; } });
    button(scope, "Add server")!.click(); await settle();
    const form = scope.querySelector<HTMLFormElement>(".setting-form")!;
    const [name, target, variable] = Array.from(form.querySelectorAll("input"));
    assert(document.activeElement === name, "The form opens without its first field focused");
    fill(name!, "docs"); fill(target!, "npx -y tracker-mcp"); await settle();
    form.requestSubmit(); await settle();
    assert(!added.length && name!.getAttribute("aria-invalid") === "true", "A name already used was accepted");
    fill(name!, "tracker"); fill(variable!, "TRACKER_TOKEN"); await settle();
    form.requestSubmit();
    await until(() => tested.includes("tracker"), "A new server is not tested");
    assert(JSON.stringify(added) === JSON.stringify([{ name: "tracker", server: { command: "npx", args: ["-y", "tracker-mcp"], env: { TRACKER_TOKEN: "${env:TRACKER_TOKEN}" } } }]), `The form wrote ${JSON.stringify(added)}`);
    assert(!scope.querySelector('[aria-label="Remove team"]'), "A project's server can be removed from your settings");
    scope.querySelector<HTMLButtonElement>('[aria-label="Remove docs"]')!.click(); await settle();
    assert(!removed.length && confirm, "A server was removed without asking");
    confirm!.onConfirm(); await settle();
    assert(removed.join() === "docs", "Confirming did not remove the server");
  });

  await check("a server that asks for a sign-in offers one, waits for the browser, and can be called off or signed out", async (scope, render) => {
    let finish!: () => void;
    const calls: string[] = [];
    const server = { name: "tracker", transport: "http", detail: "https://mcp.example.com/mcp", source: { scope: "user" }, enabled: true, status: { state: "offered" } };
    const api = {
      mcpTest: async () => { calls.push("test"); return calls.includes("done") ? { ok: true, tools: ["search"], durationMs: 1 } : { ok: false, error: "It needs you to sign in.", signIn: true, durationMs: 1 }; },
      mcpSignIn: () => { calls.push("in"); return new Promise<void>((resolve) => { finish = resolve; }); },
      mcpSignOut: async () => { calls.push("out"); },
    };
    await render(<McpServersSettings />, { config: { mcpServers: [server] } }, api);
    assert(!button(scope, "Sign in"), "A sign-in is offered before the server asks for one");
    button(scope, "Test")!.click();
    await until(() => button(scope, "Sign in"), "A server that asks for a sign-in does not offer one");
    button(scope, "Sign in")!.click(); await settle();
    assert(scope.textContent!.includes("Finish signing in in your browser") && !button(scope, "Sign in"), "Nothing says the browser is waiting");
    button(scope, "Cancel")!.click(); await settle();
    assert(calls.includes("out"), "Waiting for the browser cannot be called off");
    calls.push("done"); finish();
    await until(() => scope.textContent!.includes("1 tool"), "The server is not tested once signed in");
    await render(<McpServersSettings />, { config: { mcpServers: [{ ...server, signedIn: true }] } }, api);
    assert(scope.textContent!.includes("Signed in"), "A signed-in server does not say so");
    button(scope, "Sign out")!.click(); await settle();
    assert(calls.filter((call) => call === "out").length === 2, "Sign out does nothing");
  });

  await check("old tool output is cleared only after asking, for the age that was chosen", async (scope, render) => {
    const cleared: number[] = [];
    let confirm: { detail?: string; onConfirm: () => void } | undefined;
    await render(<Troubleshooting />, { setConfirm: (next: typeof confirm) => { confirm = next; } },
      { isDesktop: true, getDiagnostics: async () => ({ log: [] }), storageUse: async () => ({ database: 5_000_000, reclaimable: 0, attachments: 0 }),
        clearToolOutput: async (days: number) => { cleared.push(days); return { steps: 12 }; } });
    await until(() => button(scope, "Clear…"), "Storage has no way to clear old tool output");
    const age = scope.querySelector<HTMLSelectElement>('[aria-label="Conversations not used for"]')!;
    age.value = "365"; age.dispatchEvent(new Event("change", { bubbles: true })); await settle();
    button(scope, "Clear…")!.click(); await settle();
    assert(!cleared.length && confirm?.detail?.includes("a year") && confirm.detail.includes("cannot be undone"), "Output was cleared without asking, or the question leaves out what it does");
    confirm!.onConfirm();
    await until(() => scope.textContent!.includes("Cleared 12 steps."), "It does not say what was cleared");
    assert(cleared.join() === "365", `Cleared for ${cleared.join()}`);
  });

  if (failures.length) throw new Error(`${failures.length} settings checks failed:\n- ${failures.join("\n- ")}`);
  console.log("Settings regressions passed");
}
