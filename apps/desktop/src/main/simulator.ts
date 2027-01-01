import { spawn } from "node:child_process";
import path from "node:path";
import { app, nativeImage } from "electron";
import type { Simulator, SimulatorAction, SimulatorActionResult, SimulatorApp, SimulatorElement, SimulatorDeviceSettings, SimulatorFrame, SimulatorInventory, SimulatorOrientation } from "@capsule/shared";
import {
  SimulatorBridge,
  appearance,
  assertUdid,
  boot,
  clearLocation,
  contentSize,
  increaseContrast,
  isRecording,
  launch,
  listApps,
  listDevices,
  openUrl,
  push,
  readElements,
  reveal,
  revealed,
  screenshot,
  setAppearance,
  setContentSize,
  setIncreaseContrast,
  setLocation,
  setPrivacy,
  setStatusBar,
  shutdown,
  startRecording,
  stopAllRecordings,
  stopRecording,
  support,
  terminate,
} from "@capsule/simulator";

/**
 * The desktop side of the Simulator surface. The package speaks `simctl` and
 * runs the touch bridge; this module bounds what crosses IPC: one capture in
 * flight per device, a JPEG small enough to send a few times a second, and
 * one typed action per control so the renderer never hands main a command
 * line. The bridge is built on first use into the profile's cache.
 */

/** Longest edge of a frame sent to the renderer. A 3x iPhone frame is ~2900px tall. */
const FRAME_MAX_EDGE = 1200;
const FRAME_QUALITY = 72;

const inFlight = new Map<string, Promise<SimulatorFrame>>();
let bridge: SimulatorBridge | undefined;

/** One bridge: the agent tools share the panel's sessions. */
export function touchBridge(): SimulatorBridge {
  bridge ??= new SimulatorBridge({
    projectDir: app.isPackaged ? path.join(process.resourcesPath, "simulator-bridge") : path.join(__dirname, "../../native/simulator-bridge"),
    cacheDir: path.join(app.getPath("userData"), "simulator-bridge"),
    log: (line) => console.log(line),
  });
  return bridge;
}

export async function touchReady(udid: string): Promise<{ width: number; height: number }> {
  const touch = touchBridge();
  const status = touch.status(udid);
  if (status.state === "ready") return { width: status.width, height: status.height };
  const availability = await touch.available();
  if (!availability.available) throw new Error(availability.detail ?? "Touch input is unavailable on this Mac.");
  touch.retry(udid);
  return touch.ensure(udid);
}

export async function stopSimulators(): Promise<void> {
  bridge?.stopAll();
  stopAllRecordings();
  clearInterval(idleTimer);
  if (!started.size || await revealed()) return;
  // Not waited for: a shutdown takes longer than quitting should.
  for (const udid of started.keys()) spawn("xcrun", ["simctl", "shutdown", udid], { detached: true, stdio: "ignore" }).unref();
}

/*
 * Simulators Capsule started, and when each was last watched or used. One takes
 * gigabytes of memory, so it is shut down again once nobody needs it. A device
 * somebody else started is never in here.
 */
const started = new Map<string, number>();
const IDLE_MS = { attached: 60 * 60_000, detached: 10 * 60_000 };
let idleTimer: NodeJS.Timeout | undefined;

export function usedSimulator(udid: string): void {
  if (started.has(udid)) started.set(udid, Date.now());
}

let agentsWorking: () => boolean = () => false;
/** An agent may be using a device through its own commands, which Capsule cannot see. */
export function watchAgentsWorking(working: () => boolean): void {
  agentsWorking = working;
}

/** Shuts down what Capsule started and nobody has used for a while. */
export async function shutIdleSimulators(now = Date.now()): Promise<void> {
  const kept = new Set(attached.values());
  const idle = [...started].filter(([udid, at]) => now - at >= (kept.has(udid) ? IDLE_MS.attached : IDLE_MS.detached) && !isRecording(udid)).map(([udid]) => udid);
  if (!idle.length || agentsWorking() || await revealed()) return;
  for (const udid of idle) await perform(udid, { type: "shutdown" }).catch(() => undefined);
}

/*
 * Which simulator each thread's agent may see and drive. Set only from the
 * panel's Attach control; an agent cannot attach a device for itself, and
 * detaching cuts a running agent off at its next call.
 */
const attached = new Map<string, string>();

export function attachSimulator(threadId: unknown, udid: unknown): void {
  if (typeof threadId !== "string" || !threadId) throw new Error("Attach needs a conversation.");
  if (udid === undefined || udid === null) { attached.delete(threadId); return; }
  attached.set(threadId, assertUdid(udid));
}

export function attachedSimulator(threadId: string): string | undefined {
  return attached.get(threadId);
}

