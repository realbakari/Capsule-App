import { createRoot } from "react-dom/client";
import { Inspector as Panel } from "../features/shell/Inspector";
import { Toasts } from "../features/toasts/Toasts";
import { ToastProvider } from "../lib/toasts";
import { assert, click, settle, until } from "./control-harness";

/* The panel with the toast stack beside it, as the app renders it. */
function Inspector() {
  return <ToastProvider><Panel /><Toasts /></ToastProvider>;
}
import type { ResolvedContext, Simulator, SimulatorAction, SimulatorElement, SimulatorFrame, SimulatorInventory, SimulatorTouch } from "@capsule/shared";

/** Open one of the pane's header menus and choose an item in it. */
const choose = async (menu: string, item: string) => {
  const trigger = Array.from(document.querySelectorAll<HTMLButtonElement>(".simulator-menu-trigger")).find((node) => node.textContent?.trim() === menu);
  assert(trigger, `No menu called ${menu}`);
  trigger.click();
  await settle();
  const entry = Array.from(document.querySelectorAll<HTMLButtonElement>(".simulator-menu-list [role=menuitem]")).find((node) => node.textContent?.trim() === item);
  assert(entry, `No item called ${item} in ${menu}`);
  assert(!entry.disabled, `${menu} → ${item} is disabled`);
  entry.click();
  await settle();
};

/** A 2x1 JPEG is enough for an <img> to lay out; the frame reports a phone-sized framebuffer. */
const FRAME_DATA = "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAIBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AVN//2Q==";

const unavailable = { state: "unavailable", detail: "Install Xcode to get touch input." } satisfies SimulatorTouch;
const booted: Simulator = { udid: "1F0BAB41-6C6A-48F4-8D60-A0FA315A06B7", name: "iPhone 17 Pro Max", runtime: "iOS 26.4", family: "iPhone", state: "Booted", touch: unavailable, recording: false };
const asleep: Simulator = { udid: "0D11CEBC-A627-49D6-8720-B562C71A0979", name: "iPhone 17 Pro", runtime: "iOS 26.4", family: "iPhone", state: "Shutdown", touch: unavailable, recording: false };
const ATTACHED_KEY = "capsule.simulator.attached:thread-sim";

