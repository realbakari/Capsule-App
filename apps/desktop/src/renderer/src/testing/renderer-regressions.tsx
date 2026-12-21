import { createRoot } from "react-dom/client";
import { runLandingRegressions } from "./landing-regressions";
import { useState } from "react";
import { ProjectActionDialog } from "../features/shell/ProjectActionDialog";
import { SkillsDirectory } from "../features/library/SkillsDirectory";
import { Inspector } from "../features/shell/Inspector";
import { runFilesRegressions } from "./files-regressions";
import { runReviewHunkRegressions } from "./review-hunk-regressions";
import { runMarkdownRegressions } from "./markdown-regressions";
import { runBackdropRegressions } from "./backdrop-regressions";
import { EmbeddedBrowser } from "../features/shell/EmbeddedBrowser";
import { Toasts } from "../features/toasts/Toasts";
import { ToastProvider, useToasts, type Toast } from "../lib/toasts";
import { PersistentTerminals, terminalTheme } from "../features/terminal/TerminalDock";
import { FileDiff } from "../features/shell/FileDiff";
import { PagedFileDiffs } from "../features/shell/PagedFileDiffs";
import { ContentSearch } from "../features/shell/ContentSearch";
import { TurnOutcome } from "../features/conversation/TurnOutcome";
import { RunEventLog } from "../features/conversation/RunEventLog";
import { TurnVerification } from "../features/conversation/TurnVerification";
import { Pet } from "../features/pet/Pet";
import { runUiPolishRegressions } from "./ui-polish-regressions";
import { runCommitControlRegressions, runGitPaletteRegressions } from "./commit-control-regressions";
import { runOwnershipRegressions } from "./ownership-regressions";
import { runScreenshotRegressions } from "./screenshot-regressions";
import { runRuntimeExtensionRegressions } from "./runtime-extension-regressions";
import { runInterfaceRegressions } from "./interface-regressions";
import { runPanelRegressions } from "./panel-regressions";
import { runSidebarNavigationRegressions } from "./sidebar-navigation-regressions";
import { runActivityRegressions, renderActivityPreview } from "./activity-regressions";
import { runNoticeRegressions } from "./notice-regressions";
import { runFeatureReviewRegressions } from "./feature-review-regressions";
import { runToastRegressions } from "./toast-regressions";
import { runProjectActionRegressions } from "./project-action-regressions";
import { runChannelRegressions, renderChannelPreview } from "./channel-regressions";
import { runComposerLayoutRegressions, runModelPickerRegressions } from "./composer-layout-regressions";
import { runDictationRegressions } from "./dictation-regressions";
import { runSurfaceRegressions } from "./surface-regressions";
import { SimulatorPane } from "../features/shell/SimulatorPane";
import { runSimulatorRegressions } from "./simulator-regressions";
import { runFollowupRegressions } from "./followup-regressions";
import { runBoardRegressions } from "./board-regressions";
import { runBestOfNRegressions } from "./best-of-n-regressions";
import { runMuseSettingsRegressions } from "./muse-settings-regressions";
import { runKeybindingsRegressions } from "./keybindings-regressions";
import { AnalyticsSettings } from "../features/settings/AnalyticsSettings";
import { runWebAccessRegressions } from "./web-access-regressions";
import { runOnboardingRegressions } from "./onboarding-regressions";
import { runWorktreeStorageRegressions } from "./worktree-storage-regressions";
import { WorktreeStorage } from "../features/settings/WorktreeStorage";
import { runNavigationRecoveryRegressions } from "./navigation-recovery-regressions";
import { runDraftAdmissionRegressions } from "./draft-admission-regressions";
import { runWorkspaceExtensionRegressions } from "./workspace-extension-regressions";
import { runComposerContextRegressions } from "./composer-context-regressions";
import { runComposerKeyboardRegressions } from "./composer-keyboard-regressions";
import { runSavedPreviewRegressions, runSavedPreviewLayoutRegressions, SavedDiffFixture, focusSavedPreview } from "./saved-preview-regressions";
import { ProjectMark } from "../features/shell/ProjectMark";
import { ChevronRightIcon } from "../features/shell/icons";
import { CapabilityDetails } from "../features/harness/CapabilityDetails";
import { MenuSelect } from "../features/shell/MenuSelect";
import { RunSummary } from "../features/conversation/RunSummary";
import { AgentModelPicker } from "../features/conversation/AgentModelPicker";
import { runDiscoveryRegressions } from "./discovery-regressions";
import { AgentControl } from "../features/harness/AgentControl";
import { Composer } from "../features/conversation/Composer";
import { ComposerTasks } from "../features/conversation/ComposerTasks";
import { TurnTranscript } from "../features/conversation/TurnTranscript";
import { Sidebar } from "../features/shell/Sidebar";
import { ProviderQuota } from "../features/library/ProviderQuota";
import { RuntimeModeRow } from "../features/settings/RuntimeModeRow";
import { Conversation } from "../features/conversation/Conversation";
import { ThreadAgents } from "../features/shell/ThreadAgents";
import { GATEWAY_CONNECTION_REQUIRED } from "../lib/harness-preflight";
import { WorkspaceProvider, useWorkspace as useRealWorkspace } from "../lib/workspace.js";
import { appearanceCssVars, modelFavoriteKey, DEFAULT_DARK_PALETTE, DEFAULT_LIGHT_PALETTE, DEFAULT_CAPSULE_SETTINGS, PRESET_HARNESSES, type Session, type Run, type RunEvent, type ChatMessage, type DiffFile } from "@capsule/shared";
import type { Skill, Agent, HarnessStatus, AttentionState } from "@capsule/shared";

declare global {
  interface Window {
    runLandingRegressions: typeof runLandingRegressions;
    testWorkspace: Record<string, unknown>;
    runPetRegressions: (motion: "reduce" | "no-preference") => Promise<string>;
    runRendererRegressions: () => Promise<string>;
    runSurfaceRegressions: typeof runSurfaceRegressions;
    renderComposerPreview: (resting: boolean, theme?: "dark" | "light") => Promise<void>;
    renderFilesPreview: (width: number, openFile: boolean, theme?: "light" | "dark") => Promise<void>;
    runDiffPreviewRegressions: () => Promise<void>;
    renderDiffPreview: (theme: "dark" | "light", scrolled: boolean) => Promise<void>;
    renderActivityPreview: (closing: boolean, theme: "dark" | "light") => Promise<void>;
    renderWorktreeStoragePreview: (theme: "dark" | "light") => Promise<void>;
    renderTurnDetailsPreview: (expanded: boolean, theme: "dark" | "light") => Promise<void>;
    renderChannelPreview: (surface: "channel" | "thread" | "members" | "empty" | "settings" | "mentions" | "reactions" | "harness" | "route" | "connecting" | "connection-error", theme: "dark" | "light") => Promise<void>;
    renderWorkspacePreview: (surface: "sidebar" | "quota" | "runtime", theme: "dark" | "light") => Promise<void>;
    renderSkillsPreview: (theme: "dark" | "light") => Promise<void>;
    renderSimulatorPreview: (theme: "dark" | "light") => Promise<void>;
    renderReportPreview: (theme: "dark" | "light") => Promise<void>;
    renderAgentControlsPreview: (theme: "dark" | "light") => Promise<void>;
  }
}

window.runSurfaceRegressions = runSurfaceRegressions;
window.runLandingRegressions = runLandingRegressions;

const ANSI_NAMES_FOR_TEST = ["black", "red", "green", "yellow", "blue", "magenta", "cyan", "white", "brightBlack", "brightRed", "brightGreen", "brightYellow", "brightBlue", "brightMagenta", "brightCyan", "brightWhite"];
function assert(condition: unknown, message: string): void {
  if (!condition) throw new Error(message);
}
function applyPreviewPalette(theme: "dark" | "light") {
  const root = document.documentElement;
  root.dataset.theme = theme;
  for (const [name, value] of Object.entries(appearanceCssVars(theme === "light" ? DEFAULT_LIGHT_PALETTE : DEFAULT_DARK_PALETTE))) root.style.setProperty(name, value);
  root.style.background = "var(--bg)";
}
async function until(check: () => unknown) {
  const deadline = Date.now() + 4000;
  while (!check()) {
    if (Date.now() > deadline) throw new Error(`Timed out: ${check.toString()}\n${document.body.textContent}`);
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}
function button(label: string) {
  const found = Array.from(document.querySelectorAll("button")).find((item) => item.textContent?.trim() === label);
  if (!found) throw new Error(`Missing button: ${label}`);
  return found;
}
function fill(selector: string, value: string) {
  const element = document.querySelector<HTMLInputElement | HTMLTextAreaElement>(selector);
  if (!element) throw new Error(`Missing input: ${selector}`);
  const prototype = element instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(prototype, "value")!.set!.call(element, value);
  element.dispatchEvent(new Event("input", { bubbles: true }));
}

function BrowserFixture({ onOpenExternal }: { onOpenExternal: (url: string) => void }) {
  const [address, setAddress] = useState("https://example.test/first");
  return <ToastProvider><EmbeddedBrowser address={address} onAddressChange={setAddress} localServers={[]} serversLoading={false} onOpenExternal={onOpenExternal} /><Toasts /></ToastProvider>;
}

let actualWorkspace: ReturnType<typeof useRealWorkspace>;
let actualToasts: Toast[] = [];
function CaptureWorkspace() { actualWorkspace = useRealWorkspace(); actualToasts = useToasts().toasts; return null; }

function ComposerContextFixture({ base }: { base: Record<string, unknown> }) {
  const [draft, setDraft] = useState("Please use $rev");
  const [skillId, setSkillId] = useState<string>();
  const [attachments, setAttachments] = useState<Array<{ name: string; path: string; size: number }>>([]);
  window.testWorkspace = { ...base, draft, setDraft, skillId, setSkillId, attachments,
    attachFiles: async (paths: string[]) => { setAttachments(paths.map((path) => ({ path, name: path.split("/").pop()!, size: 1 }))); return true; },
    removeAttachment: (path: string) => setAttachments((items) => items.filter((item) => item.path !== path)),
  };
  return <Composer />;
}

window.runPetRegressions = async (motion) => {
  const reduced = motion === "reduce";
  // Check the browser's actual media query, not a matchMedia mock: the CSS
  // engine must see the same preference as the assertions.
  assert(matchMedia(`(prefers-reduced-motion: ${motion})`).matches, `Companion motion preference was not emulated: ${motion}`);
  const root = createRoot(document.getElementById("root")!);
  const petApi = window.capsule;
  const animation = (selector: string, name: string) => {
    const element = document.querySelector(selector);
    assert(element, `Missing companion part: ${selector}`);
    const actual = getComputedStyle(element!).animationName;
    assert(actual === name, `${selector}: expected animation ${name}, got ${actual} (motion: ${motion})`);
  };
  // Reduced motion stills everything in the window; Pause motion stills the mascot.
  const still = (scope = ".pet *") => {
    for (const element of Array.from(document.querySelectorAll(scope))) {
      assert(getComputedStyle(element).animationName === "none", `Companion part still animated: ${element.getAttribute("class")} (motion: ${motion})`);
    }
  };
  const transformAt = (selector: string, time: number) => {
    const part = document.querySelector(selector)!;
    const track = part.getAnimations().find((item) => item instanceof CSSAnimation)!;
    track.pause(); track.currentTime = time;
    const value = getComputedStyle(part).transform;
    return { value, resume: () => track.play() };
  };
  const armAngle = (side: "left" | "right") => {
    const matrix = new DOMMatrix(getComputedStyle(document.querySelector(`.capsule-arm--${side}`)!).transform);
    return Math.atan2(matrix.b, matrix.a) * 180 / Math.PI;
  };
  const move = (target: Element) => target.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, clientX: 10, clientY: 10 }));
  localStorage.removeItem("capsule.pet.paused");
  let petReadFails = true;
  let petFocus = "";
  let petState: AttentionState | undefined = "running";
  let refreshPet = () => {};
  let voiceEvent: (payload: unknown) => void = () => {};
  let completeVoice: (text: string | undefined) => void = () => {};
  let spokenStatuses = 0;
  let cancelledVoice = 0;
  const expandedPet: boolean[] = [];
  const passthrough: boolean[] = [];
  window.capsule = {
    getPetState: async () => {
      if (petReadFails) throw new Error("offline");
      return { visible: true, summary: { state: petState, items: petState ? [{ sessionId: "pet-thread", title: "Example task", state: petState }] : [], counts: { running: 0, ready: 0, blocked: 0, "needs-input": 0, ...(petState ? { [petState]: 1 } : {}) } } };
    },
    on: (event: string, listener: (payload?: unknown) => void) => { if (event === "state") refreshPet = listener; if (event === "petVoice") voiceEvent = listener; return () => {}; }, rendererReady: async () => {},
    getPetVoiceStatus: async () => ({ inputAvailable: true, outputAvailable: true }),
    listenPetCommand: () => new Promise<string | undefined>(resolve => { completeVoice = resolve; voiceEvent({ phase: "listening" }); }),
    finishPetCommand: async () => {}, cancelPetVoice: async () => { cancelledVoice++; },
    speakPetStatus: async () => { spokenStatuses++; },
    setPetExpanded: async (value: boolean) => { expandedPet.push(value); },
    setPetPassthrough: async (value: boolean) => { passthrough.push(value); },
    focusSession: async (id: string) => { petFocus = id; }, togglePet: async () => false,
  } as unknown as typeof window.capsule;
  try {
    root.render(<Pet />);
    await until(() => document.body.textContent?.includes("Status unavailable"));
    (document.querySelector(".pet-body") as HTMLButtonElement).click();
    await until(() => expandedPet.includes(true));
    petReadFails = false; button("Retry status").click();
    await until(() => document.body.textContent?.includes("Example task"));
    for (const [selector, name] of [
      [".capsule-motion", "petFloat"], [".capsule-shadow", "petFloatShadow"],
      [".capsule-breathe", "petBreathe"], [".capsule-eyes", "petBlink"],
      [".capsule-arm-idle", "petTap"], [".capsule-scan", "petScan"], [".capsule-glyph--spin", "petSpin"],
    ] as const) {
      animation(selector, reduced ? "none" : name);
    }
    if (reduced) still();
    assert(!document.querySelector(".pet-tail, .pet-ear, .pet-leg"), "Animal parts remain in the capsule mascot");
    // Working has its own silhouette: arms in, a light band and a spinner.
    await until(() => armAngle("left") > 30);
    if (!reduced) {
      for (const [selector, a, b] of [[".capsule-motion", 0, 3650], [".capsule-breathe", 0, 1400], [".capsule-arm-idle", 0, 430]] as const) {
        const first = transformAt(selector, a);
        const second = transformAt(selector, b);
        assert(first.value !== second.value, `${selector} has no rendered motion`);
        second.resume();
      }
    }
    const originalMascot = document.querySelector(".pet-capsule");
    const eyes = document.querySelector(".capsule-eyes")!;
    const blink = eyes.getAnimations()[0];
    if (blink) { blink.pause(); blink.currentTime = 1000; }
    button("Greet").click();
    await until(() => document.querySelector(".pet--greeting"));
    animation(".capsule-reaction", reduced ? "none" : "petPlayGreet");
    animation(".capsule-shadow-reaction", reduced ? "none" : "petPlayGreetShadow");
    animation(".capsule-arm--right .capsule-arm-play", reduced ? "none" : "petPlayWave");
    // A gesture is a layer over the idle rig, not a replacement for it.
    animation(".capsule-breathe", reduced ? "none" : "petBreathe");
    if (reduced) still();
    button("Roll").click();
    await until(() => document.querySelector(".pet--roll"));
    animation(".capsule-reaction", reduced ? "none" : "petPlayRoll");
    animation(".capsule-shadow-reaction", reduced ? "none" : "petPlayRollShadow");
    const roll = document.querySelector(".capsule-reaction")!.getAnimations()[0];
    if (roll) roll.currentTime = 900;
    button("Roll").click();
    if (roll) await until(() => Number(roll.currentTime) < 300);
    assert(document.querySelector(".pet-capsule") === originalMascot, "Replaying a gesture replaced the mascot");
    assert(document.querySelector(".capsule-eyes") === eyes, "Replaying a gesture replaced the eyes");
    if (blink) assert(eyes.getAnimations()[0] === blink && blink.currentTime === 1000, "Gesture reset the blink phase");
    animation(".capsule-reaction", reduced ? "none" : "petPlayRoll");
    if (reduced) still();
    button("Bounce").click();
    await until(() => document.querySelector(".pet--bounce"));
    animation(".capsule-reaction", reduced ? "none" : "petPlayHop");
    animation(".capsule-shadow-reaction", reduced ? "none" : "petPlayHopShadow");
    if (!reduced) {
      const shadow = document.querySelector(".capsule-shadow-reaction")!;
      const track = shadow.getAnimations()[0]!;
      track.pause(); track.currentTime = 180;
      const grounded = Number(getComputedStyle(shadow).opacity);
      track.currentTime = 480;
      assert(Number(getComputedStyle(shadow).opacity) < grounded, "Jump shadow does not lighten at the apex");
      track.play();
    }
    if (reduced) still();
    button("Dance").click();
    await until(() => document.querySelector(".pet--dance"));
    animation(".capsule-reaction", reduced ? "none" : "petPlayDance");
    animation(".capsule-shadow-reaction", reduced ? "none" : "petPlayDanceShadow");
    animation(".capsule-arm--left .capsule-arm-play", reduced ? "none" : "petPlayDanceLeft");
    animation(".capsule-arm--right .capsule-arm-play", reduced ? "none" : "petPlayDanceRight");
    if (!reduced) {
      const dancer = document.querySelector(".capsule-reaction")!;
      const track = dancer.getAnimations()[0]!;
      track.pause(); track.currentTime = 450;
      const left = getComputedStyle(dancer).transform;
      track.currentTime = 900;
      assert(getComputedStyle(dancer).transform !== left, "Dance does not alternate its pose");
      track.play();
    } else still();
    (document.querySelector(".pet-voice summary") as HTMLElement).click();
    button("Talk").click();
    await until(() => document.body.textContent?.includes("Microphone on"));
    completeVoice("roll");
    await until(() => document.querySelector(".pet--roll"));
    await until(() => button("Talk"));
    button("Talk").click();
    await until(() => document.body.textContent?.includes("Microphone on"));
    completeVoice("write code and push it");
    await until(() => document.body.textContent?.includes("Try “dance”"));
    button("Read status").click();
    await until(() => spokenStatuses === 1);
    await until(() => !button("Talk").disabled);
    button("Talk").click();
    await until(() => document.body.textContent?.includes("Microphone on"));
    button("Stop").click();
    await until(() => cancelledVoice > 0);
    completeVoice("dance");
    await new Promise(resolve => setTimeout(resolve, 30));
    assert(!document.querySelector(".pet--dance"), "A cancelled command still triggered a gesture");
    button("Pause motion").click();
    await until(() => document.querySelector(".pet--paused"));
    still(".pet-capsule, .pet-capsule *");
    button("Resume motion").click();
    await until(() => !document.querySelector(".pet--paused"));
    animation(".capsule-glyph--spin", reduced ? "none" : "petSpin");
    if (reduced) still();
    (document.querySelector(".pet-tray-title")?.closest("button") as HTMLButtonElement).click();
    await until(() => petFocus === "pet-thread" && expandedPet.at(-1) === false);
    await until(() => !document.querySelector(".pet--bounce"));
    // With the tray closed, only the capsule and its controls take clicks.
    move(document.querySelector(".pet")!);
    await until(() => passthrough.at(-1) === true);
    move(document.querySelector(".pet-body")!);
    await until(() => passthrough.at(-1) === false);
    const expressions = new Set<string | null>();
    for (const state of [undefined, "running", "ready", "needs-input", "blocked"] as const) {
      petState = state; refreshPet();
      await until(() => document.querySelector(`.pet--${state ?? "idle"}`));
      expressions.add(document.querySelector(".capsule-mouth")!.getAttribute("d"));
      if (state && state !== "running") {
        await until(() => getComputedStyle(document.querySelector(".pet-caption")!).opacity === "1");
      }
    }
    assert(expressions.size === 5, "Attention states have indistinguishable expressions");
    // Needs you names the thread, and the caption opens it in one click.
    petState = "needs-input"; refreshPet();
    await until(() => document.querySelector(".pet--needs-input"));
    await until(() => armAngle("right") < -120);
    petFocus = "";
    const caption = document.querySelector<HTMLButtonElement>("button.pet-caption")!;
    assert(caption?.textContent?.includes("Needs you") && caption.textContent.includes("Example task"), "Needs you caption does not name the thread");
    caption.click();
    await until(() => petFocus === "pet-thread");
    const body = document.querySelector<HTMLButtonElement>(".pet-body")!;
    body.focus();
    await until(() => getComputedStyle(document.querySelector(".pet-chrome")!).opacity === "1");
    assert(getComputedStyle(button("Greet")).pointerEvents === "auto", "Keyboard focus does not reveal controls");
    body.click();
    await until(() => document.querySelector(".pet--open"));
    button("Greet").focus();
    button("Greet").dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    await until(() => !document.querySelector(".pet--open"));
    assert(document.activeElement === body, "Escape did not restore mascot focus");
    return `Companion regressions passed (${motion})`;
  } finally {
    root.unmount(); window.capsule = petApi; localStorage.clear();
  }
};