export async function simulatorSettings(udid: unknown): Promise<SimulatorDeviceSettings> {
  const id = assertUdid(udid);
  const [style, size, contrast] = await Promise.all([
    appearance(id).catch(() => "unknown" as const),
    contentSize(id).catch(() => undefined),
    increaseContrast(id).catch(() => undefined),
  ]);
  const touch = bridge?.status(id);
  let orientation: SimulatorOrientation | undefined;
  if (touch?.state === "ready") {
    const status = await bridge!.command(id, { type: "status", candidates: await appsInFront(id) }).catch(() => undefined);
    if (typeof status?.orientation === "string") orientation = status.orientation as SimulatorOrientation;
  }
  return {
    ...(style === "light" || style === "dark" ? { appearance: style } : {}),
    ...(size ? { contentSize: size } : {}),
    ...(contrast !== undefined ? { increaseContrast: contrast } : {}),
    ...(orientation ? { orientation } : {}),
    recording: isRecording(id),
  };
}

export async function simulatorInventory(): Promise<SimulatorInventory> {
  const availability = await support();
  if (!availability.supported) return { supported: false, reason: availability.reason, devices: [] };
  const [devices, touch] = await Promise.all([listDevices(), touchBridge().available()]);
  return {
    supported: true,
    devices: devices.map((device): Simulator => ({
      ...device,
      touch: touch.available ? touchBridge().status(device.udid) : { state: "unavailable", detail: touch.detail ?? "Touch input is unavailable." },
      recording: isRecording(device.udid),
    })),
  };
}

const appCache = new Map<string, { at: number; apps: SimulatorApp[] }>();

export async function simulatorApps(udid: unknown): Promise<SimulatorApp[]> {
  const id = assertUdid(udid);
  const apps = await listApps(id);
  appCache.set(id, { at: Date.now(), apps });
  return apps;
}

/** Apps that may be in front: the person's own, then the system apps they are likely to be using. Kept for a moment only, so that one just installed is seen. */
export async function appsInFront(udid: string, keptMs = 5_000): Promise<string[]> {
  const cached = appCache.get(udid);
  const apps = cached && Date.now() - cached.at < keptMs ? cached.apps : await simulatorApps(udid).catch(() => cached?.apps ?? []);
  const own = apps.filter((item) => item.type === "User").map((item) => item.bundleId);
  return [...own, "com.apple.Preferences", "com.apple.mobilesafari", "com.apple.MobileSMS", "com.apple.mobilenotes"].slice(0, 40);
}

/** The screen as a PNG, by the quicker way when there is one. */
export async function simulatorPicture(udid: string): Promise<Buffer> {
  if (bridge?.status(udid).state !== "ready") return screenshot(udid);
  return await bridge.frame(udid, await appsInFront(udid, 60_000)).catch(() => undefined) ?? screenshot(udid);
}

/** What is on the screen of the app in front, or of the alert over it. */
export async function simulatorElements(udid: unknown): Promise<SimulatorElement[]> {
  const id = assertUdid(udid);
  usedSimulator(id);
  await touchReady(id);
  return readElements((await touchBridge().command(id, { type: "screen", candidates: await appsInFront(id) })).elements);
}

/** Coalesce: a renderer asking twice while a capture runs gets the same frame. */
export function simulatorFrame(udid: unknown): Promise<SimulatorFrame> {
  const id = assertUdid(udid);
  const pending = inFlight.get(id);
  if (pending) return pending;
  usedSimulator(id);
  const capture = (async () => {
    const png = await simulatorPicture(id);
    const image = nativeImage.createFromBuffer(png);
    const { width, height } = image.getSize();
    if (!width || !height) throw new Error("The simulator did not return a frame. Is it booted?");
    const longest = Math.max(width, height);
    const scaled = longest > FRAME_MAX_EDGE ? image.resize(width >= height ? { width: FRAME_MAX_EDGE } : { height: FRAME_MAX_EDGE }) : image;
    const touch = bridge?.status(id);
    return {
      udid: id,
      dataUrl: `data:image/jpeg;base64,${scaled.toJPEG(FRAME_QUALITY).toString("base64")}`,
      pixelWidth: width,
      pixelHeight: height,
      ...(touch?.state === "ready" ? { pointWidth: touch.width, pointHeight: touch.height } : {}),
      capturedAt: new Date().toISOString(),
    } satisfies SimulatorFrame;
  })();
  inFlight.set(id, capture);
  // Both outcomes handled here: `finally` would make a second promise that rejects with nobody listening.
  const settled = () => { if (inFlight.get(id) === capture) inFlight.delete(id); };
  void capture.then(settled, settled);
  return capture;
}

function isAction(value: unknown): value is SimulatorAction {
  return Boolean(value) && typeof value === "object" && typeof (value as { type?: unknown }).type === "string";
}

function point(value: unknown, name: string): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > 10_000) throw new Error(`Invalid ${name} coordinate.`);
  return Math.round(value * 10) / 10;
}

const seconds = (durationMs: unknown, fallback: number, max: number) =>
  Math.min(Math.max(typeof durationMs === "number" && Number.isFinite(durationMs) ? durationMs : fallback, 50), max) / 1000;