export async function runSimulatorRegressions(host: HTMLElement, base: Record<string, unknown>) {
  const previous = window.testWorkspace;
  const savedDevice = localStorage.getItem("capsule.simulator.udid");
  localStorage.removeItem("capsule.simulator.udid");
  localStorage.removeItem(ATTACHED_KEY);
  const root = createRoot(host);
  const actions: Array<{ udid: string; action: SimulatorAction }> = [];
  const attachments: Array<string | undefined> = [];
  const opened: string[] = [];
  const notices: string[] = [];
  let frames = 0;
  let cancelled = false;
  let recording = false;
  const withTouch = (touch: SimulatorTouch, devices: Simulator[] = [booted, asleep]): SimulatorInventory => ({ supported: true, devices: devices.map((device) => device.udid === booted.udid ? { ...device, touch, recording } : device) });
  let inventory: SimulatorInventory = withTouch(unavailable);
  const tabs: string[] = [];
  const listeners = new Set<(payload: unknown) => void>();
  const picked: ResolvedContext[] = [];
  const pictures: Uint8Array[] = [];
  const api = {
    ...(base.api as object), isDesktop: true, platform: "darwin",
    listSimulators: async () => inventory,
    listSimulatorApps: async () => [{ bundleId: "com.example.Demo", name: "Demo", type: "User" }, { bundleId: "com.apple.Preferences", name: "Settings", type: "System" }],
    readSimulatorSettings: async () => ({ appearance: "light", contentSize: "medium", increaseContrast: false, recording }),
    on: (channel: string, listener: (payload: unknown) => void) => { if (channel === "state") listeners.add(listener); return () => listeners.delete(listener); },
    simulatorElements: async (): Promise<SimulatorElement[]> => [
      { role: "button", label: "Tide table", id: "tides", x: 20, y: 400, width: 400, height: 160 },
      { role: "text", label: "High water", x: 180, y: 460, width: 80, height: 36 },
    ],
    attachSimulator: async (_thread: string, udid: string | undefined) => { attachments.push(udid); },
    simulatorScreen: async (udid: string): Promise<SimulatorFrame> => {
      frames += 1;
      const touch = inventory.devices.find((device) => device.udid === udid)?.touch;
      return { udid, dataUrl: FRAME_DATA, pixelWidth: 1320, pixelHeight: 2868, ...(touch?.state === "ready" ? { pointWidth: touch.width, pointHeight: touch.height } : {}), capturedAt: new Date().toISOString() };
    },
    simulatorAction: async (udid: string, action: SimulatorAction) => {
      actions.push({ udid, action });
      if (action.type === "record") { recording = action.mode === "start"; inventory = withTouch(inventory.devices.find((d) => d.udid === booted.udid)!.touch); return recording ? undefined : { file: "/tmp/sim.mp4" }; }
      return undefined;
    },
  };
  const fixture = {
    ...base, project: undefined, projectId: undefined, session: { id: "thread-sim" }, files: [{ name: "App.xcodeproj", path: "App.xcodeproj", type: "directory" }], steps: [], artifacts: [], sessions: [{ id: "thread-sim", title: "This one" }, { id: "thread-other", title: "Fix the harbour map" }], harnesses: [], harnessSessions: [],
    git: undefined, settings: { agentSimulatorAccess: true }, inspectorOpen: true, inspectorTab: "launcher", requestedFile: undefined, clearRequestedFile: () => {},
    toggleInspector: () => { cancelled = true; }, setInspectorOpen: () => {}, setInspectorTab: (tab: string) => { tabs.push(tab); window.testWorkspace = { ...window.testWorkspace, inspectorTab: tab }; root.render(<Inspector />); },
    attachContext: async (context: ResolvedContext) => { picked.push(context); return true; }, attachImage: async (png: Promise<Uint8Array>) => { pictures.push(await png); return true; },
    setNotice: (notice: string) => notices.push(notice), openPath: async (target: string) => { opened.push(target); }, api,
  };
  try {
    // The chooser offers Simulator for a folder that looks like an app, with no project needed;
    // where it can never run (a paired viewer, a non-Mac) it is not drawn at all.
    window.testWorkspace = fixture;
    root.render(<Inspector />); await settle();
    const card = () => Array.from(document.querySelectorAll<HTMLButtonElement>(".panel-launcher-row")).find((node) => node.textContent?.includes("Simulator"));
    assert(card() && !card()!.disabled, "Chooser hid the simulator for an app folder without a project");
    window.testWorkspace = { ...fixture, files: [{ name: "package.json", path: "package.json", type: "file" }] };
    root.render(<Inspector />); await settle();
    assert(!card(), "Chooser offered the simulator for a folder that is not an app");
    window.testWorkspace = { ...fixture, api: { ...api, isDesktop: false } };
    root.render(<Inspector />); await settle();
    assert(!card(), "Paired viewer was offered a simulator");
    window.testWorkspace = { ...fixture, api: { ...api, platform: "win32" } };
    root.render(<Inspector />); await settle();
    assert(!card(), "A non-Mac was offered a simulator");

    // Opening it: the booted device is chosen but nothing streams until the user attaches it.
    window.testWorkspace = fixture;
    root.render(<Inspector />); await settle();
    card()!.click();
    assert(tabs.at(-1) === "simulator", "Choosing Simulator did not select its tab");
    root.render(<Inspector />);
    await until(() => document.querySelector(".simulator-picker-trigger")?.textContent?.includes("iPhone 17 Pro Max"));
    await until(() => document.querySelector(".simulator-attach"));
    assert(document.querySelector(".simulator-bezel"), "Phone frame is missing before attach");
    assert(host.textContent?.includes("This simulator is running."), "Attach card did not state the device is running");
    assert(host.textContent?.includes("Xcode and Simulator installed"), "Attach card did not confirm Xcode");
    assert(host.textContent?.includes("agent control") && host.textContent.includes("entire simulator screen"), "Attach card did not say the agent gets access");
    await new Promise((resolve) => setTimeout(resolve, 450));
    assert(frames === 0, "Frames streamed before the device was attached");
    assert(!host.querySelector(".simulator-toolbar"), "Idle simulator showed an inactive toolbar");
    assert(host.querySelector(".simulator-attach")?.textContent?.includes(unavailable.detail), "Missing touch input was not explained");
    click("Cancel");
    assert(cancelled && !attachments.some(Boolean), "Cancel did not close the panel without granting access");
    const deviceButton = host.querySelector<HTMLButtonElement>(".simulator-attach-more")!;
    deviceButton.click();
    await until(() => host.querySelector(".simulator-attach-menu"));
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    await until(() => !host.querySelector(".simulator-attach-menu"));
    await until(() => document.activeElement === host.querySelector(".simulator-attach-more"), "Escape lost the attach menu trigger");
    assert(!attachments.some(Boolean), "Opening the device menu granted access");
    deviceButton.click();
    await until(() => host.querySelector(".simulator-attach-menu"));
    host.querySelectorAll<HTMLButtonElement>(".simulator-attach-menu button")[1]!.click();
    await until(() => host.textContent?.includes("Attaching starts this device."));
    assert(!attachments.some(Boolean) && !actions.length, "Selecting a simulator booted it or granted access");
    deviceButton.click();
    await until(() => host.querySelector(".simulator-attach-menu"));
    host.querySelector<HTMLButtonElement>(".simulator-attach-menu button")!.click();
    await until(() => host.textContent?.includes("This simulator is running."));
    click("Attach simulator");
    await until(() => attachments.at(-1) === booted.udid);
    assert(!actions.some((entry) => entry.action.type === "boot"), "Attaching a booted device tried to boot it");
    await until(() => document.querySelector(".simulator-screen img"));
    await until(() => frames >= 2);
    const banner = document.querySelector(".simulator-banner");
    assert(banner?.textContent?.includes("View only") && banner.textContent.includes("Install Xcode to get touch input."), "View-only pane did not say why touch input is missing");
    assert(!actions.some((entry) => entry.action.type === "connect"), "Pane tried to connect touch input that is unavailable");
    const screen = document.querySelector<HTMLImageElement>(".simulator-screen img")!;
    screen.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, clientX: 10, clientY: 10, pointerId: 1, button: 0 }));
    screen.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, clientX: 10, clientY: 10, pointerId: 1, button: 0 }));
    await settle();
    assert(actions.length === 0, "A view-only screen dispatched a tap");

    // Pausing stops the stream; capturing one frame is the way to get a new picture.
    await choose("View", "Pause the live screen");
    await until(() => document.querySelector(".simulator-banner.paused")?.textContent?.includes("The live screen is paused."));
    // Counted from the pause: the screen is still live while the menu opens, which can take several frames on a busy machine.
    const streamed = frames;
    await new Promise((resolve) => setTimeout(resolve, 600));
    const paused = frames;
    await new Promise((resolve) => setTimeout(resolve, 500));
    assert(frames === paused && paused <= streamed + 1, "Pausing did not stop the frame stream");
    await choose("View", "Capture one frame");
    await until(() => frames === paused + 1);

    // Controls that need no bridge still work, each as one typed action.
    await choose("Device", "Open a URL or deep link…");
    const urlInput = document.querySelector<HTMLInputElement>('[aria-label="URL to open on the simulator"]')!;
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    setValue.call(urlInput, "myapp://home");
    urlInput.dispatchEvent(new Event("input", { bubbles: true })); await settle();
    urlInput.form!.requestSubmit();
    await until(() => actions.some((entry) => entry.action.type === "openUrl" && entry.action.url === "myapp://home"));
    await choose("Device", "Installed apps…");
    await until(() => document.querySelector(".simulator-app-list"));
    assert(host.textContent?.includes("Demo") && !host.textContent.includes("com.apple.Preferences"), "Installed apps listed system apps or missed the user's");

    // Recording: start, then stop offers the saved file on a toast.
    click("Record the screen");
    await until(() => actions.some((entry) => entry.action.type === "record" && entry.action.mode === "start"));
    document.dispatchEvent(new Event("visibilitychange"));
    await until(() => document.querySelector('[aria-label="Stop recording"]'));
    click("Stop recording");
    await until(() => document.querySelector(".toast-action"));
    assert(!opened.includes("/tmp/sim.mp4"), "A stopped recording opened a player without being asked");
    document.querySelector<HTMLButtonElement>(".toast-action")!.click();
    await until(() => opened.includes("/tmp/sim.mp4"));

    // An idle bridge is connected automatically; building and failure are said out loud, with Retry.
    inventory = withTouch({ state: "idle" });
    document.dispatchEvent(new Event("visibilitychange"));
    await until(() => actions.some((entry) => entry.action.type === "connect" && entry.udid === booted.udid));
    inventory = withTouch({ state: "building", since: Date.now() });
    document.dispatchEvent(new Event("visibilitychange"));
    await until(() => document.querySelector(".simulator-banner")?.textContent?.includes("Preparing touch input"));
    inventory = withTouch({ state: "failed", detail: "xcodebuild exited with 65." });
    document.dispatchEvent(new Event("visibilitychange"));
    await until(() => document.querySelector(".simulator-banner")?.textContent?.includes("xcodebuild exited with 65."));
    const connects = actions.filter((entry) => entry.action.type === "connect").length;
    Array.from(document.querySelectorAll<HTMLButtonElement>(".simulator-banner button")).find((node) => node.textContent === "Retry")!.click();
    await until(() => actions.filter((entry) => entry.action.type === "connect").length === connects + 1);

    // With the bridge ready, a click is a tap in device points and a drag is a swipe.
    inventory = withTouch({ state: "ready", width: 440, height: 956 });
    document.dispatchEvent(new Event("visibilitychange"));
    await until(() => !document.querySelector(".simulator-banner:not(.paused)"));
    await until(() => document.querySelector<HTMLButtonElement>('[aria-label="Home"]')?.disabled === false);
    const beforeResume = frames;
    await choose("View", "Resume the live screen");
    await until(() => !document.querySelector(".simulator-banner.paused"));
    // Points arrive with the next frame; a tap on the stale frame has nothing to map to.
    await until(() => frames > beforeResume + 1);
    await until(() => document.querySelector<HTMLImageElement>(".simulator-screen img")?.getBoundingClientRect().width);
    const image = document.querySelector<HTMLImageElement>(".simulator-screen img")!;
    const rect = image.getBoundingClientRect();
    const mid = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    image.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, clientX: mid.x, clientY: mid.y, pointerId: 2, button: 0 }));
    image.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, clientX: mid.x, clientY: mid.y, pointerId: 2, button: 0 }));
    await until(() => actions.some((entry) => entry.action.type === "tap"));
    const tap = actions.find((entry) => entry.action.type === "tap")!.action as { x: number; y: number };
    assert(Math.abs(tap.x - 220) < 2 && Math.abs(tap.y - 478) < 2, `Tap did not map to the screen centre in points: ${JSON.stringify(tap)}`);
    image.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, clientX: mid.x, clientY: mid.y, pointerId: 3, button: 0 }));
    image.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, clientX: mid.x, clientY: mid.y - rect.height / 4, pointerId: 3, button: 0 }));
    await until(() => actions.some((entry) => entry.action.type === "swipe"));
    const swipe = actions.find((entry) => entry.action.type === "swipe")!.action as { fromY: number; toY: number };
    assert(swipe.toY < swipe.fromY, "Drag upward did not become an upward swipe");

    // Actual size draws one device point per CSS pixel; fit brings it back inside the pane.
    click("Actual size"); await settle();
    const actual = document.querySelector<HTMLElement>(".simulator-screen")!.getBoundingClientRect();
    assert(Math.round(actual.width) === 440 && Math.round(actual.height) === 956, `Actual size drew ${actual.width}x${actual.height}`);
    click("Fit to the pane"); await settle();
    const fitted = document.querySelector<HTMLElement>(".simulator-screen")!.getBoundingClientRect();
    assert(fitted.width < 440 && Math.abs(fitted.width / fitted.height - 440 / 956) < 0.01, "Fit did not keep the device's shape inside the pane");

    // Two fingers scroll the app once, and a pinch is a pinch.
    const swipes = () => actions.filter((entry) => entry.action.type === "swipe").length;
    const before = swipes();
    const centre = image.getBoundingClientRect();
    const wheel = (init: WheelEventInit) => image.dispatchEvent(new WheelEvent("wheel", { bubbles: true, cancelable: true, clientX: centre.left + centre.width / 2, clientY: centre.top + centre.height / 2, ...init }));
    for (let i = 0; i < 4; i += 1) assert(!wheel({ deltaY: 10 }), "Scrolling over the phone also scrolled the panel");
    await until(() => swipes() === before + 1, "Two fingers did not scroll the app once");
    wheel({ deltaY: -30, ctrlKey: true });
    await until(() => actions.some((entry) => entry.action.type === "pinch" && entry.action.scale > 1), "Spreading two fingers did not pinch the app");

    // Whoever uses the device is named above it, and the phone is outlined: any call counts, a picture too.
    const used = (udid: string, threadId: string) => listeners.forEach((listener) => listener({ command: "simulator-used", udid, threadId }));
    used(asleep.udid, "thread-other"); await settle();
    assert(!host.querySelector("[data-in-use]"), "An agent on another device outlined this one");
    const place = image.getBoundingClientRect().top;
    used(booted.udid, "thread-other");
    await until(() => host.querySelector(".simulator-bezel[data-in-use]"), "An agent's call did not outline the phone");
    const note = host.querySelector(".simulator-banner.agent")!;
    assert(note.textContent === "The agent is using this device in “Fix the harbour map”", `The note does not say who: ${note.textContent}`);
    assert(image.getBoundingClientRect().top === place && note.getBoundingClientRect().bottom <= host.querySelector(".simulator-bezel")!.getBoundingClientRect().top, "The note moved or covered the phone");

    // Picking: the smallest thing under the pointer, added with its picture. Escape leaves without adding.
    click("Pick an element");
    await until(() => host.querySelector(".simulator-pick"));
    const acted = actions.length;
    const word = host.querySelector<HTMLElement>('.simulator-pick [aria-label="Text “High water”"]')!.getBoundingClientRect();
    const hit = document.elementFromPoint(word.left + word.width / 2, word.top + word.height / 2)!;
    assert(hit.getAttribute("aria-label") === "Text “High water”", "The larger element covers the one inside it");
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    await until(() => !host.querySelector(".simulator-pick"), "Escape did not stop picking");
    assert(!picked.length, "Escape added something");
    click("Pick an element");
    (await until(() => host.querySelector<HTMLElement>('.simulator-pick [aria-label="Button “Tide table”"]'))).click();
    await until(() => pictures.length === 1, "The picked element's picture was not added");
    assert(picked[0]!.text.includes("Accessibility identifier: tides") && picked[0]!.text.includes("Position: 20, 400 pt"), `The agent is not told what was picked: ${picked[0]!.text}`);
    assert(actions.length === acted, "Picking touched the app");

    // The Tools drawer reads the device back, changes one setting per action, and can detach.
    await choose("Device", "Device tools…");
    await until(() => document.querySelector(".simulator-tools"));
    await until(() => host.textContent?.includes("Medium"));
    click("Dark");
    await until(() => actions.some((entry) => entry.action.type === "appearance" && entry.action.style === "dark"));
    click("Landscape left");
    await until(() => actions.some((entry) => entry.action.type === "rotate" && entry.action.orientation === "landscapeLeft"));
    click("Clean for screenshots");
    await until(() => actions.some((entry) => entry.action.type === "statusBar" && entry.action.mode === "clean"));
    assert(host.textContent?.includes("agent can see and drive"), "Tools drawer did not state the agent's access");
    click("Detach simulator");
    await until(() => attachments.at(-1) === undefined);
    await until(() => document.querySelector(".simulator-attach"));

    // The device picker closes on Escape, and lists states in plain words.
    document.querySelector<HTMLButtonElement>(".simulator-picker-trigger")!.click(); await settle();
    assert(document.querySelector('[role="listbox"]')?.textContent?.includes("Shut down"), "Device picker spelled a state the way the device list does");
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); await settle();
    assert(!document.querySelector('[role="listbox"]'), "Escape left the device picker open");

    // A shut-down device shows the attach card with its state, and attaching boots it.
    document.querySelector<HTMLButtonElement>(".simulator-picker-trigger")!.click(); await settle();
    Array.from(document.querySelectorAll<HTMLButtonElement>('[role="option"]')).find((node) => node.textContent?.includes("iPhone 17 Pro") && !node.textContent.includes("Max"))!.click();
    await until(() => host.textContent?.includes("Attaching starts this device."));
    assert(document.querySelector(".simulator-bezel"), "Phone frame disappeared for a shut-down device");
    click("Attach simulator");
    await until(() => actions.some((entry) => entry.action.type === "boot" && entry.udid === asleep.udid));
    await until(() => attachments.at(-1) === asleep.udid);

    // Detach is reachable from the Device menu too, not only from the Tools drawer.
    await choose("Device", "Detach simulator");
    await until(() => attachments.at(-1) === undefined);
    click("Attach simulator");
    await until(() => attachments.at(-1) === asleep.udid);

    // With agent access off in Settings, the card says so instead of promising control.
    window.testWorkspace = { ...window.testWorkspace, settings: { agentSimulatorAccess: false } };
    root.render(<Inspector />);
    await until(() => host.textContent?.includes("Agent access is off in Settings"));

    // Off macOS, or without Xcode, the pane says so instead of showing an empty list.
    inventory = { supported: false, reason: "The iOS Simulator needs macOS with Xcode installed.", devices: [] };
    document.dispatchEvent(new Event("visibilitychange"));
    await until(() => host.textContent?.includes("Simulator is not available here"));

    // Without Xcode, a Mac walks through setup; anywhere else the simulator is simply unavailable.
    inventory = { supported: false, reason: "Install Xcode and its iOS platform, then open Xcode once so its command-line tools are selected.", devices: [] };
    document.dispatchEvent(new Event("visibilitychange"));
    if (/Mac/.test(navigator.userAgent)) {
      await until(() => host.textContent?.includes("Set up a simulator"));
      assert(host.querySelector('.simulator-setup-steps li[data-state="current"]')?.textContent?.includes("Install Xcode"), "Setup did not start at Xcode");
    } else {
      await until(() => host.textContent?.includes("Install Xcode and its iOS platform"));
    }
    assert(notices.every((notice) => notice.startsWith("Recording saved")), `Unexpected notices: ${notices.join(" | ")}`);
    return "Simulator regressions passed";
  } finally {
    root.unmount();
    window.testWorkspace = previous;
    localStorage.removeItem(ATTACHED_KEY);
    if (savedDevice === null) localStorage.removeItem("capsule.simulator.udid");
    else localStorage.setItem("capsule.simulator.udid", savedDevice);
  }
}