window.runRendererRegressions = async () => {
  const startedAt = performance.now();
  const phase = (name: string) => console.log(`Renderer phase: ${name} (${Math.round(performance.now() - startedAt)}ms)`);
  phase("controls");
  const host = document.getElementById("root")!;
  let root = createRoot(host);
  let modelChanges = 0;
  root.render(<MenuSelect ariaLabel="Panels" value="" options={[{ id: "a", label: "Files" }, { id: "b", label: "Review" }]} onChange={() => modelChanges++} />);
  await until(() => document.querySelector('[aria-label="Panels"]'));
  const panels = document.querySelector<HTMLButtonElement>('[aria-label="Panels"]')!;
  panels.click();
  await until(() => document.activeElement?.getAttribute("role") === "option");
  assert(document.activeElement?.textContent === "Files", "An action menu did not focus its first choice");
  document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  await until(() => !document.querySelector('[role="listbox"]'));
  assert(document.activeElement === panels && modelChanges === 0, "Closing a menu changed the value or lost focus");
  let openedFile = "";
  root.render(<><MenuSelect ariaLabel="Unavailable model" value="" options={[{ id: "x", label: "Example" }]} unavailableReason="Direct model is fixed at startup" onChange={() => modelChanges++} /><CapabilityDetails compact /><RunSummary label="Used tools" run={{ status: "failed" } as Run} touchedFiles={[{ path: "src/example.ts", action: "modified" }]} onOpenFile={(file) => { openedFile = file; }} /></>);
  await until(() => document.querySelector('[aria-label="Unavailable model"]'));
  (document.querySelector('[aria-label="Unavailable model"]') as HTMLButtonElement).click();
  assert(!document.querySelector('[role="listbox"]') && modelChanges === 0, "Unavailable model dispatched a change");
  assert(document.body.textContent?.includes("Failed") && !document.querySelector(".run-summary-done-badge"), "Failed activity still looks successful");
  const touchedFileButton = document.querySelector<HTMLButtonElement>('[aria-label="Open src/example.ts"]')!;
  assert(touchedFileButton.tagName === "BUTTON" && !touchedFileButton.parentElement?.closest("button"), "File chip is not an independent keyboard control");
  touchedFileButton.click();
  assert(openedFile === "src/example.ts" && document.querySelector('.run-summary-header')?.getAttribute("aria-expanded") === "false", "File chip toggled the work log instead of opening its file");
  const capability = document.querySelector("details")!;
  capability.open = true;
  capability.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  assert(!capability.open, "Capability popover did not dismiss with Escape");
  const pickerAgents = [{ id: "claude", name: "Claude Code" }, { id: "codex", name: "Codex" }] as Agent[];
  const pickerHarnesses: HarnessStatus[] = PRESET_HARNESSES.filter((preset) => pickerAgents.some((agent) => agent.id === preset.id)).map((preset) => ({ ...preset, runtimeRoute: "openclaw", readiness: "ready", acpxEnabled: true, dedicatedProjectIds: [], liveSessionIds: [], detail: "Ready" }));
  let selectedAgent = "", selectedModel = "";
  const pickerProps = { agents: pickerAgents, harnesses: pickerHarnesses, agentId: "claude", liveHarnessId: "claude", currentModel: "example", models: { currentModelId: "example", availableModels: [{ modelId: "example", name: "Example model" }] }, onAgent: (id: string) => { selectedAgent = id; }, onModel: (id: string) => { selectedModel = id; } };
  let favorites: string[] = [];
  const renderAvailablePicker = () => root.render(<AgentModelPicker {...pickerProps} favorites={favorites}
    onToggleFavorite={(modelId) => { favorites = [...favorites, modelFavoriteKey("claude", modelId)]; renderAvailablePicker(); }}
    availability={{ state: "available", detail: "Reported by the live session" }} />);
  renderAvailablePicker();
  await until(() => document.querySelector('[aria-label="Agent and model"]'));
  const pickerTrigger = document.querySelector<HTMLButtonElement>('[aria-label="Agent and model"]')!;
  assert(pickerTrigger.textContent?.includes("Example model"), "Combined picker omitted the current model");
  pickerTrigger.click();
  await until(() => document.querySelector('[data-model-choice]'));
  document.querySelector<HTMLButtonElement>('[data-model-choice]')!.click();
  await until(() => selectedModel === "example" && !document.querySelector('.agent-model-picker'));
  assert(document.activeElement === pickerTrigger, "Model selection lost keyboard focus");
  pickerTrigger.click(); await until(() => document.querySelector('.agent-model-picker'));
  document.querySelector('[aria-label="Search models"]')!.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true }));
  assert(document.activeElement?.hasAttribute("data-model-choice"), "Picker keyboard navigation did not focus a model");
  document.querySelector<HTMLButtonElement>('[aria-label="Favorite Example model"]')!.click();
  await until(() => document.querySelector('[aria-label="Unfavorite Example model"]'));
  const agentRow = document.querySelector<HTMLButtonElement>('.agent-model-picker [aria-label="Codex"]')!;
  agentRow.click();
  assert(agentRow.disabled && selectedAgent === "", "Picker replaced a running agent's identity");
  root.render(<AgentModelPicker {...pickerProps} models={undefined} currentModel="" availability={{ state: "unavailable", detail: "Direct mode cannot change live models." }} />);
  await until(() => pickerTrigger.textContent?.includes("Claude Code"));
  assert(document.querySelector('.agent-model-picker')?.textContent?.includes("Direct mode cannot change live models"), "Unavailable model has no explanation");
  document.querySelector('.agent-model-picker')!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
  await until(() => !document.querySelector('.agent-model-picker'));
  assert(document.activeElement === pickerTrigger, "Escape did not restore picker focus");
  const signedOut = "Codex CLI is not authenticated. Run `codex login` and try again.";
  const allHarnesses: HarnessStatus[] = PRESET_HARNESSES.map((preset) => ({ ...preset, runtimeRoute: "direct", readiness: preset.id === "codex" ? "needs_login" : "ready", binaryPath: "/fixture/agent", acpxEnabled: false, dedicatedProjectIds: [], liveSessionIds: [], detail: preset.id === "codex" ? signedOut : "Installed" }));
  root.render(<AgentModelPicker key="all-harnesses" {...pickerProps} agents={[]} harnesses={allHarnesses} models={undefined} liveHarnessId={undefined} availability={{ state: "unavailable", detail: "Start an agent" }} />);
  await until(() => document.querySelector('[aria-label="Agent and model"]') !== pickerTrigger);
  document.querySelector<HTMLButtonElement>('[aria-label="Agent and model"]')!.click();
  await until(() => document.querySelector('[aria-label="All agents"]'));
  assert(document.querySelector('.agent-model-rail [aria-label="Codex"]')?.getAttribute("title") === `Codex: Unavailable. ${signedOut}`, "A signed-out agent on the rail does not say why it is unavailable");
  document.querySelector<HTMLButtonElement>('[aria-label="All agents"]')!.click();
  await until(() => document.querySelectorAll('[data-harness-choice]').length === allHarnesses.length);
  assert(document.querySelector('.agent-model-picker')?.textContent?.includes("Codex") && document.querySelector('.agent-model-picker')?.textContent?.includes("Muse"), "Actual harnesses disappeared with the cached agent list");
  assert(document.querySelectorAll('.agent-model-picker nav button').length <= 6, "Harness rail grows without a bound");
  document.querySelector('[aria-label="Search agents"]')!.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true }));
  assert(document.activeElement?.hasAttribute("data-harness-choice"), "Harness list is not keyboard navigable");
  const originalWorkspace = window.testWorkspace;
  const configCalls: unknown[][] = [];
  let rejectSetting!: (reason: Error) => void;
  let settingError = "", configRefreshes = 0;
  window.testWorkspace = { ...originalWorkspace, api: { isDesktop: true, setHarnessConfig: (...args: unknown[]) => {
    configCalls.push(args); return new Promise((_resolve, reject) => { rejectSetting = reject; });
  } }, refreshHarnessStatus: async () => { configRefreshes++; }, setNotice: (error: string) => { settingError = error; } };
  const effortOption = { id: "effort_wire_id", name: "Reasoning", currentValue: "medium", choices: [{ value: "medium", name: "Medium" }, { value: "high", name: "High" }] };
  const effortRow = (name: string) => Array.from(document.querySelectorAll<HTMLButtonElement>('[aria-label="Reasoning effort"] [role="radio"]')).find((item) => item.textContent === name)!;
  root.render(<AgentControl sessionId="configured-thread" option={effortOption} label="Reasoning effort" />);
  await until(() => document.querySelector('[aria-label="Reasoning effort"] [role="radio"]'));
  effortRow("High").click();
  await until(() => configCalls.length === 1);
  assert(JSON.stringify(configCalls[0]) === JSON.stringify(["configured-thread", "effort_wire_id", "high"]), "Composer did not use the reported setting ID");
  assert(effortRow("Medium").getAttribute("aria-checked") === "true" && effortRow("High").getAttribute("aria-checked") === "false", "Unconfirmed effort was shown as selected");
  effortRow("High").click();
  assert(configCalls.length === 1, "A pending setting allowed another write");
  rejectSetting(new Error("Agent rejected this effort"));
  await until(() => configRefreshes === 1 && settingError.includes("Agent rejected"));
  root.render(<AgentControl sessionId="configured-thread" option={{ ...effortOption, currentValue: "high" }} label="Reasoning effort" disabled />);
  await until(() => effortRow("High")?.getAttribute("aria-checked") === "true");
  effortRow("Medium").click();
  assert(configCalls.length === 1 && effortRow("Medium").getAttribute("aria-disabled") === "true", "Busy control allowed another mutation");
  window.testWorkspace = { ...window.testWorkspace, api: { isDesktop: false } };
  root.render(<AgentControl sessionId="configured-thread" option={effortOption} label="Reasoning effort" />);
  await until(() => effortRow("Medium")?.getAttribute("aria-checked") === "true");
  effortRow("High").click();
  assert(configCalls.length === 1 && effortRow("High").title.includes("desktop"), "Remote viewer exposed agent mutation");
  window.testWorkspace = originalWorkspace;
  await runDiscoveryRegressions(root);
  let closes = 0;
  let saves = 0;
  let finishSave!: (result: { saved: true } | { saved: false; error: string }) => void;
  root.render(<ProjectActionDialog action={{ id: "", name: "Tests", command: "node --test" }}
    onClose={() => { closes += 1; }}
    onSave={() => { saves += 1; return new Promise((resolve) => { finishSave = resolve; }); }} />);
  await until(() => document.querySelector("form"));
  fill('input[placeholder="http://localhost:5173"]', "javascript:alert(1)");
  await until(() => document.querySelector<HTMLInputElement>('input[placeholder="http://localhost:5173"]')?.value === "javascript:alert(1)");
  button("Save action").click();
  await until(() => document.querySelector('[role="alert"]'));
  assert(saves === 0, "Invalid preview URL reached save");
  fill('input[placeholder="http://localhost:5173"]', "localhost:5173");
  await new Promise((resolve) => setTimeout(resolve, 10));
  button("Save action").click();
  await until(() => saves === 1);
  document.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  assert(saves === 1, "A double submission made two saves");
  finishSave({ saved: false, error: "Saving denied by the host" });
  await until(() => document.body.textContent?.includes("Saving denied by the host"));
  assert(closes === 0, "Failed save discarded the editor");
  assert(document.querySelector<HTMLTextAreaElement>("textarea")?.value === "node --test", "Failed save lost the command");
  button("Save action").click(); await until(() => saves === 2);
  finishSave({ saved: true }); await until(() => closes === 1);
  root.unmount(); root = createRoot(host);

  const skill: Skill = { id: "owner/repo/review", name: "Review fixture", description: "Fixture guidance", source: "owner/repo", status: "available", requirements: [], permissions: {} };
  let searches = 0;
  let installs = 0;
  const attachments: string[] = [];
  const views: string[] = [];
  let finishInstall!: (value: Skill) => void;
  window.testWorkspace = {
    api: { isDesktop: true }, skills: [], projectId: "project", sessionId: "thread", view: "skills",
    setSkillId: (id: string | undefined) => { attachments.push(id ?? "(none)"); window.testWorkspace.skillId = id; }, setView: (view: string) => views.push(view),
    searchSkillCatalog: async (query: string, force: boolean) => {
      searches += 1;
      if (query === "unavailable") throw new Error(force ? "Unexpected cache bypass" : "Search failed");
      if (searches === 1) throw new Error("Catalog offline");
      return { entries: [{ ...skill, url: "https://github.com/owner/repo/tree/main/review" }], errors: [], fetchedAt: Date.now() };
    },
    fetchSkillDetail: async () => "# Fixture instructions",
    installSkill: async (input: Skill) => {
      installs += 1;
      assert(input.content === "# Fixture instructions", "The detail install omitted its document");
      if (installs === 1) throw new Error("Install denied by the host");
      return new Promise<Skill>((resolve) => { finishInstall = resolve; });
    },
  };
  root.render(<SkillsDirectory />);
  await until(() => document.body.textContent?.includes("Marketplace"));
  assert(!document.body.textContent?.includes("Packs") && !document.body.textContent?.includes("Plugins"), "The skills library still offers packs or plugins");
  button("Marketplace").click();
  await until(() => document.body.textContent?.includes("Catalog offline"));
  button("Retry").click();
  await until(() => document.body.textContent?.includes("Review fixture"));
  assert(searches === 2, "Catalog Retry did not fetch again");
  fill(".skills-search-input", "unavailable");
  await until(() => document.body.textContent?.includes("Search failed"));
  assert(!document.querySelector(".skill-catalog-main, .skill-feature"), "Previous results remained actionable after a failed search");
  fill(".skills-search-input", "");
  await until(() => document.querySelector(".skill-catalog-main"));
  document.querySelector<HTMLButtonElement>(".skill-catalog-main")!.click();
  await until(() => document.querySelector(".skill-markdown-rendered")?.textContent?.includes("Fixture instructions"));
  button("Install and attach").click();
  await until(() => document.body.textContent?.includes("Install denied by the host"));
  assert(attachments.length === 0 && views.length === 0, "A rejected install attached or navigated");
  assert(document.querySelector('[role="dialog"]'), "Failed install closed its detail");
  button("Install and attach").click(); await until(() => installs === 2);
  assert(button("Install and attach").disabled, "Install can be repeated while pending");
  assert(attachments.length === 0, "Attached before persistence completed");
  finishInstall({ ...skill, content: "# Fixture instructions", status: "installed" });
  await until(() => attachments.length === 1);
  assert(attachments[0] === skill.id && views[0] === "chat", "Successful install did not attach to the chat");
  root.unmount();
  root = createRoot(host);
  const onDisk = (id: string, name: string, source: string, tags: string[] = ["global", "claude"]): Skill => ({ id, name, description: `${name} guidance`, source, status: "installed", requirements: [], permissions: {}, content: `# ${name}`, location: `/skills/${id}/SKILL.md`, managedExternally: true, tags });
  window.testWorkspace.skillId = undefined;
  window.testWorkspace.skills = [
    { ...skill, status: "installed", content: "# Fixture instructions" },
    onDisk("global:claude:lint", "lint", "Claude Code"),
    onDisk("global:codex:lint", "lint", "Codex", ["global", "codex"]),
    onDisk("global:agents:a11y", "Accessibility (a11y) Audit", "Agent Skills", ["global", "agents"]),
    { ...skill, id: "owner/repo/old", name: "Removed fixture", status: "available" },
  ];
  const skillStyles = document.getElementById("composer-test-styles") as HTMLStyleElement;
  skillStyles.media = "all";
  root.render(<SkillsDirectory />);
  await until(() => document.querySelectorAll(".installed-skill-row").length === 4);
  assert(button("Installed 4"), "The Installed count does not match the one list it heads");
  assert(!Array.from(document.querySelectorAll("button")).some((item) => item.textContent?.trim() === "Attach"), "Every row still repeats an Attach button");
  const sources = Array.from(document.querySelectorAll(".installed-skill-source")).map((item) => item.textContent);
  assert(sources.length === 2 && sources.includes("Claude Code") && sources.includes("Codex"), `Only equally named skills should name their source: ${sources.join(",")}`);
  const longName = Array.from(document.querySelectorAll<HTMLElement>(".installed-skill-name")).find((item) => item.textContent?.startsWith("Accessibility"))!;
  assert(getComputedStyle(longName).textOverflow === "ellipsis" && longName.scrollWidth <= longName.clientWidth + 1, "A skill name is cut off in its row");
  skillStyles.media = "not all";
  fill(".skills-search-input", "lint");
  await until(() => document.querySelectorAll(".installed-skill-row").length === 2);
  document.querySelector<HTMLInputElement>(".skills-search-input")!.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
  assert(document.activeElement === document.querySelector(".installed-skill-row"), "Down from search does not reach the first skill");
  (document.activeElement as HTMLButtonElement).click();
  await until(() => document.querySelector('[role="dialog"]'));
  assert(document.querySelector(".skill-modal-meta")?.textContent?.includes("/skills/global:claude:lint"), "Detail does not say where the skill lives");
  assert(!Array.from(document.querySelectorAll("button")).some((item) => item.textContent?.trim() === "Uninstall"), "A skill another CLI owns offers Uninstall");
  document.querySelector<HTMLElement>('[role="dialog"]')!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  await until(() => !document.querySelector('[role="dialog"]'));
  assert(document.activeElement?.classList.contains("installed-skill-row"), "Closing the detail lost the row's focus");
  (document.activeElement as HTMLButtonElement).click();
  await until(() => document.querySelector('[role="dialog"]'));
  button("Attach to message").click();
  await until(() => attachments.length === 2);
  assert(attachments[1] === "global:claude:lint" && !document.querySelector('[role="dialog"]'), "Attach from the detail did not attach and close");
  root.unmount();
  root = createRoot(host);
  root.render(<SkillsDirectory />);
  await until(() => document.querySelector(".installed-skill-attached"));
  document.querySelector<HTMLButtonElement>(".installed-skill-row .installed-skill-attached")!.closest("button")!.click();
  await until(() => document.querySelector('[role="dialog"]'));
  button("Remove from message").click();
  await until(() => attachments.length === 3);
  assert(attachments[2] === "(none)", "An attached skill has no way to be removed from the detail");
  root.unmount();
  root = createRoot(host);
  const desktopSearches = searches;
  window.testWorkspace.api = { isDesktop: false };
  root.render(<SkillsDirectory />);
  await until(() => document.body.textContent?.includes("Marketplace"));
  button("Marketplace").click();
  await until(() => document.body.textContent?.includes("computer running Capsule"));
  assert(searches === desktopSearches, "A paired device fetched the catalog it cannot install from");
  root.unmount();
  root = createRoot(host);
  const writes: Array<{ projectId: string; path: string; contents: string; root: string }> = [];
  let finishWrite!: (value: { revision: string }) => void;
  const preview = (name: string) => ({ path: name, kind: "text", contents: name === "empty.md" ? "" : name === "guide.md" ? "# Guide\n\nRead **this**.\n" : `contents ${name}`, revision: "original", size: 10, truncated: false });
  let finishPreview!: (value: ReturnType<typeof preview>) => void;
  const previewRoots: string[] = [];
  let pendingFileSearch!: (value: unknown) => void;
  let failFileSearch = true;
  let treeReads = 0;
  const treeFiles = Array.from({ length: 300 }, (_, index) => ({
    path: `file-${index}.ts`, type: "file", get name() { treeReads += 1; return `file-${index}.ts`; },
  }));
  window.testWorkspace = {
    project: { id: "owner-a", name: "Owner A", workingDirectory: "/fixture/a" }, projectId: "owner-a",
    session: { id: "thread-a" }, files: treeFiles, steps: [], artifacts: [], harnesses: [], harnessSessions: [],
    setInspectorTab: () => {}, inspectorTab: "files", settings: {}, requestedFile: { path: "first.txt", root: "/fixture/a", projectId: "owner-a", sessionId: "thread-a" },
    setInspectorOpen: () => {},
    clearRequestedFile: () => { window.testWorkspace.requestedFile = undefined; },
    api: {
      listFiles: async () => treeFiles,
      previewFile: async (_project: string, name: string, root: string) => { previewRoots.push(root); return name === "late.txt" ? new Promise((resolve) => { finishPreview = resolve; }) : preview(name); },
      searchFiles: async (_project: string, query: string) => {
        if (query === "slow") return new Promise((resolve) => { pendingFileSearch = resolve; });
        if (query === "retry" && failFileSearch) throw new Error("Search unavailable");
        return [{ path: `${query}.ts`, name: `${query}.ts`, type: "file" }];
      },
      writeFile: async (projectId: string, filePath: string, contents: string, options: { root: string }) => {
        writes.push({ projectId, path: filePath, contents, root: options.root });
        return new Promise((resolve) => { finishWrite = resolve; });
      },
    },
  };
  root.render(<Inspector />);
  await until(() => document.querySelector(".file-preview-code"));
  // This ownership/memoization fixture needs both panes. Compact navigation
  // and real stylesheet geometry are exercised separately below.
  document.querySelector<HTMLElement>(".panel-inspector")!.style.minWidth = "520px";
  if (!document.querySelector(".panel-file-tree-pane")) {
    document.querySelector<HTMLButtonElement>('[aria-label="Toggle workspace tree"]')!.click();
  }
  button("Edit").click(); await until(() => document.querySelector(".file-editor-area"));
  await until(() => document.querySelectorAll(".panel-tree-item").length >= 300);
  treeReads = 0;
  fill(".file-editor-area", "owned edit");
  await until(() => document.querySelector<HTMLTextAreaElement>(".file-editor-area")?.value === "owned edit");
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert(treeReads === 0, `Typing rebuilt the file tree (${treeReads} entry reads)`);
  window.testWorkspace = { ...window.testWorkspace, projectId: "owner-b", project: { id: "owner-b", name: "Owner B", workingDirectory: "/fixture/b" }, session: { id: "thread-b" }, requestedFile: { path: "second.txt", root: "/fixture/b", projectId: "owner-b", sessionId: "thread-b" } };
  root.render(<Inspector />);
  await until(() => writes.length === 1 && document.body.textContent?.includes("contents second.txt"));
  assert(writes[0]?.projectId === "owner-a" && writes[0]?.root === "/fixture/a" && writes[0]?.path === "first.txt" && writes[0]?.contents === "owned edit", "Navigation moved the pending save to another project");
  finishWrite({ revision: "saved-a" });
  window.testWorkspace.requestedFile = { path: "late.txt", root: "/fixture/b", projectId: "owner-b", sessionId: "thread-b" };
  root.render(<Inspector />); await until(() => Boolean(finishPreview));
  window.testWorkspace = { ...window.testWorkspace, projectId: "owner-c", project: { id: "owner-c", name: "Owner C", workingDirectory: "/fixture/c" }, session: { id: "thread-c" }, requestedFile: { path: "current.txt", root: "/fixture/c", projectId: "owner-c", sessionId: "thread-c" } };
  root.render(<Inspector />); await until(() => document.body.textContent?.includes("contents current.txt"));
  finishPreview(preview("late.txt"));
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert(!document.body.textContent?.includes("contents late.txt"), "Late preview crossed the folder boundary");
  window.testWorkspace = { ...window.testWorkspace, project: { id: "owner-c", name: "Owner C", workingDirectory: "/fixture/c", extraFolders: ["/fixture/extra"] } };
  root.render(<Inspector />);
  await until(() => document.querySelector(".files-roots"));
  button("extra").click(); await until(() => document.querySelector(".files-roots .active")?.textContent === "extra");
  window.testWorkspace.requestedFile = { path: "linked.txt", root: "/fixture/c", projectId: "owner-c", sessionId: "thread-c" };
  root.render(<Inspector />);
  await until(() => document.body.textContent?.includes("contents linked.txt"));
  assert(previewRoots.at(-1) === "/fixture/c", "Chat file link was resolved in the inspector's other folder");
  fill(".panel-tree-search", "ready");
  await until(() => document.querySelector('.panel-tree-item[title="ready.ts"]'));
  fill(".panel-tree-search", "slow");
  await until(() => Boolean(pendingFileSearch) && !document.querySelector('.panel-tree-item[title="ready.ts"]'));
  fill(".panel-tree-search", "newer");
  await until(() => document.querySelector('.panel-tree-item[title="newer.ts"]'));
  pendingFileSearch([{ path: "stale.ts", name: "stale.ts", type: "file" }]);
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert(!document.querySelector('.panel-tree-item[title="stale.ts"]'), "Old file filter replaced the current query");
  fill(".panel-tree-search", "retry");
  await until(() => document.querySelector('[role="alert"]')?.textContent?.includes("Search unavailable"));
  assert(!document.body.textContent?.includes("No matching files"), "Search failure looked like empty results");
  failFileSearch = false; document.querySelector<HTMLButtonElement>('[role="alert"] button')!.click();
  await until(() => document.querySelector('.panel-tree-item[title="retry.ts"]'));
  const requestGuide = (path: string) => {
    window.testWorkspace.requestedFile = { path, root: "/fixture/c", projectId: "owner-c", sessionId: "thread-c" };
    root.render(<Inspector />);
  };
  requestGuide("empty.md");
  await until(() => document.querySelector(".panel-empty-file-state")?.textContent?.includes("This file is empty"));
  button("Start editing").click();
  await until(() => document.querySelector('[aria-label="Edit empty.md"]'));
  requestGuide("guide.md");
  await until(() => document.querySelector(".file-markdown .md-h")?.textContent === "Guide");
  document.querySelector<HTMLButtonElement>('[aria-label="Show Markdown source"]')!.click();
  await until(() => document.querySelector(".file-preview-code")?.textContent?.includes("# Guide"));
  document.querySelector<HTMLButtonElement>('[aria-label="Preview Markdown"]')!.click();
  await until(() => document.querySelector(".file-markdown strong")?.textContent === "this");
  requestGuide("guide.md:3");
  await until(() => document.querySelector(".file-preview-code"));
  assert(!document.querySelector(".file-markdown"), "A line link opened a rendered document");
  root.unmount(); root = createRoot(host);
  const external: string[] = [];
  const registered: Array<number | undefined> = [];
  const browserGrants: Array<[string, boolean]> = [];
  let copiedBrowserImage = 0;
  let captureFails = false;
  window.testWorkspace = {
    session: { id: "browser-a", harnessId: "grok", openclawSessionKey: "direct:acp:grok:browser", harnessState: "waiting" },
    agentId: "grok", harnesses: [{ id: "grok", runtimeRoute: "direct" }],
    api: {
      registerBrowserView: async (id?: number) => { registered.push(id); },
      setBrowserControl: async (id: string, enabled: boolean) => { browserGrants.push([id, enabled]); },
      copyBrowserScreenshot: async (id: number) => { assert(id === 1, "Screenshot used another page"); if (captureFails) throw new Error("Capture unavailable"); copiedBrowserImage++; },
    },
  };
  root.render(<BrowserFixture onOpenExternal={(url) => external.push(url)} />);
  await until(() => document.querySelector("webview"));
  const guest = document.querySelector("webview")!;
  Object.assign(guest, { canGoBack: () => true, canGoForward: () => false, getURL: () => "https://example.test/committed", getTitle: () => "Fixture", getWebContentsId: () => 1, getZoomFactor: () => 1, isDevToolsOpened: () => false });
  assert(document.querySelector<HTMLButtonElement>('button[aria-label="Capture screenshot"]')?.disabled, "Screenshot was enabled before guest readiness");
  guest.dispatchEvent(new Event("dom-ready"));
  await until(() => !document.querySelector<HTMLButtonElement>('button[aria-label="Capture screenshot"]')?.disabled);
  document.querySelector<HTMLButtonElement>('button[aria-label="Capture screenshot"]')!.click();
  await until(() => copiedBrowserImage === 1 && document.body.textContent?.includes("Screenshot copied to clipboard"));
  captureFails = true;
  document.querySelector<HTMLButtonElement>('button[aria-label="Capture screenshot"]')!.click();
  await until(() => document.body.textContent?.includes("Could not copy the screenshot: Capture unavailable"));
  document.querySelector<HTMLElement>('.browser-controls > summary')!.click();
  await until(() => document.querySelector<HTMLDetailsElement>('.browser-controls')!.open);
  button("Allow agent control").click();
  await until(() => document.body.textContent?.includes("Turn off agent control"));
  assert(browserGrants[0]?.[0] === "browser-a" && browserGrants[0]?.[1] === true, "Browser access was not granted to its thread");
  assert(guest.getAttribute("webpreferences")?.includes("nodeIntegration=false"), "Guest integration flag was not a boolean string");
  const browserStyles = document.getElementById("composer-test-styles") as HTMLStyleElement;
  browserStyles.media = "all";
  const browserPane = document.querySelector<HTMLElement>('.panel-browser-pane')!;
  browserPane.style.width = "400px"; browserPane.style.height = "420px";
  await new Promise((resolve) => requestAnimationFrame(resolve));
  assert(document.querySelector('.preview-actions-cluster')!.getBoundingClientRect().right <= browserPane.getBoundingClientRect().right + 1, "Narrow browser toolbar overflowed");
  const chrome = document.querySelector<HTMLElement>('.preview-chrome-row')!;
  const openHeight = chrome.getBoundingClientRect().height;
  document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  await until(() => !document.querySelector<HTMLDetailsElement>('.browser-controls')!.open);
  assert(chrome.getBoundingClientRect().height === openHeight && openHeight < 90, `Browser permission details consumed page height: open=${openHeight}, closed=${chrome.getBoundingClientRect().height}, text=${getComputedStyle(document.documentElement).fontSize}`);
  assert(!document.querySelector('.browser-access-row'), "Browser still reserves a full row for permission details");
  browserStyles.media = "not all";
  guest.dispatchEvent(Object.assign(new Event("did-navigate"), { url: "https://example.test/committed", isMainFrame: true }));
  await until(() => document.querySelector<HTMLInputElement>('.browser-address-input')?.value === "https://example.test/committed" || document.querySelector<HTMLInputElement>('input')?.value === "https://example.test/committed");
  document.querySelector<HTMLButtonElement>('button[title="Open in system browser"]')!.click();
  assert(external[0] === "https://example.test/committed", "External open used the initial URL instead of the committed page");
  assert(guest.getAttribute("src") === "https://example.test/first", "A committed navigation reset the guest src");
  guest.dispatchEvent(Object.assign(new Event("did-fail-load"), { errorCode: -105, errorDescription: "Subframe failed", isMainFrame: false }));
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert(!document.body.textContent?.includes("Subframe failed"), "A subframe error replaced the working page");
  guest.dispatchEvent(Object.assign(new Event("did-fail-load"), { errorCode: -102, errorDescription: "ERR_CONNECTION_REFUSED", validatedURL: "http://localhost:4321/", isMainFrame: true }));
  await until(() => document.querySelector(".browser-error")?.textContent?.includes("Could not open localhost:4321: nothing is answering there."));
  assert(!document.querySelector(".browser-error")?.textContent?.includes("ERR_"), "A page load failure showed a network code instead of a reason");
  guest.dispatchEvent(new Event("did-start-loading"));
  await until(() => !document.querySelector(".browser-error"));
  guest.dispatchEvent(new Event("did-stop-loading"));
  document.querySelector<HTMLButtonElement>('button[title="More options"]')!.click();
  await until(() => document.querySelector('.preview-more-menu[role="menu"]'));
  const menuItems = Array.from(document.querySelectorAll('.preview-more-menu[role="menu"] .preview-menu-item'), (item) => item.textContent?.replace(/(⌘|Ctrl\+)F$/, "").trim());
  assert(JSON.stringify(menuItems) === JSON.stringify(["Find on page", "Hard reload", "Open DevTools", "Clear cache", "Clear cookies and site data"]), `Browser menu repeats other controls: ${JSON.stringify(menuItems)}`);
  document.querySelector<HTMLButtonElement>('button[title="More options"]')!.click();
  // A new tab is the way home: the local-servers page.
  document.querySelector<HTMLButtonElement>('button[aria-label="New tab"]')!.click(); await until(() => !document.querySelector("webview"));
  fill('.preview-address-input', "https://example.test/first");
  await until(() => document.querySelector<HTMLInputElement>('.preview-address-input')?.value === "https://example.test/first");
  document.querySelector('.preview-address-input')!.closest('form')!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  await until(() => document.querySelector("webview"));
  const remounted = document.querySelector("webview")!;
  Object.assign(remounted, { canGoBack: () => true, canGoForward: () => false, getURL: () => "https://example.test/returned", getTitle: () => "Returned", getWebContentsId: () => 2, getZoomFactor: () => 1 });
  remounted.dispatchEvent(new Event("dom-ready"));
  remounted.dispatchEvent(Object.assign(new Event("did-navigate"), { url: "https://example.test/returned", isMainFrame: true }));
  await until(() => registered.includes(2) && document.querySelector<HTMLInputElement>('.preview-address-input')?.value === "https://example.test/returned");
  assert(registered.includes(undefined), "Browser home retained the old guest registration");
  root.unmount();
  assert(browserGrants.some(([id, allowed]) => id === "browser-a" && !allowed), "Closing the Browser left agent control enabled");
  root = createRoot(host);
  let serverRetries = 0;
  const savedRecents = localStorage.getItem("capsule.browser.recents");
  localStorage.setItem("capsule.browser.recents", JSON.stringify([
    { url: "http://localhost:3000/", title: "Keep me", lastUsedAt: new Date().toISOString() },
    { url: "http://localhost:5173/", title: "Forget me", lastUsedAt: new Date().toISOString() },
  ]));
  root.render(<EmbeddedBrowser address="" onAddressChange={() => {}} localServers={[]} serversLoading={false}
    serversError="Discovery unavailable" onRetryServers={() => { serverRetries += 1; }} onOpenExternal={() => {}} />);
  await until(() => document.querySelector('[role="alert"]'));
  assert(!document.body.textContent?.includes("No local servers are running"), "Discovery failure was presented as an empty scan");
  button("Retry").click(); assert(serverRetries === 1, "Server discovery Retry did nothing");
  document.querySelector<HTMLButtonElement>('button[aria-label="Remove Forget me from recently used"]')!.click();
  await until(() => !document.body.textContent?.includes("Forget me"));
  assert(document.body.textContent?.includes("Keep me") && !localStorage.getItem("capsule.browser.recents")?.includes("5173"), "Removing a recent address did not forget only that address");
  if (savedRecents === null) localStorage.removeItem("capsule.browser.recents"); else localStorage.setItem("capsule.browser.recents", savedRecents);
  root.unmount(); root = createRoot(host);

  const largeFile: DiffFile = { path: "large.ts", status: "modified", binary: false, additions: 20_000, deletions: 0, hunks: [{
    header: "@@ -0,0 +1,20000 @@", oldStart: 0, newStart: 1, lines: Array.from({ length: 20_000 }, (_, index) => ({ kind: "add", text: `const value${index} = ${index};`, newLine: index + 1 })),
  }] };
  const notes: Array<[string, number, string]> = [];
  root.render(<FileDiff file={largeFile} split={false} onAddComment={(...args) => notes.push(args)} />);
  await until(() => document.querySelectorAll(".diff-row--add").length === 160);
  button("Next").click();
  await until(() => document.querySelector(".diff-row--add .diff-gutter-add-btn")?.parentElement?.textContent?.includes("161"));
  document.querySelector<HTMLButtonElement>(".diff-row--add .diff-gutter-add-btn")!.click();
  assert(notes[0]?.[1] === 161 && notes[0]?.[2] === "right", "A paged note targeted a page-relative line");
  root.render(<FileDiff file={largeFile} split onAddComment={(...args) => notes.push(args)} />);
  await until(() => document.querySelectorAll(".diff-split-row:not(.diff-split-row--hunk)").length === 160);
  assert(document.querySelector<HTMLInputElement>('[aria-label="Diff rows page"]')?.value === "1", "Layout change retained an invalid row page");
  fill('[aria-label="Diff rows page"]', "125");
  await until(() => document.querySelector(".file-diff-body")?.textContent?.includes("value19999"));
  assert(document.querySelectorAll(".diff-gutter-add-btn").length === 160, "Last diff page mounted hidden lines");
  root.unmount(); root = createRoot(host);
  const manyFiles = Array.from({ length: 100 }, (_, index) => ({ ...largeFile, path: `large-${index}.ts` }));
  root.render(<PagedFileDiffs files={manyFiles} split={false} />);
  await until(() => document.querySelectorAll(".file-diff-head").length === 10);
  assert(!document.querySelector(".file-diff-body"), "Large files expanded without being requested");
  fill('[aria-label="Files page"]', "10");
  await until(() => document.body.textContent?.includes("large-99.ts"));
  assert(document.querySelectorAll(".file-diff-head").length === 10, "File navigation mounted every file");
  root.unmount(); root = createRoot(host);
  const searchApi = window.capsule;
  const samePath: DiffFile[] = [
    { path: "link.ts", oldPath: "link.ts", status: "deleted", binary: false, additions: 0, deletions: 1,
      hunks: [{ header: "@@ -1 +0,0 @@", oldStart: 1, newStart: 0, lines: [{ kind: "del", text: "old body", oldLine: 1 }] }] },
    { path: "link.ts", status: "added", binary: false, additions: 1, deletions: 0,
      hunks: [{ header: "@@ -0,0 +1 @@", oldStart: 0, newStart: 1, lines: [{ kind: "add", text: "new target", newLine: 1 }] }] },
  ];
  for (const split of [false, true]) {
    root.render(<PagedFileDiffs files={[...samePath]} split={split} />);
    await until(() => document.querySelectorAll(".file-diff-body").length === 2);
    document.querySelector<HTMLButtonElement>(".file-diff-head")!.click();
    await until(() => document.querySelectorAll(".file-diff-body").length === 1);
    assert(document.querySelector(".file-diff-body")!.textContent?.includes("new target"), "Same-path diff blocks share their collapse state");
  }
  const plan = [{ id: "task", content: "An unfinished task", status: "inProgress" as const }];
  root.render(<ComposerTasks tasks={plan} running />);
  await until(() => document.querySelector(".composer-tasks-list")?.textContent?.includes("Running"));
  root.render(<ComposerTasks tasks={plan} running={false} />);
  await until(() => document.querySelector(".composer-tasks-list")?.textContent?.includes("Incomplete"));
  assert(!document.querySelector(".composer-tasks-list")!.textContent?.includes("now"), "A finished turn still claims its task is running now");
  // A settled turn keeps its plan under the prompt; a running one leaves it to the composer.
  const turnPlan = [{ id: "a", content: "Read the file", status: "completed" as const }, { id: "b", content: "Change it", status: "pending" as const }];
  const planRows = [{ kind: "message" as const, id: "p", message: { id: "p", sessionId: "s", role: "user" as const, content: "Do it", createdAt: "2026-11-16T00:00:00Z" } }];
  const planRun = { id: "r", sessionId: "s", projectId: "p", prompt: "Do it", createdAt: "2026-11-16T00:00:00Z", updatedAt: "2026-11-16T00:00:01Z" };
  root.render(<TurnTranscript rows={planRows} run={{ ...planRun, status: "running" } as never} plan={turnPlan}>{(message) => <p>{message.content}</p>}</TurnTranscript>);
  await until(() => document.body.textContent?.includes("Do it"));
  await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
  assert(!document.querySelector(".turn-plan"), "A running turn showed its plan twice");
  root.render(<TurnTranscript rows={planRows} run={{ ...planRun, status: "completed", completedAt: "2026-11-16T00:00:02Z" } as never} plan={turnPlan}>{(message) => <p>{message.content}</p>}</TurnTranscript>);
  await until(() => document.querySelector(".turn-plan"));
  assert(document.querySelector(".turn-plan-count")?.textContent === "1 of 2 done", "Plan count is wrong");
  assert(document.querySelectorAll(".turn-plan .plan-mark.is-completed").length === 1 && document.querySelectorAll(".turn-plan .plan-mark.is-pending").length === 1, "Plan marks do not match step states");
  root.unmount(); root = createRoot(host);
  const openedFiles: string[] = [];
  let searchCalls = 0;
  window.testWorkspace = { contentSearch: true, project: { workingDirectory: "/workspace" }, setContentSearch: () => {}, projectId: "search-project", sessionId: "search-thread", openFile: (path: string) => openedFiles.push(path) };
  window.capsule = { searchContents: async (projectId: string, _query: string, sessionId: string) => {
    searchCalls += 1;
    assert(projectId === "search-project" && sessionId === "search-thread", "Search lost thread ownership");
    if (searchCalls === 1) throw new Error("Search temporarily unavailable");
    return Array.from({ length: 60 }, (_, i) => ({ path: "result.ts", line: 17 + i, text: "the match" }));
  } } as unknown as typeof window.capsule;
  (document.getElementById("composer-test-styles") as HTMLStyleElement).media = "all";
  root.render(<ContentSearch />);
  await until(() => document.querySelector('input[placeholder="Search in files…"]'));
  fill('input[placeholder="Search in files…"]', "match");
  await until(() => document.body.textContent?.includes("Search temporarily unavailable"));
  assert(!document.body.textContent?.includes("No matches"), "Search failure claimed no matches");
  button("Retry").focus();
  button("Retry").click();
  await until(() => document.body.textContent?.includes("result.ts:17"));
  const searchInput = document.querySelector<HTMLInputElement>('input[aria-label="Search in files"]')!;
  assert(document.activeElement === searchInput, "Retry lost keyboard focus");
  const pressSearchKey = (key: string, isComposing = false) =>
    searchInput.dispatchEvent(new KeyboardEvent("keydown", { key, isComposing, bubbles: true, cancelable: true }));
  pressSearchKey("End");
  await until(() => document.querySelector('[aria-selected="true"]')?.textContent?.includes("result.ts:76"));
  const results = document.querySelector('[role="listbox"]')!;
  const lastHit = results.querySelector('[aria-selected="true"]')!;
  assert(results.scrollTop > 0 && lastHit.getBoundingClientRect().bottom <= results.getBoundingClientRect().bottom + 1, "Keyboard selection scrolled out of view");
  pressSearchKey("Enter", true);
  assert(!openedFiles.length, "IME confirmation opened a file");
  pressSearchKey("Enter");
  assert(openedFiles.pop() === "result.ts:76", "Enter opened the wrong line");
  await until(() => results.getAttribute("aria-busy") === "false");
  document.querySelector<HTMLButtonElement>(".palette-list button")!.click();
  assert(openedFiles[0] === "result.ts:17", "Search result did not open its file at its line");
  root.unmount(); root = createRoot(host); window.capsule = searchApi;
  let diffReads = 0;
  const savedPatch = "diff --git a/saved.ts b/saved.ts\n--- a/saved.ts\n+++ b/saved.ts\n@@ -0,0 +2023,500 @@\n" + Array.from({ length: 500 }, (_, index) => `+const saved${index} = ${index};\n`).join("") + "diff --git a/icon.png b/icon.png\nBinary files a/icon.png and b/icon.png differ\n";
  const outcomeRun = { id: "outcome-run", sessionId: "outcome-thread", checkpointRef: "saved" } as Run;
  window.testWorkspace = { setConfirm: () => {}, setNotice: () => {}, api: {
    listRunEventPage: async () => ({ events: [], hasMore: false }),
    turnDiff: async () => {
      diffReads += 1;
      if (diffReads === 1) throw new Error("Saved diff unavailable");
      return { available: true, patch: savedPatch, files: [{ path: "saved.ts", added: 500, removed: 0 }, { path: "icon.png" }] };
    },
  } };
  root.render(<TurnOutcome run={outcomeRun} />);
  await until(() => document.querySelector('[role="alert"]'));
  button("Retry").click(); await until(() => document.body.textContent?.includes("saved.ts"));
  assert(!document.querySelector('[role="alert"]'), "Saved-diff Retry retained the old error");
  (document.getElementById("pet-test-styles") as HTMLStyleElement).media = "not all";
  (document.getElementById("composer-test-styles") as HTMLStyleElement).media = "all";
  const fileList = document.querySelector<HTMLDetailsElement>('.changed-files details')!;
  assert(!fileList.open && document.querySelector(".changed-files-diff"), "File details opened without asking or the saved diff shortcut is missing");
  fileList.querySelector("summary")!.click();
  await until(() => fileList.open);
  const changedRow = document.querySelector<HTMLButtonElement>('.changed-file-row')!;
  assert(!document.querySelector('.saved-diff-preview'), "Saved preview mounted before interaction");
  const cardHeight = document.querySelector('.changed-files')!.getBoundingClientRect().height;
  changedRow.dispatchEvent(new PointerEvent("pointerover", { bubbles: true, pointerType: "mouse" }));
  assert(!document.querySelector('.saved-diff-preview'), "Hover preview opened without its intent delay");
  await until(() => document.querySelector('.saved-diff-preview'));
  assert(diffReads === 2, "Hover reread the filesystem instead of the saved snapshot");
  assert(document.querySelectorAll('.saved-diff-preview-line').length < 85, "Hover mounted an unbounded diff");
  assert(document.querySelector('.saved-diff-preview')?.textContent?.includes("2023") && document.querySelector('.saved-diff-preview .tok-kw'), "Preview lost line numbers or syntax highlighting");
  assert(document.querySelector('.saved-diff-preview-footer')?.textContent?.includes("Excerpt"), "Short preview claimed to contain the full diff");
  const hoverPanel = document.querySelector('.saved-diff-preview')!;
  const previewBounds = hoverPanel.getBoundingClientRect();
  assert(previewBounds.left >= 0 && previewBounds.top >= 0 && previewBounds.right <= innerWidth && previewBounds.bottom <= innerHeight, "Preview escaped the viewport");
  assert(cardHeight === document.querySelector('.changed-files')!.getBoundingClientRect().height, "Hover resized the conversation");
  changedRow.dispatchEvent(new PointerEvent("pointerout", { bubbles: true, pointerType: "mouse", relatedTarget: hoverPanel }));
  hoverPanel.dispatchEvent(new PointerEvent("pointerover", { bubbles: true, pointerType: "mouse", relatedTarget: changedRow }));
  await new Promise((resolve) => setTimeout(resolve, 220));
  assert(document.querySelector('.saved-diff-preview'), "Preview closed while the pointer was inside it");
  document.querySelector('.saved-diff-preview-code')!.dispatchEvent(new Event("scroll"));
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert(document.querySelector('.saved-diff-preview'), "Scrolling the excerpt closed it");
  document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  await until(() => !document.querySelector('.saved-diff-preview'));
  changedRow.blur();
  // Escape leaves the row usable by click, including touch devices.
  changedRow.click();
  await until(() => document.querySelector('.turn-saved-diff .file-diff-head'));
  assert(document.querySelectorAll('.turn-saved-diff .file-diff-head').length === 1 && document.querySelector('.turn-saved-diff .file-diff-head')?.textContent?.includes("saved.ts"), "File click opened the entire turn instead of the selected file");
  button("Hide diff").click(); await until(() => !document.querySelector('.turn-saved-diff'));
  const binaryRow = document.querySelectorAll<HTMLButtonElement>('.changed-file-row')[1]!;
  binaryRow.focus();
  // This window stays hidden. Chromium updates activeElement but suppresses
  // native focus events while unfocused; deliver the event without stealing
  // focus from the developer's actual app.
  if (!document.hasFocus()) binaryRow.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
  await until(() => document.querySelector('.saved-diff-preview')?.textContent?.includes("Binary file changed"));
  binaryRow.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true }));
  assert(document.activeElement?.textContent === "Open file diff", "Keyboard could not enter the preview");
  document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  await until(() => !document.querySelector('.saved-diff-preview'));
  assert(document.activeElement === binaryRow, "Escape did not return focus to the file");
  binaryRow.blur(); changedRow.focus();
  if (!document.hasFocus()) changedRow.dispatchEvent(new FocusEvent("focusin", { bubbles: true, relatedTarget: binaryRow }));
  await until(() => document.querySelector('.saved-diff-preview'));
  button("Open file diff").click();
  await until(() => document.querySelector('.turn-saved-diff') && !document.querySelector('.saved-diff-preview'));
  assert(document.querySelectorAll('.turn-saved-diff .file-diff-head').length === 1, "Preview action did not open the selected file");
  button("All changed files").click();
  await until(() => document.querySelectorAll('.turn-saved-diff .file-diff-head').length === 2);
  button("Hide diff").click(); await until(() => !document.querySelector('.turn-saved-diff'));
  changedRow.focus();
  if (!document.hasFocus()) changedRow.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
  await until(() => document.querySelector('.saved-diff-preview'));
  root.render(<TurnOutcome run={{ ...outcomeRun, id: "different-run", checkpointRef: undefined }} />);
  await until(() => !document.querySelector('.saved-diff-preview'));
  assert(!document.body.textContent?.includes("saved0"), "Previous turn's hover contents leaked into another run");
  (document.getElementById("composer-test-styles") as HTMLStyleElement).media = "not all";
  root.unmount(); root = createRoot(host);
  let logReads = 0;
  window.testWorkspace = { settings: {}, api: { listRunEventPage: async (_runId: string, before?: unknown) => {
    logReads++;
    return { events: [{ id: before ? "old" : "new", type: "error", timestamp: "2026-01-01T00:00:00Z", message: before ? "Earlier diagnostic" : "Recent diagnostic" }], hasMore: !before, before: before ? undefined : { timestamp: "2026-01-01T00:00:00Z", id: "new" } };
  } } };
  root.render(<RunEventLog runId="failed-run" />);
  await until(() => document.querySelector("summary"));
  assert(logReads === 0, "Closed log eagerly loaded its history");
  document.querySelector("summary")!.click(); await until(() => document.body.textContent?.includes("Recent diagnostic"));
  button("Older events").click(); await until(() => document.body.textContent?.includes("Earlier diagnostic"));
  assert(!document.body.textContent?.includes("Recent diagnostic"), "Log pagination retained the previous page");
  button("Newer events").click(); await until(() => document.body.textContent?.includes("Recent diagnostic"));
  root.unmount(); root = createRoot(host);
  const shells: string[] = [];
  const shellIds: string[] = [];
  const stopped: string[] = [];
  const terminalListeners: Array<[string, (payload: unknown) => void]> = [];
  const emitTerminal = (event: string, payload: unknown) => { for (const [name, listener] of [...terminalListeners]) if (name === event) listener(payload); };
  window.testWorkspace = { api: {
    on: (event: string, listener: (payload: unknown) => void) => {
      const entry: [string, (payload: unknown) => void] = [event, listener];
      terminalListeners.push(entry);
      return () => { terminalListeners.splice(terminalListeners.indexOf(entry), 1); };
    },
    terminalStart: async ({ cwd }: { cwd: string }) => { shells.push(cwd); const id = `${cwd}#${shells.length}`; shellIds.push(id); return { id, cwd, pid: 1 }; },
    terminalStop: async (id: string) => { stopped.push(id); }, terminalInput: async () => {}, terminalResize: async () => {},
  } };
  root.render(<PersistentTerminals cwd="/fixture/a" visible onClose={() => {}} />);
  await until(() => document.querySelector('.terminal-tab'));
  root.render(<PersistentTerminals cwd="/fixture/a" visible={false} onClose={() => {}} />);
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert(stopped.length === 0, "Hiding a terminal killed its shell");
  root.render(<PersistentTerminals cwd="/fixture/b" visible onClose={() => {}} />);
  await until(() => shells.length === 2);
  root.render(<PersistentTerminals cwd="/fixture/a" visible onClose={() => {}} />);
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert(shells.length === 2 && stopped.length === 0, "Changing folders restarted or killed shells");
  const shownDock = () => Array.from(document.querySelectorAll<HTMLElement>(".terminal-dock")).find((dock) => !dock.closest("[hidden]"))!;
  const shownTabs = () => Array.from(shownDock().querySelectorAll<HTMLElement>(".terminal-tab"));
  assert(shownTabs().length === 1 && shownTabs()[0]!.textContent?.includes("Terminal 1"), "A folder's first shell is not named Terminal 1");
  assert(shownDock().querySelector('[aria-label="Hide terminal"]') && shownDock().querySelector('[role="separator"][aria-label="Resize terminal"]'), "Terminal dock lost its hide control or keyboard resize handle");
  const newTerminal = () => shownDock().querySelector<HTMLButtonElement>('[aria-label="New terminal"]')!;
  newTerminal().click(); await until(() => shownTabs().length === 2);
  newTerminal().click(); await until(() => shownTabs().length === 3);
  assert(shownTabs().map((tab) => tab.textContent).join().includes("Terminal 3"), "New shells are not numbered");
  const [failingShell, cleanShell] = shellIds.slice(-2) as [string, string];
  emitTerminal("terminalExit", { id: failingShell, code: 1 });
  await until(() => shownTabs()[1]?.textContent?.includes("exited 1"));
  emitTerminal("terminalExit", { id: cleanShell, code: 0 });
  await until(() => shownTabs().length === 2);
  assert(stopped.includes(cleanShell) && !stopped.includes(failingShell), "A clean exit did not close its tab, or a failed shell's output was thrown away");
  shownTabs()[1]!.querySelector<HTMLButtonElement>(".terminal-tab-close")!.click();
  await until(() => shownTabs().length === 1);
  newTerminal().click(); await until(() => shownTabs().length === 2);
  assert(shownTabs()[1]!.textContent?.includes("Terminal 2"), "A closed terminal's number was not reused");
  const terminalRail = shownDock().querySelector<HTMLElement>('[role="separator"]')!;
  const dockHeightBefore = shownDock().getBoundingClientRect().height;
  terminalRail.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true, cancelable: true }));
  await until(() => shownDock().getBoundingClientRect().height > dockHeightBefore);
  root.unmount();
  assert(new Set(stopped).size === shells.length, "Unmount did not close owned shells");
  const terminalStyles = document.getElementById("composer-test-styles") as HTMLStyleElement;
  const priorTerminalTheme = document.documentElement.dataset.theme;
  terminalStyles.media = "all";
  document.documentElement.dataset.theme = "light";
  const lightTerminal = terminalTheme();
  const channels = (colour = "") => (colour.match(/\d+/g) ?? []).slice(0, 3).map(Number);
  assert(ANSI_NAMES_FOR_TEST.every((name) => lightTerminal[name]?.startsWith("rgb")), "A terminal ANSI colour was left to xterm's defaults");
  assert(Math.max(...channels(lightTerminal.white)) < 140 && Math.max(...channels(lightTerminal.brightWhite)) < 140, "Terminal white is unreadable on the light theme");
  if (priorTerminalTheme === undefined) delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = priorTerminalTheme;
  terminalStyles.media = "not all";

  localStorage.clear(); root = createRoot(host);
  // A previous install or removed project can leave a stale navigation hint.
  // It must not prevent the authoritative project list from reaching the UI.
  localStorage.setItem("capsule.lastProjectId", "removed-project");
  localStorage.setItem("capsule.lastSessionId", "removed-thread");
  const threads: Session[] = [];
  const project = { id: "send-project", name: "Send fixture", workingDirectory: "/fixture/send", defaultMode: "chat" };
  let sends = 0;
  let submittedSkill: string | undefined;
  let failSend = true;
  let failRead = false;
  let failStartup = true;
  let finishSend!: () => void;
  let rejectSend: ((error: Error) => void) | undefined;
  let delayFailure = false;
  let projectReads = 0, historyReads = 0, eventReads = 0, artifactReads = 0;
  const handlers = new Map<string, Set<(payload: unknown) => void>>();
  const emit = (event: string, payload: unknown) => { for (const callback of handlers.get(event) ?? []) callback(payload); };
  const savedRuns: Run[] = [];
  const olderRuns: Run[] = [];
  const savedEvents: RunEvent[] = [];
  const recent: ChatMessage[] = [];
  const older: ChatMessage[] = [];
  let holdEvents: ((rows: RunEvent[]) => void) | undefined;
  let deferEvents = false;
  const nativeApi = window.capsule;
  window.capsule = {
    listProjects: async () => { projectReads += 1; return [project]; }, listAgents: async () => [{ id: "general", name: "Fixture" }],
    listSkills: async (projectId?: string, sessionId?: string) => {
      if (projectId && projectId !== project.id) throw new Error("Project not found");
      if (sessionId && !threads.some((thread) => thread.id === sessionId && thread.projectId === projectId)) throw new Error("Session not found");
      return [];
    }, getStatus: async () => ({ kind: "openclaw", state: "connected" }),
    getSubsystemStatus: async () => ({}), listApprovals: async () => [], listHarnesses: async () => [],
    getSettings: async () => {
      if (failStartup) throw new Error("Workspace settings could not be read");
      return { ...DEFAULT_CAPSULE_SETTINGS, defaultMode: "chat", defaultAgentId: "general" };
    },
    listSessions: async () => [...threads], listHarnessSessions: async () => [], listRuns: async () => [...savedRuns],
    forkBranches: async () => [], redoPoint: async () => null, triageSession: async () => undefined,
    listLatestRuns: async () => [...savedRuns],
    listRunPage: async (options?: { before?: unknown }) => ({ runs: [...(options?.before ? olderRuns : savedRuns)], hasMore: false }),
    listRunEventPage: async () => { eventReads += 1; const events = deferEvents ? await new Promise<RunEvent[]>((resolve) => { holdEvents = resolve; }) : [...savedEvents]; return { events, hasMore: false }; },
    listArtifacts: async () => { artifactReads += 1; return [{ id: "saved-output", runId: "stream-run" }]; },
    gitStatus: async (projectId: string, sessionId?: string) => {
      assert(projectId === project.id, "Git read used a stale startup project");
      assert(!sessionId || threads.some((thread) => thread.id === sessionId), "Git read used a stale startup thread");
      return { isRepo: false };
    },
    listFiles: async (projectId: string) => {
      assert(projectId === project.id, "File list used a stale startup project");
      return [];
    },
    validateAttachments: async (files: unknown[]) => files,
    on: (event: string, callback: (payload: unknown) => void) => {
      const callbacks = handlers.get(event) ?? new Set(); callbacks.add(callback); handlers.set(event, callbacks);
      return () => { callbacks.delete(callback); };
    },
    listMessagePage: async (_id: string, options: { before?: unknown }) => {
      historyReads += 1;
      if (failRead) { failRead = false; throw new Error("History read failed"); }
      return { messages: [...(options.before ? older : recent)], hasMore: !options.before && older.length > 0 };
    },
    createSession: async (input: Partial<Session>) => { const thread = { ...input, id: `send-thread-${threads.length}`, state: "active" } as Session; threads.push(thread); return thread; },
    sendMessage: async (input: { skillId?: string }) => { submittedSkill = input.skillId; sends += 1; if (failSend) throw new Error("Send rejected"); if (delayFailure) return new Promise<void>((_resolve, reject) => { rejectSend = reject; }); await new Promise<void>((resolve) => { finishSend = resolve; }); },
  } as unknown as typeof window.capsule;
  phase("workspace recovery");
  root.render(<ToastProvider><WorkspaceProvider><CaptureWorkspace /></WorkspaceProvider></ToastProvider>);
  await until(() => actualWorkspace?.startupError?.includes("settings could not be read"));
  assert(!actualWorkspace.ready, "Failed startup was reported as a ready, empty workspace");
  assert(historyReads === 0, "History loaded an unvalidated startup thread");
  failStartup = false;
  await actualWorkspace.refresh();
  await until(() => actualWorkspace?.ready && actualWorkspace?.projectId === project.id);
  assert(actualWorkspace.projects.length === 1 && !actualWorkspace.sessionId, "Stale startup selection hid projects or retained a missing thread");
  assert(!actualWorkspace.startupError, "Successful retry retained its startup error");
  await until(() => localStorage.getItem("capsule.lastProjectId") === project.id && !localStorage.getItem("capsule.lastSessionId"));
  failStartup = true;
  await actualWorkspace.refresh();
  await until(() => Boolean(actualWorkspace.startupError));
  assert(actualWorkspace.ready && actualWorkspace.projects.length === 1, "Failed refresh discarded an already loaded workspace");
  failStartup = false;
  await actualWorkspace.refresh();
  await until(() => !actualWorkspace.startupError && !actualWorkspace.notice);
  actualWorkspace.setDraft("first draft"); await until(() => actualWorkspace.draft === "first draft");
  actualWorkspace.setSkillId("chosen-skill"); await until(() => actualWorkspace.skillId === "chosen-skill");
  // A first message opens its conversation before the agent answers, so the message and its turn show at once.
  failSend = false; delayFailure = true;
  const firstSend = actualWorkspace.sendAndContinue();
  await until(() => Boolean(rejectSend));
  await until(() => actualWorkspace.sessionId === "send-thread-0" && actualWorkspace.messages.some((message) => message.id.startsWith("local-") && message.content === "first draft"));
  assert(actualWorkspace.busy && actualWorkspace.draft === "", "The opened conversation did not show its first message as sending");
  const firstRun: Run = { id: "first-run", sessionId: "send-thread-0", projectId: project.id, agentId: "general", status: "running", prompt: "first draft", createdAt: "2025-06-01T00:00:00Z", updatedAt: "2025-06-01T00:00:00Z" };
  emit("run", firstRun);
  await until(() => actualWorkspace.activeRun?.id === "first-run");
  emit("run", { ...firstRun, status: "failed", error: "Send rejected", updatedAt: "2025-06-01T00:00:01Z", completedAt: "2025-06-01T00:00:01Z" });
  await until(() => !actualWorkspace.activeRun);
  rejectSend!(new Error("Send rejected")); rejectSend = undefined; delayFailure = false;
  await firstSend;
  await until(() => !actualWorkspace.busy && actualWorkspace.draft === "first draft");
  assert(threads.length === 1 && actualWorkspace.sessionId === "send-thread-0", "Rejected first send left the conversation it opened");
  assert(!actualWorkspace.messages.some((message) => message.id.startsWith("local-")), "Rejected first send left its message on screen");
  assert(submittedSkill === "chosen-skill" && actualWorkspace.skillId === "chosen-skill", "Skill selection was not sent or lost on rejection");
  const accepted = actualWorkspace.sendAndContinue();
  await until(() => sends === 2 && Boolean(finishSend));
  await actualWorkspace.sendAndContinue();
  assert(sends === 2, "Busy send created a duplicate turn");
  finishSend(); await accepted;
  await until(() => actualWorkspace.sessionId === "send-thread-1");
  assert(actualWorkspace.draft === "", `Accepted send-and-new retained the sent draft: ${JSON.stringify(actualWorkspace.draft)} in ${actualWorkspace.sessionId}`);
  assert(!actualWorkspace.skillId, "Sent skill followed the user into a new thread");
  actualWorkspace.setSkillId("skill-for-this-thread");
  await until(() => actualWorkspace.skillId === "skill-for-this-thread");
  actualWorkspace.stashCurrentPrompt();
  await until(() => !actualWorkspace.skillId && actualWorkspace.promptStashes.some((entry) => entry.skillId === "skill-for-this-thread"));
  actualWorkspace.restorePromptStash(actualWorkspace.promptStashes.find((entry) => entry.skillId === "skill-for-this-thread")!.id);
  await until(() => actualWorkspace.skillId === "skill-for-this-thread");
  actualWorkspace.setSkillId(undefined);
  await until(() => !actualWorkspace.skillId);
  actualWorkspace.setDraft("refresh test"); await until(() => actualWorkspace.draft === "refresh test");
  const refreshing = actualWorkspace.send(); await until(() => sends === 3);
  failRead = true; finishSend(); await refreshing;
  await until(() => !actualWorkspace.busy && actualWorkspace.notice?.includes("was sent"));
  assert(actualWorkspace.draft === "", "Refresh failure recreated an accepted draft");
  assert(actualWorkspace.notice?.includes("was sent"), "Refresh failure did not distinguish accepted send");
  assert(actualWorkspace.historyLoad.state === "error", "Failed history refresh looks like an empty conversation");
  actualWorkspace.setDraft("recover this submission"); await until(() => actualWorkspace.draft === "recover this submission");
  delayFailure = true;
  const failing = actualWorkspace.send(); await until(() => Boolean(rejectSend));
  actualWorkspace.setDraft("new work typed while waiting");
  await actualWorkspace.attachFiles(["/fixture/new.txt"]);
  await until(() => actualWorkspace.draft === "new work typed while waiting");
  rejectSend!(new Error("Offline")); await failing; delayFailure = false;
  await until(() => actualWorkspace.notice?.includes("saved in Stash"));
  assert(actualWorkspace.draft === "new work typed while waiting" && actualWorkspace.attachments[0]?.name === "new.txt", "Rejected send overwrote the new draft or attachments");
  assert(actualWorkspace.promptStashes.some((stash) => stash.prompt === "recover this submission"), "Failed submission was not recoverable");
  phase("draft admission");
  await actualWorkspace.attachFiles(["C:\\Work\\Demo\\notes.txt"]);
  await until(() => actualWorkspace.attachments.some((item) => item.path === "C:\\Work\\Demo\\notes.txt"));
  assert(actualWorkspace.attachments.find((item) => item.path === "C:\\Work\\Demo\\notes.txt")?.name === "notes.txt", "Windows attachment displayed its whole path");
  actualWorkspace.removeAttachment("C:\\Work\\Demo\\notes.txt");
  await until(() => !actualWorkspace.attachments.some((item) => item.path === "C:\\Work\\Demo\\notes.txt"));
  await runDraftAdmissionRegressions(() => actualWorkspace, threads);
  phase("streaming and history");

  await new Promise((resolve) => setTimeout(resolve, 100));
  const baseline = { projectReads, historyReads, eventReads, artifactReads };
  const running: Run = { id: "stream-run", sessionId: actualWorkspace.sessionId!, projectId: project.id, agentId: "general", status: "running", prompt: "large edit", createdAt: "2026-01-01T00:00:00Z", updatedAt: "2026-01-01T00:00:00Z" };
  emit("run", running);
  const streamed: RunEvent[] = Array.from({ length: 1_000 }, (_, index) => ({ id: `event-${index}`, runId: running.id, sessionId: running.sessionId, timestamp: new Date(Date.UTC(2026, 0, 1, 0, 0, index)).toISOString(), type: "tool-output", message: `Output ${index}` }));
  for (const frame of streamed) emit("run", frame);
  await until(() => actualWorkspace.events.length === 1_000);
  assert(projectReads === baseline.projectReads && historyReads === baseline.historyReads && eventReads === baseline.eventReads, "Streaming reloaded workspace/history/event snapshots");
  emit("run", streamed[0]);
  emit("run", { ...streamed[0], id: "foreign-event", runId: "foreign-run", sessionId: "foreign-thread" });
  const done = { ...running, status: "completed" as const, updatedAt: "2026-01-01T00:30:00Z", completedAt: "2026-01-01T00:30:00Z" };
  emit("run", done);
  await until(() => actualWorkspace.runs[0]?.completedAt && artifactReads === baseline.artifactReads + 1);
  assert(actualWorkspace.events.length === 1_000, "Duplicate or background frames contaminated the thread");
  assert(projectReads === baseline.projectReads && historyReads === baseline.historyReads, "Completion reloaded the workspace");

  savedRuns.push(done); savedEvents.push(...streamed.slice(0, 10));
  recent.push({ id: "recent", sessionId: running.sessionId, role: "assistant", content: "Recent result", createdAt: "2026-01-01T00:30:00Z" });
  older.push({ ...recent[0]!, id: "older", runId: "older-run", content: "Older result", createdAt: "2025-12-31T00:00:00Z" });
  olderRuns.push({ ...done, id: "older-run", createdAt: "2025-12-30T00:00:00Z", updatedAt: "2025-12-31T00:00:00Z" });
  emit("connection", {});
  await until(() => actualWorkspace.messages.some((message) => message.id === "recent"));
  assert(actualWorkspace.historyLoad.state === "loaded", "Recovered history kept its error state");
  await actualWorkspace.loadOlderMessages();
  await until(() => actualWorkspace.messages.some((message) => message.id === "older"));
  deferEvents = true; emit("connection", {}); await until(() => Boolean(holdEvents));
  const late = { ...streamed[0]!, id: "late-event", message: "Late output" };
  emit("run", late);
  holdEvents!([...savedEvents]); deferEvents = false;
  await until(() => actualWorkspace.events.some((event) => event.id === "late-event"));
  assert(actualWorkspace.events.length === 1_000 && actualWorkspace.events[0]?.data?.earlierEvents, "Snapshot did not retain a bounded, disclosed live-event window");
  assert(actualWorkspace.messages.some((message) => message.id === "older") && !actualWorkspace.hasOlderMessages, "Reconnect discarded older pages or reset their cursor");
  assert(actualWorkspace.artifacts.length === 1, "Saved artifacts did not load");
  assert(actualWorkspace.runs.some((run) => run.id === "older-run"), "Reconnect removed the older page's run receipt");

  recent.push(...Array.from({ length: 600 }, (_, index) => ({ ...recent[0]!, id: `bulk-${index}`, content: `Saved ${index}`, createdAt: new Date(Date.UTC(2026, 0, 1, 1, 0, index)).toISOString() })));
  await actualWorkspace.loadSession(running.sessionId);
  await until(() => actualWorkspace.messages.some((message) => message.id === "bulk-599"));
  assert(actualWorkspace.messages.length <= 300 && actualWorkspace.hasOlderMessages, "Newest history refresh did not enforce its retention window");
  older.push(...Array.from({ length: 300 }, (_, index) => ({ ...older[0]!, id: `historic-${index}`, createdAt: new Date(Date.UTC(2024, 0, 1, 0, 0, index)).toISOString() })));
  await actualWorkspace.loadOlderMessages();
  await until(() => actualWorkspace.hasNewerMessages);
  assert(actualWorkspace.messages.length <= 300, "Loading older history escaped the retention bound");
  await actualWorkspace.returnToLatest();
  await until(() => !actualWorkspace.hasNewerMessages && actualWorkspace.messages.some((message) => message.id === "bulk-599"));
  emit("run", { ...running, id: "next-run", createdAt: "2026-01-02T00:00:00Z", updatedAt: "2026-01-02T00:00:00Z" });
  await until(() => actualWorkspace.runs[0]?.id === "next-run" && actualWorkspace.events.length === 0);
  assert(actualWorkspace.artifacts.length === 0, "Previous turn artifacts followed the new run");
  let stopCalls = 0;
  let rejectStop!: (error: Error) => void;
  window.capsule.stopRun = async () => { stopCalls++; await new Promise<void>((_resolve, reject) => { rejectStop = reject; }); };
  const stopping = actualWorkspace.stopRun();
  await until(() => actualWorkspace.stoppingRunIds.includes("next-run"));
  await actualWorkspace.stopRun();
  assert(stopCalls === 1 && actualWorkspace.activeRun?.status === "running", "Stop duplicated the request or prematurely ended the run");
  rejectStop(new Error("Runtime did not stop")); await stopping;
  await until(() => !actualWorkspace.stoppingRunIds.length && actualWorkspace.notice?.includes("Runtime did not stop"));
  assert(actualWorkspace.activeRun?.status === "running", "Rejected stop claimed the agent had ended");
  // An unconfirmed stop offers Force stop for that turn instead of leaving the person with a dead end.
  const forced: string[] = [];
  window.capsule.forceStopRun = async (id: string) => { forced.push(id); return undefined as never; };
  const unconfirmed = actualWorkspace.stopRun();
  await until(() => Boolean(rejectStop) && actualWorkspace.stoppingRunIds.includes("next-run"));
  rejectStop(new Error("Error invoking remote method 'capsule:stopRun': Error: The agent has not confirmed cancellation. It may still be working; close the agent to stop its process.")); await unconfirmed;
  await until(() => actualToasts.some((toast) => toast.action?.label === "Force stop"));
  await actualToasts.find((toast) => toast.action?.label === "Force stop")!.action!.run();
  assert(forced.join() === "next-run", "Force stop did not target the turn that ignored Stop");

  // A message sent during a turn: one Enter queues once, the draft clears at once, and ⌘Enter moves on.
  const added: string[] = [];
  let releaseQueue!: () => void;
  window.capsule.updateFollowUps = async (_id: string, op: { type: string; prompt?: { content: string } }) => {
    added.push(op.prompt?.content ?? op.type);
    await new Promise<void>((resolve) => { releaseQueue = resolve; });
    return { queue: [], resume: undefined } as never;
  };
  actualWorkspace.setDraft("queue me once"); await until(() => actualWorkspace.draft === "queue me once");
  const sameFrame = actualWorkspace;
  const queued = sameFrame.send();
  const repeated = sameFrame.send();
  await until(() => added.length === 1 && actualWorkspace.draft === "");
  assert(!await repeated, "A second Enter during a turn was accepted");
  releaseQueue(); assert(await queued, "Queueing during a turn failed");
  assert(added.join() === "queue me once", `Queued ${added.join()} instead of one message`);
  const queuedIn = actualWorkspace.sessionId;
  actualWorkspace.setDraft("queue me and start fresh"); await until(() => actualWorkspace.draft === "queue me and start fresh");
  const continuing = actualWorkspace.sendAndContinue();
  await until(() => added.length === 2); releaseQueue(); await continuing;
  await until(() => Boolean(actualWorkspace.sessionId) && actualWorkspace.sessionId !== queuedIn);
  assert(actualWorkspace.draft === "" && !actualWorkspace.activeRun, "⌘Enter during a turn did not open a fresh conversation");
  actualWorkspace.setSessionId(queuedIn);
  await until(() => actualWorkspace.sessionId === queuedIn);
  emit("state", { command: "open-browser", url: "https://example.test/agent" });
  await until(() => actualWorkspace.inspectorOpen && actualWorkspace.inspectorTab === "browser" && actualWorkspace.browserUrl === "https://example.test/agent");
  emit("state", { command: "open-browser", threadId: "another-thread", url: "https://example.test/wrong-owner" });
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert(actualWorkspace.browserUrl === "https://example.test/agent", "An agent in another thread changed this browser address");
  window.testWorkspace = { ...actualWorkspace, draft: "", attachments: [], activeRun: undefined, busy: false, session: undefined, sessionId: undefined,
    git: { isRepo: true, branch: "feature/a-deliberately-long-branch-name", branches: ["main", "feature/a-deliberately-long-branch-name"], dirty: true },
  };
  root.unmount(); root = createRoot(host);
  (document.getElementById("pet-test-styles") as HTMLStyleElement).media = "not all";
  (document.getElementById("composer-test-styles") as HTMLStyleElement).media = "all";
  host.style.width = "360px";
  root.render(<Composer />);
  await until(() => document.querySelector('.composer-controls'));
  const controls = document.querySelector('.composer-controls')!.getBoundingClientRect();
  const actions = document.querySelector('.composer-prompt-actions')!.getBoundingClientRect();
  const overlap = controls.left < actions.right && controls.right > actions.left && controls.top < actions.bottom && controls.bottom > actions.top;
  assert(!overlap, "Compact composer controls overlap send/attachment actions");
  assert(Math.abs((controls.top + controls.bottom) / 2 - (actions.top + actions.bottom) / 2) < 2,
    "Composer actions sit above the agent controls instead of sharing their row");
  assert(!document.querySelector('[aria-label="Mode"]') && !document.querySelector('[aria-label="Composer options"]'), "Composer still exposes obsolete workflow modes");
  const glass = document.querySelector('.composer-glass')!.getBoundingClientRect();
  const context = document.querySelector('.composer-context')!.getBoundingClientRect();
  assert(context.height > 0 && context.top >= glass.bottom - 1, "Workspace row is missing or tucked under the composer instead of sitting below it");
  assert(getComputedStyle(document.querySelector('.composer-context')!).borderTopWidth === "0px" && getComputedStyle(document.querySelector('.composer-context')!).borderBottomWidth === "0px", "Workspace row is drawn as a bordered tray");
  assert(!document.querySelector('.composer-dirty'), "Workspace row shows an unexplained changes dot");
  assert(context.height < 64, "Compact repository context wrapped into multiple rows");
  (document.querySelector('[aria-label="Agent and model"]') as HTMLButtonElement).click();
  await until(() => document.querySelector('.agent-model-picker'));
  const popup = document.querySelector('.agent-model-picker')!.getBoundingClientRect();
  assert(popup.left >= 0 && popup.top >= 0 && popup.right <= innerWidth + 1 && popup.bottom <= innerHeight + 1, "Overflow menu escaped the viewport");
  root.render(<Composer awayFromLatest />);
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  assert(!document.querySelector('.composer--resting'), "An open model picker lost its anchor when the composer rested");
  const modelAnchor = document.querySelector('[aria-label="Agent and model"]')!.getBoundingClientRect();
  assert(modelAnchor.width > 0 && modelAnchor.height > 0, "Model picker is anchored to a hidden control");
  document.querySelector('.agent-model-picker')!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  await until(() => !document.querySelector('.agent-model-picker'));
  root.render(<Composer />);
  await until(() => !document.querySelector('.composer--resting'));
  assert(!document.querySelector('[aria-label="Conversation tools"]'), "Compact composer still carries a catch-all tools menu");
  document.querySelector<HTMLTextAreaElement>('textarea[aria-label="Message"]')!.dispatchEvent(new KeyboardEvent("keydown", { key: "s", metaKey: true, bubbles: true, cancelable: true }));
  await until(() => document.querySelector('[aria-label="Stashed prompts"]'));
  document.querySelector<HTMLTextAreaElement>('textarea[aria-label="Message"]')!.dispatchEvent(new KeyboardEvent("keydown", { key: "s", metaKey: true, bubbles: true, cancelable: true }));
  await until(() => !document.querySelector('[aria-label="Stashed prompts"]'));
  host.style.width = "900px";
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  const wideControls = document.querySelector('.composer-controls')!.getBoundingClientRect();
  const wideActions = document.querySelector('.composer-prompt-actions')!.getBoundingClientRect();
  assert(Math.abs((wideControls.top + wideControls.bottom) / 2 - (wideActions.top + wideActions.bottom) / 2) < 2,
    "Wide composer actions do not share the controls row");
  (document.querySelector('[aria-label="Conversation workspace"]') as HTMLButtonElement).click();
  await until(() => document.querySelector('[role="listbox"]'));
  assert(document.querySelector('[role="listbox"]')!.textContent?.includes("Change folder"), "Repository context lost the folder chooser");
  window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
  root.render(<Composer awayFromLatest />);
  await until(() => {
    const field = document.querySelector<HTMLTextAreaElement>(".composer.composer--resting textarea");
    return field && field.getBoundingClientRect().height <= 48;
  });
  const restComposer = document.querySelector(".composer.composer--resting")!;
  const restControls = restComposer.querySelector(".composer-controls");
  const restField = restComposer.querySelector<HTMLTextAreaElement>("textarea")!;
  assert(restControls && getComputedStyle(restControls).display === "none", "Scrolled composer kept agent chrome");
  const restGlass = restComposer.querySelector(".composer-glass")!.getBoundingClientRect();
  const restCheckout = restComposer.querySelector('[aria-label="Conversation workspace"]')!.getBoundingClientRect();
  const restSend = restComposer.querySelector('.composer-prompt-actions')!.getBoundingClientRect();
  assert(restCheckout.top >= restGlass.bottom, "Compact composer covers the checkout control");
  assert(restSend.width > 0 && restSend.top >= restGlass.top && restSend.bottom <= restGlass.bottom + 1,
    "Compact composer clips or hides its send controls");
  assert(restField.getBoundingClientRect().height <= 48, `Scrolled composer kept a tall prompt field (${restField.getBoundingClientRect().height}px, min=${getComputedStyle(restField).minHeight}, class=${restComposer.className})`);
  root.unmount(); root = createRoot(host); host.style.width = "360px";
  let connectionCalls = 0, detailReads = 0;
  const completed = { ...running, id: "completed-details", status: "completed", result: "Saved the requested changes." } as Run;
  window.testWorkspace = { ...window.testWorkspace,
    session: { id: completed.sessionId, projectId: project.id, workingDirectory: project.workingDirectory }, sessionId: completed.sessionId,
    agents: pickerAgents, harnesses: pickerHarnesses, agentId: "claude", ready: true, connected: false,
    status: { state: "disconnected", kind: "openclaw" }, sendBlockReason: GATEWAY_CONNECTION_REQUIRED,
    projects: [{ ...project, actions: [{ id: "tests", name: "Tests", command: "pnpm test" }] }],
    runs: [completed], steps: [{ id: "command-1", label: "Ran a command", status: "complete" }], events: [], messages: [
      // An older main process can still send SQLite's numeric false over IPC.
      { id: "details-prompt", runId: completed.id, sessionId: completed.sessionId, role: "user", content: completed.prompt, contentTruncated: 0 as unknown as boolean, createdAt: completed.createdAt },
      { id: "details-progress", runId: completed.id, sessionId: completed.sessionId, role: "assistant", content: "Checking the build first", createdAt: completed.createdAt },
      { id: "details-reply", runId: completed.id, sessionId: completed.sessionId, role: "assistant", content: completed.result, createdAt: completed.updatedAt },
    ],
    api: { ...actualWorkspace.api,
      forkBranches: async () => [], redoPoint: async () => null,
      connectGateway: async () => { connectionCalls++; throw new Error("Gateway could not be reached"); },
      listRunEventPage: async () => { detailReads++; return { events: [], hasMore: false }; },
    },
  };
  root.render(<Conversation />);
  await until(() => document.querySelector('.gateway-recovery') && document.querySelector('.turn-work-toggle'));
  const promptRow = document.querySelector('.msg.user')!;
  assert(!Array.from(promptRow.childNodes).some((node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim() === "0"), "A numeric display flag leaked a zero below the message");
  assert(!promptRow.textContent?.includes("Display excerpt"), "An untruncated message was labelled as an excerpt");
  assert(document.querySelectorAll('.gateway-recovery').length === 1 && !document.querySelector('.composer-preflight'), "Gateway warning is duplicated across chat and composer");
  assert(!document.querySelector('.turn-verification') && !document.querySelector('.run-event-log'), "Completed turn still stacks unopened diagnostics and verification cards");
  assert(!document.querySelector('.run-summary-header'), "A completed turn that answered still adds a Turn details row");
  assert(!document.body.textContent?.includes("Checking the build first"), "A progress note stayed open beside the answer");
  const detailsToggle = document.querySelector<HTMLButtonElement>('.turn-work-toggle')!;
  assert(detailsToggle.getBoundingClientRect().height <= 36, "The work fold row is oversized");
  button("Connect").click();
  await until(() => document.querySelector('.gateway-recovery-error'));
  assert(connectionCalls === 1 && !button("Retry connection").disabled, "Failed connection was not recoverable");
  detailsToggle.click();
  await until(() => document.querySelector('.turn-work-body .turn-verification'));
  assert(document.querySelector('[data-verification-run]')?.getAttribute('data-verification-run') === completed.id, "Expanded checks belong to another turn");
  assert(!document.querySelector('.run-event-log'), "A completed turn that answered still offers its event log");
  document.querySelector<HTMLElement>('.turn-verification > summary')!.click();
  await until(() => document.querySelector<HTMLDetailsElement>('.turn-verification')?.open);
  detailsToggle.click();
  await until(() => document.querySelector('.turn-work-body')?.hasAttribute("hidden"));
  detailsToggle.click();
  await until(() => !document.querySelector('.turn-work-body')?.hasAttribute("hidden"));
  assert(document.querySelector<HTMLDetailsElement>('.turn-verification')?.open, "Collapsing activity discarded the open checks");
  // A project with no saved check and a turn with no evidence draw no checks at all.
  window.testWorkspace = { ...window.testWorkspace, projects: [project] };
  root.render(<Conversation />);
  await until(() => !document.querySelector('.turn-verification'));
  // A failed turn keeps its own Turn details row with what the agent reported, read once on open.
  const failedTurn = { ...completed, id: "failed-details", status: "failed", error: "The agent exited.", result: undefined } as Run;
  const completedTurn = window.testWorkspace;
  window.testWorkspace = { ...window.testWorkspace, runs: [failedTurn], messages: [
    { id: "failed-prompt", runId: failedTurn.id, sessionId: completed.sessionId, role: "user", content: completed.prompt, createdAt: completed.createdAt },
  ] };
  root.render(<Conversation />);
  await until(() => document.querySelector('.run-summary-header'));
  document.querySelector<HTMLButtonElement>('.run-summary-header')!.click();
  await until(() => document.querySelector('.run-event-log summary'));
  assert(document.querySelector('.run-event-log summary')!.textContent === "What the agent reported" && !document.querySelector('.reported-usage'), "A failed turn's log is not labelled for what it holds");
  const beforeLog = detailReads;
  document.querySelector<HTMLElement>('.run-event-log summary')!.click();
  await until(() => detailReads > beforeLog && document.querySelector('.run-event-log')?.textContent?.includes("No recorded events"));
  window.testWorkspace = completedTurn;
  window.testWorkspace = { ...window.testWorkspace, sendBlockReason: undefined, harnesses: pickerHarnesses.map((item) => ({ ...item, runtimeRoute: "direct" })) };
  root.render(<Conversation />);
  await until(() => !document.querySelector('.gateway-recovery'));
  assert(!document.querySelector('.composer-preflight'), "Direct route is incorrectly blocked by Gateway recovery");
  // The turn's clock precedes its progress, and a finished answer stays out of
  // the folded work. Updating one invocation must not add another tool row.
  const transcriptBase = window.testWorkspace;
  const start = Date.parse(completed.createdAt);
  const at = (seconds: number) => new Date(start + seconds * 1000).toISOString();
  const timelineRun = { ...completed, status: "running", completedAt: undefined };
  const timelineMessages = [
    { id: "timeline-prompt", sessionId: completed.sessionId, runId: completed.id, role: "user", content: "Check the project", createdAt: at(0) },
    { id: "timeline-progress", sessionId: completed.sessionId, runId: completed.id, role: "assistant", content: "Checking the project now", createdAt: at(1) },
    { id: "timeline-answer", sessionId: completed.sessionId, runId: completed.id, role: "assistant", content: "The final answer", createdAt: at(4) },
  ];
  const timelineEvent = { id: "timeline-call", runId: completed.id, type: "tool", message: "Execute git status", timestamp: at(2), data: { toolCallId: "git", kind: "execute", status: "in_progress" } };
  window.testWorkspace = { ...transcriptBase, activeRun: timelineRun, runs: [timelineRun], messages: timelineMessages, events: [timelineEvent] };
  root.render(<Conversation />);
  await until(() => document.querySelector('.inline-activity-toggle') && document.querySelector('.turn-status'));
  assert(Boolean(document.querySelector('.turn-status')!.compareDocumentPosition(document.querySelector('.inline-activity')!) & Node.DOCUMENT_POSITION_FOLLOWING), "Turn clock appeared after the work");
  assert(!document.querySelector('.inline-activity-tools'), "Raw tool details are open by default");
  document.querySelector<HTMLButtonElement>('.inline-activity-toggle')!.click();
  await until(() => document.querySelector('.inline-activity-tools li'));
  window.testWorkspace = { ...window.testWorkspace, events: [timelineEvent, { ...timelineEvent, id: "timeline-complete", timestamp: at(3), data: { ...timelineEvent.data, status: "completed" } }] };
  root.render(<Conversation />);
  await until(() => document.querySelector('.activity-step')?.getAttribute("data-state") === "Completed" && !document.querySelector('.inline-activity-state'));
  assert(document.querySelectorAll('.inline-activity-tools li').length === 1, "Tool completion duplicated the invocation or lost expansion");
  window.testWorkspace = { ...window.testWorkspace, activeRun: undefined, runs: [{ ...completed, completedAt: at(5) }],
    events: [timelineEvent, { ...timelineEvent, id: "late", timestamp: at(5), data: { ...timelineEvent.data, toolCallId: "late-call", status: "completed" } }] };
  root.render(<Conversation />);
  await until(() => document.querySelector('.turn-work-toggle')?.textContent?.includes("Worked for 5s"));
  assert(!document.querySelector('.turn-status') && !document.querySelector('.inline-activity'), "Settled progress did not fold");
  assert(document.body.textContent?.includes("The final answer") && !document.body.textContent?.includes("Checking the project now"), "Final answer folded with the work");
  document.querySelector<HTMLButtonElement>('.turn-work-toggle')!.click();
  await until(() => document.querySelector('.turn-work-body')?.textContent?.includes("Checking the project now"));
  window.testWorkspace = transcriptBase;
  let historyRetries = 0;
  window.testWorkspace = { ...window.testWorkspace, messages: [], runs: [], notice: undefined, historyLoad: { state: "loading" },
    loadSession: async () => { historyRetries++; },
  };
  root.render(<Conversation />);
  await until(() => document.querySelector('.thread-hydrating[role="status"]'));
  assert(!document.querySelector('.conversation-empty, .empty-thread'), "Existing thread flashes new-conversation UI while loading");
  window.testWorkspace = { ...window.testWorkspace, historyLoad: { state: "error", detail: "History unavailable" } };
  root.render(<Conversation />);
  await until(() => document.querySelector('.thread-history-error'));
  assert(!document.querySelector('.empty-thread'), "History failure looks like an empty conversation");
  document.querySelector<HTMLButtonElement>('.thread-history-error button')!.click();
  await until(() => historyRetries === 1);
  window.testWorkspace = { ...window.testWorkspace, historyLoad: { state: "loaded" } };
  root.render(<Conversation />);
  await until(() => document.querySelector('.empty-thread'));
  const firstHistory = { ...window.testWorkspace, hasOlderMessages: true, loadOlderMessages: async () => {}, messages: [
    { id: "history-position", sessionId: completed.sessionId, role: "assistant", content: "Saved reply", createdAt: completed.createdAt },
  ] };
  window.testWorkspace = firstHistory;
  root.render(<Conversation />);
  await until(() => document.querySelector('.load-older button'));
  document.querySelector<HTMLButtonElement>('.load-older button')!.click();
  await until(() => document.querySelector('.jump-latest'));
  window.testWorkspace = { ...firstHistory, session: { id: "empty-between", projectId: project.id }, messages: [] };
  root.render(<Conversation />);
  await until(() => document.querySelector('.empty-thread'));
  window.testWorkspace = firstHistory;
  root.render(<Conversation />);
  await until(() => document.querySelector('.msg.assistant'));
  assert(!document.querySelector('.jump-latest'), "Returning through an empty thread restored another selection's paused following state");
  root.unmount(); host.style.width = ""; window.capsule = nativeApi;
  root = createRoot(host);
  const contextBase = { ...window.testWorkspace, ready: true, connected: true, busy: false, activeRun: undefined, sendBlockReason: undefined,
    projectId: "context-project", project: { id: "context-project", workingDirectory: "/tmp/Example Project" },
    session: { id: "context-thread", projectId: "context-project", workingDirectory: "/tmp/Example Project" },
    skills: [
      { id: "review-local", name: "Review code", description: "Inspect a change", status: "installed", source: "Personal", managedExternally: true },
      { id: "review-project", name: "Review code", description: "Project conventions", status: "installed", source: "This project", tags: ["project-claude"] },
      { id: "disabled", name: "Disabled review", description: "", status: "disabled", source: "Local" },
    ],
  };
  // Optional visual evidence from the same renderer/CSS as the interaction
  // checks. The fixture contains no user's conversations or file paths.
  let previewRoot: ReturnType<typeof createRoot> | undefined;
  window.renderTurnDetailsPreview = async (expanded, theme) => {
    const settle = () => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    (document.getElementById("composer-test-styles") as HTMLStyleElement).media = "all";
    applyPreviewPalette(theme);
    host.style.cssText = "width:100%;padding:24px;box-sizing:border-box";
    previewRoot ??= createRoot(host);
    window.testWorkspace = { ...window.testWorkspace, api: { ...actualWorkspace.api, listRunEventPage: async () => ({ hasMore: false, events:
      Array.from({ length: 50 }, (_, index) => ({ id: String(index), runId: "receipt", type: "lifecycle", timestamp: "2026-01-01T12:00:00Z", message: "Recorded agent activity" })),
    }) } };
    const run = { id: "receipt", status: "failed" } as Run;
    previewRoot.render(<div style={{ maxWidth: "44rem", margin: "auto" }}><p>Hi! What would you like to work on?</p><RunSummary key={`${expanded}-${theme}`} run={run} label="Turn details"><RunEventLog runId={run.id} /><TurnVerification run={run} /></RunSummary></div>);
    await settle();
    if (expanded) {
      host.querySelector<HTMLButtonElement>(".run-summary-header")!.click(); await settle();
      host.querySelector<HTMLElement>(".run-event-log summary")!.click();
      await until(() => host.querySelector(".event-log > div"));
      const log = host.querySelector<HTMLElement>(".event-log")!;
      const repeat = log.querySelector<HTMLButtonElement>(".event-repeat");
      assert(repeat && log.children.length === 1 && repeat.textContent?.includes("50"), "Repeated activity filled the log");
      repeat!.click();
      await until(() => log.children.length === 50);
      assert(log.scrollHeight > log.clientHeight && log.clientHeight <= 300, "Long run log does not have a bounded scrolling region");
      repeat!.click();
      await until(() => log.children.length === 1);
      assert(!host.querySelector(".run-log-pages"), "Single-page log renders useless pagination");
      assert(host.scrollWidth <= host.clientWidth, "Turn details overflow a narrow conversation");
    }
  };
  window.renderActivityPreview = async (closing, theme) => {
    (document.getElementById("composer-test-styles") as HTMLStyleElement).media = "all";
    applyPreviewPalette(theme);
    host.style.cssText = "width:100%;padding:0;box-sizing:border-box";
    previewRoot ??= createRoot(host);
    await renderActivityPreview(previewRoot, host, closing);
  };
  window.renderWorktreeStoragePreview = async (theme) => {
    (document.getElementById("composer-test-styles") as HTMLStyleElement).media = "all";
    applyPreviewPalette(theme);
    host.style.cssText = "width:100%;padding:1rem;box-sizing:border-box";
    previewRoot ??= createRoot(host);
    previewRoot.render(<WorktreeStorage settings={{ ...DEFAULT_CAPSULE_SETTINGS, worktreesDirectory: "/Volumes/Development/Isolated workspaces" }} editable chooseFolder={async () => undefined} save={async () => {}} />);
    await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    assert(host.scrollWidth <= host.clientWidth, "Worktree setting overflows a narrow panel");
  };
  window.renderChannelPreview = async (surface, theme) => {
    (document.getElementById("composer-test-styles") as HTMLStyleElement).media = "all";
    host.style.cssText = "width:100%;padding:0;box-sizing:border-box";
    previewRoot ??= createRoot(host);
    applyPreviewPalette(theme);
    await renderChannelPreview(previewRoot, host, surface);
  };
  window.renderWorkspacePreview = async (surface, theme) => {
    (document.getElementById("composer-test-styles") as HTMLStyleElement).media = "all";
    host.style.cssText = `width:100%;height:100vh;padding:${surface === "sidebar" ? 0 : 16}px;box-sizing:border-box`;
    applyPreviewPalette(theme);
    document.documentElement.style.fontSize = "16px";
    const timestamp = new Date().toISOString();
    const projects = [{ id: "app", name: "Desktop app" }, { id: "site", name: "Website" }];
    const sessions = [
      { id: "approval", projectId: "app", title: "Review file permissions" },
      { id: "working", projectId: "site", title: "Improve the landing page" },
      { id: "done", projectId: "app", title: "Fix keyboard navigation" },
    ].map((session) => ({ ...session, state: "active", updatedAt: timestamp }));
    const observedAtMs = Date.now() - 60_000;
    window.testWorkspace = { ...contextBase, ready: true, sidebarCollapsed: false, sidebarWidth: 300,
      projects, sessions, projectId: "app", sessionId: "approval", approvals: [], harnessSessions: [],
      projectRuns: [
        { id: "a", sessionId: "approval", status: "approval_required", createdAt: timestamp },
        { id: "w", sessionId: "working", status: "running", createdAt: timestamp },
        { id: "d", sessionId: "done", status: "completed", hasResult: true, createdAt: timestamp },
      ], settings: DEFAULT_CAPSULE_SETTINGS, harnesses: PRESET_HARNESSES,
      api: { ...(contextBase as Record<string, unknown>).api as object, on: () => () => {}, updateStatus: async () => ({ state: "current" }),
        providerUsage: async () => ({ reports: [{ sessionId: "done", title: "Fix keyboard navigation", report: {
          providerId: "muse", tier: "Standard", observedAtMs,
          window: { usedPercent: 42, windowDurationMins: 300, resetsAtMs: observedAtMs + 3_600_000 },
          weekly: { usedPercent: 65, resetsAtMs: observedAtMs + 86_400_000 },
        } }], truncated: false }),
      },
    };
    localStorage.setItem("capsule.sidebarGrouping", "project");
    previewRoot ??= createRoot(host);
    previewRoot.render(surface === "sidebar" ? <div className="app" style={{ height: "100vh" }}><Sidebar key={`${surface}-${theme}`} /></div>
      : surface === "quota" ? <ProviderQuota /> : <div className="card"><RuntimeModeRow settings={DEFAULT_CAPSULE_SETTINGS} onPatch={() => {}} /></div>);
    await until(() => surface === "sidebar" ? document.querySelector(".sidebar")
      : surface === "quota" ? document.querySelector(".provider-quota-card") : document.querySelector('select[aria-label="Where agents run"]'));
    await new Promise((resolve) => setTimeout(resolve, 150));
  };
  window.runDiffPreviewRegressions = async () => {
    (document.getElementById("composer-test-styles") as HTMLStyleElement).media = "all";
    host.style.cssText = "width:100%;padding:24px;box-sizing:border-box";
    await runSavedPreviewLayoutRegressions(host);
  };
  window.renderDiffPreview = async (theme, scrolled) => {
    (document.getElementById("composer-test-styles") as HTMLStyleElement).media = "all";
    host.style.cssText = "width:100%;padding:380px 24px 0;box-sizing:border-box";
    document.documentElement.dataset.theme = theme;
    document.documentElement.style.fontSize = "16px";
    previewRoot ??= createRoot(host);
    const identity = `${theme}-${innerWidth}-${scrolled}`;
    previewRoot.render(<div data-diff-preview={identity}><SavedDiffFixture key={identity} /></div>);
    await until(() => host.querySelector(`[data-diff-preview="${identity}"] .changed-file-row`));
    host.querySelector<HTMLElement>(".changed-files-head")!.click();
    const scroller = await focusSavedPreview(host);
    if (scrolled) scroller.scrollLeft = 180;
    await new Promise((resolve) => setTimeout(resolve, 100));
  };
  window.renderComposerPreview = async (resting, theme = "dark") => {
    applyPreviewPalette(theme);
    window.capsule = (contextBase as Record<string, unknown>).api as typeof window.capsule;
    (document.getElementById("composer-test-styles") as HTMLStyleElement).media = "all";
    host.style.cssText = "width:100%;padding:32px;box-sizing:border-box";
    document.documentElement.style.setProperty("font-size", "16px");
    const preset = PRESET_HARNESSES.find((item) => item.id === "grok")!;
    window.testWorkspace = { ...contextBase, draft: "", attachments: [], skillId: undefined, events: [],
      session: undefined, sessionId: undefined, agentId: "grok", mode: "code", workspaceMode: "local",
      agents: [{ id: preset.id, name: preset.name }],
      harnesses: [{ ...preset, runtimeRoute: "direct", readiness: "ready", detail: "", liveSessionIds: [], dedicatedProjectIds: [] }],
      git: { isRepo: true, branch: "main", branches: ["main"], dirty: false },
    };
    previewRoot ??= createRoot(host);
    previewRoot.render(<Composer awayFromLatest={resting} />);
    await until(() => Boolean(document.querySelector(".composer--resting")) === resting && document.querySelector(".composer-context"));
    await new Promise((resolve) => setTimeout(resolve, 250));
  };
  window.renderSkillsPreview = async (theme) => {
    applyPreviewPalette(theme);
    (document.getElementById("composer-test-styles") as HTMLStyleElement).media = "all";
    host.style.cssText = "height:100vh;width:100%";
    previewRoot ??= createRoot(host);
    const entries = [
      ["Interface design", "Review layouts, typography and spacing for desktop and mobile."],
      ["Design tokens", "Organize colors and text styles."],
      ["Canvas", "Compose a visual layout."],
      ["Animation", "Plan motion and transitions."],
      ["Image tools", "Resize and optimize images."],
      ["Creative brief", "Draft a brief for the team."],
      ["Theme editor", "Refine a color palette."],
      ["Code review", "Review changes before merging."],
      ["Test runner", "Run and interpret checks."],
    ].map(([name, description], i) => ({ name, description, id: String(i), source: "studio/skills", url: `https://example.org/${i}` }));
    window.testWorkspace = { api: { isDesktop: true }, skills: [], view: "skills",
      searchSkillCatalog: async () => ({ entries, errors: [], fetchedAt: 0 }) };
    const previous = host.querySelector(".skills-directory");
    previewRoot.render(<section className="panel skills-panel"><div className="panel-inner"><SkillsDirectory key={theme} /></div></section>);
    await until(() => host.querySelector(".skills-directory") && host.querySelector(".skills-directory") !== previous);
    button("Marketplace").click();
    await until(() => host.querySelector(".skill-feature"));
    const directory = host.querySelector<HTMLElement>(".skills-directory")!;
    assert(directory.scrollWidth <= directory.clientWidth + 1, "Skills overflow the panel");
    const [add, details] = Array.from(host.querySelectorAll(".skill-feature-copy button"), (node) => node.getBoundingClientRect());
    assert(add && details && add.top === details.top && add.bottom === details.bottom, "Featured actions are misaligned");
    const picks = host.querySelectorAll<HTMLButtonElement>(".skill-art button");
    const art = host.querySelector(".skill-art")!.getBoundingClientRect();
    assert(Array.from(picks).every((pick) => {
      const bounds = pick.getBoundingClientRect();
      return bounds.left >= art.left && bounds.right <= art.right && bounds.top >= art.top && bounds.bottom <= art.bottom;
    }), "Featured skill controls extend outside the artwork");
    picks[1]!.click();
    await until(() => host.querySelector(".skill-feature h3")?.textContent === "Design tokens");
    picks[0]!.click();
    await until(() => host.querySelector(".skill-feature h3")?.textContent === "Interface design");
    const more = host.querySelector<HTMLButtonElement>(".skill-more")!;
    more.click();
    await until(() => host.querySelectorAll(".skill-catalog-row").length === 9);
    more.click();
    await until(() => host.querySelectorAll(".skill-catalog-row").length === 8);
  };
  window.renderSimulatorPreview = async (theme) => {
    applyPreviewPalette(theme);
    (document.getElementById("composer-test-styles") as HTMLStyleElement).media = "all";
    host.style.cssText = "display:flex;width:100%;height:100vh";
    previewRoot ??= createRoot(host);
    const devices = ["iPhone 17 Pro", "iPhone 17 Pro Max"].map((name, index) => ({
      udid: `preview-${index}`, name, family: "iPhone", runtime: "iOS 26.4", state: "Shutdown", touch: { state: "idle" },
    }));
    window.testWorkspace = { api: { isDesktop: true, platform: "darwin", listSimulators: async () => ({ supported: true, devices }) } };
    previewRoot.render(<ToastProvider><SimulatorPane key={theme} /></ToastProvider>);
    await until(() => host.querySelector(".simulator-attach-button")?.getBoundingClientRect().width);
  };
  window.renderReportPreview = async (theme) => {
    applyPreviewPalette(theme);
    (document.getElementById("composer-test-styles") as HTMLStyleElement).media = "all";
    host.style.cssText = "width:100%;padding:24px;box-sizing:border-box";
    previewRoot ??= createRoot(host);
    window.testWorkspace = { api: { isDesktop: true, analyticsStatus: async () => ({
      enabled: true, lastSentAt: "2026-12-15T11:07:09Z", pending: 2,
    }) } };
    previewRoot.render(<div className="settings-body"><AnalyticsSettings key={theme}
      settings={{ ...DEFAULT_CAPSULE_SETTINGS, analyticsEnabled: true }} patch={async () => {}} /></div>);
    await until(() => document.querySelector(".usage-report-status time"));
  };
  window.renderAgentControlsPreview = async (theme) => {
    await window.renderComposerPreview(false, theme);
    const session = { id: "controls-preview", projectId: "app", harnessId: "codex", harnessState: "running", openclawSessionKey: "direct:codex:codex:preview" };
    const preset = PRESET_HARNESSES.find((item) => item.id === "codex")!;
    window.testWorkspace = { ...window.testWorkspace, session, sessionId: session.id, agentId: "codex",
      api: { ...(window.testWorkspace.api as object), isDesktop: true },
      agents: [{ id: "codex", name: "Codex" }],
      harnesses: PRESET_HARNESSES.map((item) => ({ ...item, runtimeRoute: "direct", readiness: item.id === preset.id ? "ready" : "missing_cli", detail: "Setup required", liveSessionIds: item.id === preset.id ? [session.id] : [], dedicatedProjectIds: [] })),
      harnessStatuses: { [session.id]: { session, parsed: { models: { currentModelId: "model-one", availableModels: [{ modelId: "model-one", name: "Reasoning model" }, { modelId: "model-two", name: "Fast model" }] }, reported: { configOptions: [
        { id: "model", category: "model", name: "Model", currentValue: "model-one", choices: [{ value: "model-one", name: "Reasoning model" }, { value: "model-two", name: "Fast model" }] },
        { id: "reasoning_effort", category: "thought_level", name: "Reasoning effort", currentValue: "high", choices: [{ value: "high", name: "High" }, { value: "low", name: "Low" }] },
        { id: "permissions", category: "permissions", name: "Permissions", currentValue: "supervised", choices: [
          { value: "supervised", name: "Supervised", description: "Read-only sandbox. Ask before actions that need approval." },
          { value: "full-access", name: "Full access", description: "Allow commands, network access and file changes without approval prompts." },
        ] },
      ] } } } },
    };
    previewRoot!.render(<Composer key={`controls-${theme}-${innerWidth}`} />);
    await until(() => document.querySelector('[aria-label="Agent and model"]')?.textContent?.includes("High"));
  };
  window.renderFilesPreview = async (width, openFile, theme) => {
    if (theme) applyPreviewPalette(theme);
    (document.getElementById("composer-test-styles") as HTMLStyleElement).media = "all";
    host.style.cssText = `width:${width}px;height:600px;position:relative;display:flex`;
    document.documentElement.style.fontSize = "16px";
    const files = ["README.md", "ARCHITECTURE.md", "CONTRIBUTING.md", "package.json", "pnpm-lock.yaml"].map((name) => ({ name, path: name, type: "file" }));
    window.testWorkspace = { ...contextBase, setInspectorTab: () => {}, inspectorTab: "files", inspectorOpen: true,
      projectId: "files-preview", project: { id: "files-preview", workingDirectory: "/fixture/workspace" },
      session: { id: "files-preview-thread" }, files,
      requestedFile: openFile ? { path: "README.md", root: "/fixture/workspace", projectId: "files-preview", sessionId: "files-preview-thread" } : undefined,
      clearRequestedFile: () => { window.testWorkspace.requestedFile = undefined; },
      api: { ...((contextBase as Record<string, unknown>).api as object), listFiles: async () => files,
        previewFile: async () => ({ path: "README.md", kind: "text", contents: "# Workspace\n\nKeep related work in one place.\n\n## Getting started\n\nOpen a project and start a conversation. Each thread keeps its own history and changes.\n\n## Working with files\n\n| Action | Result |\n| --- | --- |\n| Preview | Read the formatted document. |\n| Source | Inspect the original Markdown. |\n\nSelect a passage to share it with your agent.\n", revision: "fixture", size: 120, truncated: false }),
      },
    };
    previewRoot ??= createRoot(host);
    const previousPanel = host.querySelector(".panel-inspector");
    previewRoot.render(<Inspector key={`${width}-${openFile}-${theme}`} />);
    await until(() => {
      const panel = host.querySelector(".panel-inspector");
      return panel && panel !== previousPanel;
    });
    if (theme) host.querySelector<HTMLElement>(".panel-inspector")!.style.minWidth = `${width}px`;
    await until(() => openFile ? document.querySelector(".file-preview") : document.querySelector(".panel-tree-item"));
    await new Promise((resolve) => setTimeout(resolve, 250));
  };
  let slowFiles!: (files: unknown[]) => void;
  let contextSearchCalls = 0;
  window.capsule = { ...nativeApi, searchFiles: async (_project: string, query: string) => { contextSearchCalls++; if (query === "slow") return new Promise((resolve) => { slowFiles = resolve; }); return [{ name: "with spaces.ts", path: "src/with spaces.ts", type: "file" }]; } } as typeof nativeApi;
  root.render(<ComposerContextFixture base={contextBase} />);
  await until(() => document.querySelector('textarea[aria-label="Message"]'));
  const composerInput = document.querySelector<HTMLTextAreaElement>('textarea[aria-label="Message"]')!;
  composerInput.focus(); composerInput.setSelectionRange(composerInput.value.length, composerInput.value.length);
  composerInput.dispatchEvent(new KeyboardEvent("keyup", { key: "ArrowRight", bubbles: true }));
  await until(() => document.querySelectorAll('.suggest-menu [role="option"]').length === 2);
  assert(!document.querySelector('.suggest-menu')?.textContent?.includes("Disabled"), "Disabled skill is selectable");
  composerInput.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
  await until(() => window.testWorkspace.skillId === "review-local" && window.testWorkspace.draft === "Please use ");
  assert(document.querySelector('.composer-skill-chip')?.textContent?.includes("Review code"), "Skill selection did not render a removable chip");
  button("Change").click();
  await until(() => document.querySelector('input[aria-label="Search skills"]'));
  fill('input[aria-label="Search skills"]', "review code");
  await until(() => document.querySelectorAll('.suggest-menu [role="option"]').length === 2);
  assert(document.querySelector('.suggest-menu')?.textContent?.includes("Project"), "Picker hid distinct skill sources");
  button("Project files").click();
  await until(() => document.querySelector('input[aria-label="Search project files"]'));
  fill('input[aria-label="Search project files"]', "slow");
  await until(() => Boolean(slowFiles));
  fill('input[aria-label="Search project files"]', "fast");
  await until(() => document.querySelector('.suggest-name')?.textContent === "with spaces.ts");
  slowFiles([{ name: "stale.ts", path: "stale.ts", type: "file" }]);
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert(!document.querySelector('.suggest-menu')?.textContent?.includes("stale.ts"), "An older file search replaced the latest results");
  assert(contextSearchCalls < 6, "File search was not bounded/debounced");
  document.querySelector<HTMLButtonElement>('.suggest-menu [role="option"]')!.click();
  await until(() => (window.testWorkspace.attachments as Array<{ path: string }>)[0]?.path === "/tmp/Example Project/src/with spaces.ts");
  assert(window.testWorkspace.draft === "Please use ", "Attaching a file overwrote the draft");
  document.querySelector<HTMLButtonElement>('[aria-label="Remove selected skill"]')!.click();
  await until(() => !window.testWorkspace.skillId);
  root.unmount(); root = createRoot(host);
  const taskRun = { id: "task-run", sessionId: "context-thread", projectId: "context-project", agentId: "general", status: "running", prompt: "Review the changes" } as Run;
  window.testWorkspace = { ...contextBase, runs: [taskRun], events: [], agents: [], harnesses: [], stoppingRunIds: [] };
  root.render(<ThreadAgents />);
  await until(() => document.body.textContent?.includes("No subagents in this turn"));
  assert(!document.body.textContent?.includes("Spawn"), "Agents panel still launches unrelated harness sessions");
  const taskEvent = { id: "task-event", runId: taskRun.id, sessionId: taskRun.sessionId, type: "tool", data: { toolCallId: "task", status: "in_progress", delegation: { role: "reviewer", title: "Review changes" } } };
  window.testWorkspace = { ...window.testWorkspace, events: [taskEvent] }; root.render(<ThreadAgents />);
  await until(() => document.querySelector('[aria-label="Delegated task"]')?.textContent?.includes("Running"));
  assert(!document.querySelector('[aria-label="Delegated task"]')?.textContent?.includes("not reported"), "A delegated task printed a not-reported placeholder");
  window.testWorkspace = { ...window.testWorkspace, runs: [{ ...taskRun, status: "completed" }] }; root.render(<ThreadAgents />);
  await until(() => document.querySelector('[aria-label="Delegated task"]')?.textContent?.includes("Last reported"));
  window.testWorkspace = { ...window.testWorkspace, session: { id: "other" } }; root.render(<ThreadAgents />);
  await until(() => !document.querySelector('[aria-label="Delegated task"]'));
  root.unmount(); window.capsule = nativeApi;
  root = createRoot(host);
  const layoutStyles = document.querySelector<HTMLStyleElement>("#composer-test-styles")!;
  layoutStyles.media = "all";
  for (const size of [16, 20]) {
    document.documentElement.style.fontSize = `${size}px`;
    for (const width of [220, 264, 352]) {
      root.render(<aside className="sidebar-scroll" style={{ width }}>
        <div className="project-block">
          <div className="project-row">
            <button className="project-toggle"><ChevronRightIcon size={12} /></button>
            <span className="row-slot project-icon"><ProjectMark name="Project" /></span>
            <span data-align="title">Project</span><span />
          </div>
          <div className="project-row"><button className="project-toggle"><ChevronRightIcon size={12} /></button>
            <span className="row-slot project-icon"><ProjectMark name="Inbox" /></span><span>Inbox</span><span /></div>
          <input aria-label="Rename fixture" defaultValue="Project" />
          <div className="session-list">
            <div className="sidebar-empty"><span data-align="empty">No conversations</span></div>
            <div className="session-label"><span data-align="label">Pinned</span></div>
            <button className="show-more"><span data-align="more">Show more</span></button>
          </div>
        </div>
      </aside>);
      await until(() => document.querySelector<HTMLElement>(".sidebar-scroll")?.style.width === `${width}px`);
      for (const slot of Array.from(document.querySelectorAll(".project-icon"))) {
        const box = slot.getBoundingClientRect();
        const glyph = slot.querySelector("svg, .project-initial")!.getBoundingClientRect();
        assert(Math.abs(box.top + box.height / 2 - glyph.top - glyph.height / 2) < 1, "Sidebar glyph is not vertically centered");
      }
      const left = document.querySelector('[data-align="title"]')!.getBoundingClientRect().left;
      for (const key of ["empty", "label", "more"]) {
        const actual = document.querySelector(`[data-align="${key}"]`)!.getBoundingClientRect().left;
        assert(Math.abs(actual - left) < 1, `${key} does not align at ${width}px / ${size}px type`);
      }
      const input = document.querySelector<HTMLInputElement>('[aria-label="Rename fixture"]')!;
      const styles = getComputedStyle(input);
      const textLeft = input.getBoundingClientRect().left + parseFloat(styles.paddingLeft) + parseFloat(styles.borderLeftWidth);
      assert(Math.abs(textLeft - left) < 1, "Renaming moves the title out of alignment");
    }
  }
  root.unmount();
  document.documentElement.style.removeProperty("font-size");
  phase("UI polish");
  await runUiPolishRegressions(host);
  await runCommitControlRegressions(host);
  phase("screenshots");
  await runScreenshotRegressions(host);
  phase("ownership");
  await runOwnershipRegressions(host);
  phase("runtime extensions");
  await runRuntimeExtensionRegressions(host);
  phase("interface");
  await runInterfaceRegressions(host, contextBase);
  phase("panels");
  await runPanelRegressions(host, contextBase);
  await runGitPaletteRegressions(host, contextBase);
  phase("sidebar navigation");
  await runSidebarNavigationRegressions(host, contextBase);
  phase("simulator");
  await runSimulatorRegressions(host, contextBase);
  phase("follow-ups");
  await runFollowupRegressions(host, contextBase);
  phase("board");
  await runBoardRegressions(host, contextBase);
  await runBestOfNRegressions(host, contextBase);
  phase("activity and startup");
  await runActivityRegressions(host);
  await runNoticeRegressions(host);
  await runFeatureReviewRegressions(host);
  await runToastRegressions(host);
  await runProjectActionRegressions(host);
  await runChannelRegressions(host);
  phase("composer layout matrix");
  await runComposerLayoutRegressions(host, contextBase);
  phase("model picker");
  await runModelPickerRegressions(host, contextBase);
  phase("dictation");
  await runDictationRegressions(host, contextBase);
  phase("native settings");
  await runMuseSettingsRegressions(host, contextBase);
  phase("keyboard shortcuts settings");
  await runKeybindingsRegressions(host, contextBase);
  await runWebAccessRegressions(host);
  phase("agent store, sign-in and first run");
  await runOnboardingRegressions(host);
  await runWorktreeStorageRegressions(host);
  await runNavigationRecoveryRegressions(host);
  phase("saved previews");
  await runSavedPreviewRegressions(host);
  await runSavedPreviewLayoutRegressions(host);
  phase("workspace extensions");
  await runWorkspaceExtensionRegressions(host, contextBase);
  phase("composer context sources");
  await runComposerContextRegressions(host, contextBase);
  phase("composer keyboard");
  await runComposerKeyboardRegressions(host, contextBase);
  phase("files layout and navigation");
  await runFilesRegressions(host, contextBase);
  phase("review hunk actions");
  await runReviewHunkRegressions(host, contextBase);
  phase("Markdown rendering and themes");
  await runMarkdownRegressions(host);
  phase("backdrop surfaces");
  await runBackdropRegressions(host);
  phase("complete");
  layoutStyles.media = "not all";
  return "Renderer regressions passed: recovery, editor ownership and memoization, browser navigation and discovery, bounded diff pages and review notes, terminal persistence, send admission, 1,000 stream frames without snapshot reloads, reconnect/history reconciliation.";
};