const ORIENTATIONS: SimulatorOrientation[] = ["portrait", "landscapeLeft", "landscapeRight", "portraitUpsideDown"];

function recordingFile(id: string): string {
  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  return path.join(app.getPath("downloads"), `Simulator ${id.slice(0, 8)} ${stamp}.mp4`);
}

const INPUT: ReadonlySet<string> = new Set(["tap", "press", "swipe", "pinch", "text", "key", "button"]);
const inputs = new Map<string, Promise<unknown>>();

/** Taps and keys reach a device in the order they were made, though typing sometimes has to look up its apps first. */
export async function simulatorAct(udid: unknown, action: unknown): Promise<SimulatorActionResult | void> {
  const id = assertUdid(udid);
  if (!isAction(action)) throw new Error("Unknown simulator action.");
  usedSimulator(id);
  if (!INPUT.has(action.type)) return perform(id, action);
  const turn = (inputs.get(id) ?? Promise.resolve()).catch(() => undefined).then(() => perform(id, action));
  inputs.set(id, turn);
  try { return await turn; } finally { if (inputs.get(id) === turn) inputs.delete(id); }
}

/** One switch, one validated operation each; unknown types fail rather than pass through. */
async function perform(id: string, action: SimulatorAction): Promise<SimulatorActionResult | void> {
  const touch = touchBridge();
  switch (action.type) {
    case "boot":
      if (!await boot(id)) return;
      started.set(id, Date.now());
      idleTimer ??= setInterval(() => void shutIdleSimulators(), 60_000).unref();
      return;
    case "shutdown":
      started.delete(id);
      touch.stop(id);
      if (isRecording(id)) await stopRecording(id).catch(() => undefined);
      return shutdown(id);
    case "rotate":
      if (!ORIENTATIONS.includes(action.orientation)) throw new Error("Unknown orientation.");
      await touch.command(id, { type: "orientation", value: action.orientation, candidates: await appsInFront(id) });
      return;
    case "contentSize":
      if (action.size !== "increment" && action.size !== "decrement") throw new Error("Text size changes one step at a time.");
      return setContentSize(id, action.size);
    case "contrast": return setIncreaseContrast(id, action.enabled === true);
    case "statusBar":
      if (action.mode !== "clean" && action.mode !== "clear") throw new Error("Unknown status bar mode.");
      return setStatusBar(id, action.mode);
    case "location": return setLocation(id, action.latitude, action.longitude);
    case "clearLocation": return clearLocation(id);
    case "push":
      if (typeof action.title !== "string" || typeof action.body !== "string") throw new Error("A notification needs a title and a body.");
      return push(id, action.bundleId, action.title, action.body);
    case "privacy": return setPrivacy(id, action.action, action.service, typeof action.bundleId === "string" && action.bundleId ? action.bundleId : undefined);
    case "record":
      if (action.mode === "start") return startRecording(id, recordingFile(id));
      if (action.mode === "stop") return { file: await stopRecording(id) };
      throw new Error("Unknown recording mode.");
    case "reveal": return reveal(id);
    case "appearance":
      if (action.style !== "light" && action.style !== "dark") throw new Error("Choose light or dark.");
      return setAppearance(id, action.style);
    case "openUrl": return openUrl(id, action.url);
    case "launch": return launch(id, action.bundleId);
    case "terminate": return terminate(id, action.bundleId);
    case "connect": await touchReady(id); return;
    case "tap": await touch.command(id, { type: "tap", x: point(action.x, "x"), y: point(action.y, "y") }); return;
    case "press": await touch.command(id, { type: "press", x: point(action.x, "x"), y: point(action.y, "y"), duration: seconds(action.durationMs, 800, 10_000) }); return;
    case "swipe":
      await touch.command(id, { type: "swipe", x: point(action.fromX, "x"), y: point(action.fromY, "y"), toX: point(action.toX, "x"), toY: point(action.toY, "y"), duration: seconds(action.durationMs, 100, 5_000) });
      return;
    case "pinch":
      if (typeof action.scale !== "number" || !Number.isFinite(action.scale)) throw new Error("A pinch needs a scale.");
      await touch.command(id, { type: "pinch", scale: Math.min(Math.max(action.scale, 0.1), 10), candidates: await appsInFront(id) });
      return;
    case "text":
      if (typeof action.text !== "string" || action.text.length === 0 || action.text.length > 2_000) throw new Error("Type up to 2,000 characters at a time.");
      await touch.command(id, { type: "text", text: action.text, candidates: await appsInFront(id) });
      return;
    case "key":
      if (action.key !== "return" && action.key !== "delete") throw new Error("Unknown key.");
      await touch.command(id, { type: "key", key: action.key, candidates: await appsInFront(id) });
      return;
    case "button":
      if (action.name !== "HOME") throw new Error("Unknown simulator button.");
      await touch.command(id, { type: "home" });
      return;
    default: throw new Error("Unknown simulator action.");
  }
}
