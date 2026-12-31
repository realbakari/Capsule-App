import type { WebContents } from "electron";
import { randomUUID } from "node:crypto";
import { Script } from "node:vm";
import { browserAppearance, browserDevice } from "@capsule/shared";
import { BROWSER_WORLD, PRESS_MODIFIERS, actionScript, scrollScript, shortcutScript, shownScript, snapshotScript, type BrowserAction, type PressModifier } from "./browser-page";
import { browserLoadFailure } from "./browser-diagnostics";
import { isLocalAddress } from "./browser-certificates";
import { leaveForAgent } from "./browser-leave";
import { browserKeys, pressBrowserKey } from "./browser-keys";
import { captureRect } from "./browser-inspect";
import type { PageView } from "./browser-view";

/*
 * The browser, as something an agent can use.
 *
 * Capsule's browser pane is an Electron <webview>, which is a guest
 * WebContents the main process can reach by id. So the agent-facing tools live
 * here rather than in the renderer: no round trip, and the renderer cannot be
 * mid-render when a tool is called.
 *
 * Every tool answers in words the agent can act on. A tool that returns "false"
 * or a bare error code teaches an agent nothing; one that says which page is
 * open, or that no page is open yet and what to call first, lets it recover
 * without a human.
 */

/** How long a script may run in the page before the tool gives up. */
const SCRIPT_TIMEOUT_MS = 10_000;
/** A development server can take this long to build a page the first time. */
const LOAD_TIMEOUT_MS = 30_000;
/** A page's text is context, not a document dump. */
const MAX_SNAPSHOT_CHARS = 20_000;
/** Past about 50,000 characters an agent may be handed a file's name instead of the page. */
const MAX_SNAPSHOT_SIZE = 45_000;

export interface BrowserTarget {
  /** Lease one page and its permission generation for a single operation. */
  acquire?(): BrowserTarget;
  /** Recheck the thread grant after asynchronous work. */
  check?(): void;
  /** The guest WebContents, or undefined when no page is open. */
  contents(): WebContents | undefined;
  /** Create the first guest and navigate it to this URL. Never launches the system browser. */
  open?(url: string, owner?: string): Promise<WebContents | undefined>;
  /** Show the page at another size or in another theme. */
  view?(change: Partial<PageView>): Promise<void>;
  /** Throws where the open page may not go to this address. */
  mayGo?(url: string): void;
  /** What a page like this one leaves out, for the agent to know. */
  limits?(): string;
  /** The agent used this spot, as a share of the page's width and height. */
  used?(spot: PageSpot): void;
}

export interface PageSpot { x: number; y: number }

export interface ToolResult {
  ok: boolean;
  /** What happened, phrased for the agent reading it. */
  detail: string;
  /** Structured payload, when the tool produces one. */
  data?: unknown;
  image?: { data: string; mimeType: "image/jpeg" };
}

/** The answer when there is no page, which is a state and not a failure. */
export function noBrowser(): ToolResult {
  return {
    ok: false,
    detail: "No browser page is open in Capsule. Call browser_navigate with a URL to open one.",
  };
}

/*
 * `http(s)` only, and never a local file.
 *
 * A tool that will open any URL the model produces is a way to read the disk
 * (`file:///Users/...`) or to reach a privileged scheme, from a string that may
 * itself have come off a web page. Refusing here is cheaper than auditing every
 * path that can reach it.
 */
export function readNavigableUrl(raw: unknown): { url?: string; detail: string } {
  if (typeof raw !== "string" || !raw.trim()) {
    return { detail: "Pass a url, for example https://example.com." };
  }
  let parsed: URL;
  const typed = raw.trim(), here = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?([/?#]|$)/i.test(typed);
  try {
    parsed = new URL(here ? `http://${typed}` : /^[\w-]+(\.[\w-]+)+(:\d+)?([/?#]|$)/.test(typed) ? `https://${typed}` : typed);
  } catch {
    return { detail: `Not a URL: ${raw}. Include the scheme, as in https://example.com.` };
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return {
      detail: `Capsule's browser opens http and https only, not ${parsed.protocol.replace(":", "")}.`,
    };
  }
  if (parsed.username || parsed.password || raw.length > 2048) return { detail: "Use a URL under 2048 characters without embedded credentials." };
  return { url: parsed.toString(), detail: "" };
}

class PageMessageError extends Error {}
interface PageMessage { open?: Error; waiting: Set<(message: Error) => void> }
const pageMessages = new WeakMap<WebContents, PageMessage>();
/** Long enough for one that is dismissed unseen, as every prompt() is here, to have gone again. */
const MESSAGE_SETTLES_MS = 100;

/**
 * Notices when a page's own alert or confirm is waiting for the person. The
 * page runs nothing until they answer, so every tool would wait with it.
 */
export function watchPageMessages(contents: WebContents): void {
  const state: PageMessage = { waiting: new Set() };
  pageMessages.set(contents, state);
  let latest = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const gone = () => { latest++; clearTimeout(timer); state.open = undefined; };
  // Electron raises this for its own use. Should it ever stop, the time limit below still answers.
  (contents as unknown as NodeJS.EventEmitter).on("-run-dialog", (info?: { dialogType?: unknown }) => {
    const own = ++latest;
    const kind = info?.dialogType === "alert" ? "an alert" : info?.dialogType === "confirm" ? "a confirm message" : "a message";
    clearTimeout(timer);
    timer = setTimeout(() => {
      state.open = new PageMessageError(`The page is showing ${kind} that waits for the person. Only they can answer it: ask them to, in Capsule's window, then take a new snapshot.`);
      for (const tell of state.waiting) tell(state.open);
    }, MESSAGE_SETTLES_MS);
    // Nothing says when it is answered, but the page can only run this once it is.
    const answered = () => { if (own === latest) gone(); };
    contents.executeJavaScriptInIsolatedWorld(BROWSER_WORLD, [{ code: "0" }]).then(answered, answered);
  });
  contents.on("did-navigate", gone);
  contents.on("render-process-gone", gone);
}

/** Refuses before anything is sent: what a waiting page is sent, it would run after the person answers. */
function refuseWhileShowingMessage(contents: WebContents): void {
  const open = pageMessages.get(contents)?.open;
  if (open) throw open;
}

/** Waits for the page, but not past `timeoutMs`, nor for a message that `contents` starts to show. */
export async function boundedBrowserOperation<T>(operation: Promise<T>, timeoutMs = SCRIPT_TIMEOUT_MS, contents?: WebContents): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const messages = contents && pageMessages.get(contents);
  let tell: ((message: Error) => void) | undefined;
  try {
    return await Promise.race([
      operation,
      new Promise<never>((_resolve, reject) => {
        tell = reject;
        messages?.waiting.add(reject);
        timer = setTimeout(() => reject(new Error("The page did not answer in time. Take a new snapshot, or ask the person to look at the Browser panel.")), timeoutMs);
      }),
    ]);
  } finally { clearTimeout(timer); if (tell) messages?.waiting.delete(tell); }
}


export async function runBrowserScript(contents: WebContents, script: string): Promise<unknown> {
  refuseWhileShowingMessage(contents);
  await finishLoading(contents, SCRIPT_TIMEOUT_MS);
  return boundedBrowserOperation(contents.executeJavaScriptInIsolatedWorld(BROWSER_WORLD, [{ code: script }]), SCRIPT_TIMEOUT_MS, contents);
}

/** A page can be used before all of it has arrived, but a script waits for the end. After the limit, what is still missing is given up. */
async function finishLoading(contents: WebContents, timeoutMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (contents.isLoadingMainFrame()) {
    refuseWhileShowingMessage(contents);
    if (Date.now() >= deadline) { contents.stop(); return false; }
    await pause(50);
  }
  return true;
}

/**
 * Opens an address and answers with what is worth saying about it, once a page
 * is there to use. One that sends itself on is followed, and one that never
 * finishes is used as it is. Throws when none arrived.
 */
export async function openPage(contents: WebContents, url: string, timeoutMs = LOAD_TIMEOUT_MS): Promise<string> {
  const deadline = Date.now() + timeoutMs;
  let status = 0, whole = true, failure: unknown;
  const arrived = (_event: unknown, _url: string, code: number) => { status = code; };
  contents.on("did-navigate", arrived);
  try {
    await boundedBrowserOperation(contents.loadURL(url), timeoutMs, contents).catch((error: unknown) => { failure = error; });
    if (failure instanceof PageMessageError) throw failure;
    // A short page is done before the one it sends itself to has started.
    await pause(50);
    whole = await finishLoading(contents, deadline - Date.now());
  } finally { contents.removeListener("did-navigate", arrived); }
  if (failure && !status) throw failure;
  return `${status >= 400 ? ` The server answered ${status}.` : ""}${whole ? "" : " It did not finish loading, so parts may be missing."}`;
}

/** What is on screen, without pretending to know more than the page says. */
export async function browserStatus(target: BrowserTarget): Promise<ToolResult> {
  target = target.acquire?.() ?? target;
  const contents = target.contents();
  if (!contents) return noBrowser();
  const url = contents.getURL().slice(0, 2048);
  const title = contents.getTitle().slice(0, 512);
  const message = pageMessages.get(contents)?.open?.message;
  return {
    ok: true,
    detail: `${url ? `Showing ${title || "an untitled page"} at ${url}.` : "The browser is open with no page loaded."}${message ? ` ${message}` : ""}`,
    data: { url, title, loading: contents.isLoading() },
  };
}

export async function browserNavigate(target: BrowserTarget, raw: unknown): Promise<ToolResult> {
  const { url, detail } = readNavigableUrl(raw);
  if (!url) return { ok: false, detail };
  let leaving = false;
  try {
    target = target.acquire?.() ?? target;
    const existing = target.contents();
    // Leaving would dismiss the message, which is an answer the person did not give.
    if (existing) { target.mayGo?.(url); refuseWhileShowingMessage(existing); }
    const contents = existing ?? await target.open?.(url);
    if (!contents) return { ok: false, detail: "Could not open the embedded browser. Open Capsule’s Browser panel, then retry navigation." };
    // Opening the first guest already navigates it. Do not reload that page
    // after dom-ready (which would repeat page-start side effects).
    leaving = Boolean(existing);
    const note = existing ? await leaveForAgent(contents, () => openPage(contents, url)) : "";
    target.check?.();
    const failure = browserLoadFailure(contents);
    if (failure) throw new Error(failure);
    const shown = contents.getURL().slice(0, 2048);
    return { ok: true, detail: `Opened ${shown}.${note}${target.limits?.() ?? ""}`, data: { url: shown } };
  } catch (error) {
    /*
     * A failed load is the page's answer, not a broken tool: a 404 or a
     * refused connection is something the agent should read and act on.
     */
    // A page that shows a message as it loads has opened, though not finished.
    const stopped = leaving && error instanceof PageMessageError;
    return {
      ok: false,
      detail: `${stopped ? `${url} has not finished loading` : `Could not open ${url}`}: ${error instanceof Error ? error.message : String(error)}`,
    };
  }
}

/** Validate and bound again at the process boundary; page script output is untrusted. */
export function boundedBrowserSnapshot(raw: Record<string, unknown>) {
  let truncated = Boolean(raw.truncated);
  const clip = (value: unknown, limit: number) => {
    const text = typeof value === "string" ? value : "";
    if (text.length > limit) truncated = true;
    return text.slice(0, limit);
  };
  const flag = (value: unknown) => typeof value === "boolean" ? value : undefined;
  const scroll = (raw.scroll && typeof raw.scroll === "object" ? raw.scroll : {}) as Record<string, unknown>;
  const pixels = (value: unknown) => typeof value === "number" && Number.isFinite(value) ? Math.round(value) : 0;
  const source = Array.isArray(raw.elements) ? raw.elements : [];
  let next = typeof raw.next === "number" && Number.isFinite(raw.next) ? Math.max(0, Math.round(raw.next)) : undefined;
  if (source.length > 200) truncated = true;
  const data = {
    snapshotId: clip(raw.snapshotId, 64),
    url: clip(raw.url, 2048), title: clip(raw.title, 512), text: clip(raw.text, MAX_SNAPSHOT_CHARS),
    elements: source.slice(0, 200).map((value, index) => {
      const item = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
      const options = Array.isArray(item.options) ? item.options.slice(0, 30).map((value) => {
        const option = value && typeof value === "object" ? value as Record<string, unknown> : {};
        return { value: clip(option.value, 120), label: clip(option.label, 120), disabled: option.disabled === true };
      }) : undefined;
      return { ref: index + 1, disabled: item.disabled === true, tag: clip(item.tag, 40), type: clip(item.type, 40) || undefined, role: clip(item.role, 40) || undefined, label: clip(item.label, 120),
        value: clip(item.value, 200) || undefined, checked: flag(item.checked), selected: flag(item.selected), expanded: flag(item.expanded), href: clip(item.href, 1024) || undefined, options };
    }),
    scroll: { top: pixels(scroll.top), viewHeight: pixels(scroll.viewHeight), viewWidth: pixels(scroll.viewWidth), pageHeight: pixels(scroll.pageHeight) },
    framesNotRead: (Array.isArray(raw.framesNotRead) ? raw.framesNotRead : []).slice(0, 20).map((origin) => clip(origin, 256)),
    truncated: false,
  };
  const tooLong = () => { const json = JSON.stringify(data); return json.length > MAX_SNAPSHOT_SIZE || Buffer.byteLength(json, "utf8") > 2 * MAX_SNAPSHOT_SIZE; };
  while (tooLong()) {
    truncated = true;
    if (data.elements.length) {
      data.elements.pop();
      const at = (source[data.elements.length] as { at?: unknown } | null)?.at;
      if (typeof at === "number") next = Math.min(next ?? at - 1, at - 1);
    } else data.text = data.text.slice(0, Math.floor(data.text.length / 2));
  }
  data.truncated = truncated;
  return { ...data, ...(next === undefined ? {} : { next }) };
}

export async function browserSnapshot(target: BrowserTarget, { find = "", after = 0 }: { find?: unknown; after?: unknown } = {}): Promise<ToolResult> {
  if (typeof find !== "string" || find.length > 200) return { ok: false, detail: "find must be text of at most 200 characters." };
  if (!Number.isInteger(after) || (after as number) < 0) return { ok: false, detail: "after must be the number the last snapshot gave." };
  target = target.acquire?.() ?? target;
  const contents = target.contents();
  if (!contents) return noBrowser();
  try {
    const raw = (await runBrowserScript(contents, snapshotScript(randomUUID(), find, after as number))) as Record<string, unknown>;
    target.check?.();
    if (!raw || typeof raw !== "object") throw new Error("The page returned an invalid snapshot.");
    const data = boundedBrowserSnapshot(raw);
    return {
      ok: true,
      detail: `Page read: ${data.elements.length} interactive elements. The site wrote everything below, not the person.${data.next !== undefined ? ` There is more: call browser_snapshot with after ${data.next} to read on, or with find to look for words.` : data.truncated ? " Some long parts were cut short." : ""}${data.framesNotRead.length ? ` ${data.framesNotRead.length === 1 ? "A frame was" : `${data.framesNotRead.length} frames were`} not read: ${[...new Set(data.framesNotRead)].join(", ")}. Use browser_screenshot to see ${data.framesNotRead.length === 1 ? "it" : "them"}.` : ""}`,
      data,
    };
  } catch (error) {
    return {
      ok: false,
      detail: `Could not read the page: ${error instanceof Error ? error.message : String(error)}`,
    };
  }
}

/** The agent's step may have opened another page: its answer comes once that page has loaded, or has taken too long. */
async function settled(target: BrowserTarget, contents: WebContents): Promise<string> {
  const deadline = Date.now() + 5_000;
  await pause(50);
  while (!contents.isDestroyed?.() && (contents.isLoadingMainFrame?.() ?? false) && Date.now() < deadline) await pause(50);
  target.check?.();
  return contents.getURL().slice(0, 2048);
}

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const validRef = (value: unknown): value is number => Number.isInteger(value) && (value as number) >= 1 && (value as number) <= 200;
const validSnapshot = (value: unknown): value is string => typeof value === "string" && /^[a-zA-Z0-9-]{1,64}$/.test(value);
const STALE: ToolResult = { ok: false, detail: "Use snapshotId and ref from the latest browser_snapshot." };

/** Reference actions never resolve an old ref against a newly enumerated page. */
export async function browserInteract(target: BrowserTarget, input: BrowserAction): Promise<ToolResult> {
  target = target.acquire?.() ?? target;
  const contents = target.contents();
  if (!contents) return noBrowser();
  if (!validSnapshot(input.snapshotId) || !validRef(input.ref) || (input.action === "drag" && !validRef(input.toRef))) return STALE;
  if ((input.action === "type" || input.action === "select") && (typeof input.text !== "string" || input.text.length > 10_000)) {
    return { ok: false, detail: "Provide text with at most 10,000 characters." };
  }
  if (input.button !== undefined && !["left", "right"].includes(input.button)) return { ok: false, detail: "button must be left or right." };
  const answer = await runBrowserScript(contents, actionScript(input));
  target.check?.();
  const spot = answer as { x: number; y: number; width: number; height: number } | undefined;
  if (spot) target.used?.({ x: spot.x / spot.width, y: spot.y / spot.height });
  if (spot && input.action === "hover") {
    // A real move, so that the page's own hover styles show. It takes nothing from the person: only a press moves the cursor.
    const zoom = contents.getZoomFactor();
    contents.sendInputEvent({ type: "mouseMove", x: Math.round(spot.x * zoom), y: Math.round(spot.y * zoom) });
    await pause(50);
    return { ok: true, detail: "The pointer is over the element. Take a snapshot to see what it opened." };
  }
  if (input.action === "focus") return { ok: true, detail: "Focused the element." };
  const before = contents.getURL(), url = await settled(target, contents);
  return { ok: true, detail: `Browser ${input.action} dispatched.${input.action === "click" && url !== before ? ` The page is now ${url}.` : ""} Take a snapshot to check the result; dispatch is not verification.` };
}

export async function browserScroll(target: BrowserTarget, args: { deltaY?: unknown; deltaX?: unknown; snapshotId?: unknown; ref?: unknown }): Promise<ToolResult> {
  target = target.acquire?.() ?? target;
  const { deltaY = 0, deltaX = 0, snapshotId, ref } = args;
  for (const delta of [deltaY, deltaX]) if (typeof delta !== "number" || !Number.isFinite(delta) || Math.abs(delta) > 5000) return { ok: false, detail: "deltaY and deltaX must be numbers between -5000 and 5000 CSS pixels." };
  if (!deltaY && !deltaX) return { ok: false, detail: "Pass deltaY, or deltaX to scroll sideways." };
  if (ref !== undefined && !(validRef(ref) && validSnapshot(snapshotId))) return STALE;
  const contents = target.contents();
  if (!contents) return noBrowser();
  const { moved, end, start } = await runBrowserScript(contents, scrollScript({ deltaX: deltaX as number, deltaY: deltaY as number, ...(ref ? { ref: ref as number, snapshotId: snapshotId as string } : {}) })) as { moved: boolean; end: boolean; start: boolean };
  target.check?.();
  const edge = end ? " This is the end." : start ? " This is the start." : "";
  return { ok: true, detail: moved ? `Scrolled.${edge} Take a new snapshot to inspect it.` : `Nothing moved.${edge || " Pass the ref of something inside the area to scroll."}` };
}

export async function browserPress(target: BrowserTarget, args: { snapshotId?: unknown; ref?: unknown; key: unknown; modifiers?: unknown }): Promise<ToolResult> {
  target = target.acquire?.() ?? target;
  const { key, snapshotId, ref } = args, modifiers = args.modifiers ?? [];
  const named = typeof key === "string" && browserKeys.includes(key);
  if (typeof key !== "string" || !(named || [...key].length === 1)) return { ok: false, detail: `key must be a single character or one of: ${browserKeys.join(", ")}.` };
  if (!Array.isArray(modifiers) || modifiers.some((item) => !PRESS_MODIFIERS.includes(item as PressModifier))) return { ok: false, detail: `modifiers may hold: ${PRESS_MODIFIERS.join(", ")}.` };
  if (ref !== undefined && !(validRef(ref) && validSnapshot(snapshotId))) return STALE;
  const contents = target.contents();
  if (!contents) return noBrowser();
  const focus = async () => {
    if (ref === undefined) return;
    const result = await browserInteract(target, { snapshotId: snapshotId as string, ref: ref as number, action: "focus" });
    if (!result.ok) throw new Error(result.detail);
  };
  let valid = true, note = "";
  const guard = () => {
    if (!valid) throw new Error("The key operation expired. Take a new snapshot.");
    if (target.contents() !== contents) throw new Error("The browser page changed before the key could be sent. Take a new snapshot.");
  };
  try {
    refuseWhileShowingMessage(contents);
    if (named && modifiers.every((item) => item === "Shift")) {
      await boundedBrowserOperation(pressBrowserKey(contents, key, focus, guard, modifiers.length > 0), SCRIPT_TIMEOUT_MS, contents);
    } else {
      await focus();
      guard();
      const taken = await runBrowserScript(contents, shortcutScript(key === "Space" ? " " : key, modifiers as PressModifier[]));
      if (!taken) note = " The page did not say it used this key. Browser shortcuts such as copy or select all do nothing here; enter text with browser_type.";
    }
    const before = contents.getURL(), url = await settled(target, contents);
    if (url !== before) note += ` The page is now ${url}.`;
  } catch (error) { return { ok: false, detail: error instanceof Error ? error.message : String(error) }; }
  finally { valid = false; }
  return { ok: true, detail: `Pressed ${[...modifiers, key].join("+")}.${note} Take a snapshot to check the result.` };
}

/** Waits in the page an agent already uses, so that it need not ask again and again. */
export async function browserWait(target: BrowserTarget, args: { text?: unknown; textGone?: unknown; urlContains?: unknown; timeoutMs?: unknown }): Promise<ToolResult> {
  target = target.acquire?.() ?? target;
  const { text, textGone, urlContains, timeoutMs = 10_000 } = args;
  const wanted = [text, textGone, urlContains].filter((item) => item !== undefined);
  if (!wanted.length || wanted.some((item) => typeof item !== "string" || !item.trim() || item.length > 500)) return { ok: false, detail: "Pass text, textGone or urlContains, each up to 500 characters." };
  if (typeof timeoutMs !== "number" || !(timeoutMs >= 100 && timeoutMs <= 30_000)) return { ok: false, detail: "timeoutMs must be between 100 and 30000." };
  const contents = target.contents();
  if (!contents) return noBrowser();
  const started = Date.now();
  for (;;) {
    target.check?.();
    if (urlContains === undefined || contents.getURL().includes(urlContains as string)) {
      try {
        if (await runBrowserScript(contents, shownScript(text as string | undefined, textGone as string | undefined))) {
          target.check?.();
          return { ok: true, detail: `The page is ready after ${((Date.now() - started) / 1000).toFixed(1)} s, at ${contents.getURL().slice(0, 2048)}.` };
        }
      } catch (error) { if (error instanceof PageMessageError) throw error; /* The page is being replaced; the next look reads the new one. */ }
    }
    if (Date.now() - started >= timeoutMs) return { ok: false, detail: `Not seen within ${timeoutMs / 1000} s. The page is ${contents.getURL().slice(0, 2048)}. Take a snapshot to see what it shows.` };
    await pause(150);
  }
}

export async function browserHistory(target: BrowserTarget, action: unknown): Promise<ToolResult> {
  if (action !== "back" && action !== "forward" && action !== "reload") return { ok: false, detail: "action must be back, forward or reload." };
  target = target.acquire?.() ?? target;
  const contents = target.contents();
  if (!contents) return noBrowser();
  refuseWhileShowingMessage(contents);
  const { navigationHistory } = contents;
  if (action === "back" && !navigationHistory.canGoBack()) return { ok: false, detail: "This is the first page." };
  if (action === "forward" && !navigationHistory.canGoForward()) return { ok: false, detail: "This is the last page." };
  let done = () => {};
  try {
    await leaveForAgent(contents, () => boundedBrowserOperation(new Promise<void>((resolve) => {
      done = resolve;
      // A step within one page, as in many apps, loads nothing.
      contents.once("did-stop-loading", done); contents.once("did-navigate-in-page", done);
      if (action === "reload") contents.reload(); else if (action === "back") navigationHistory.goBack(); else navigationHistory.goForward();
    }), SCRIPT_TIMEOUT_MS, contents));
  } catch (error) { return { ok: false, detail: error instanceof Error ? error.message : String(error) }; }
  finally { contents.removeListener("did-stop-loading", done); contents.removeListener("did-navigate-in-page", done); }
  target.check?.();
  const failure = browserLoadFailure(contents);
  return failure ? { ok: false, detail: `The page did not load: ${failure}` } : { ok: true, detail: `The page is ${contents.getURL().slice(0, 2048)}. Take a new snapshot.` };
}

/** The size and theme the page is shown at. In the panel the person sees the same change, in its own controls. */
export async function browserView(target: BrowserTarget, args: { device?: unknown; appearance?: unknown }): Promise<ToolResult> {
  const device = browserDevice(args.device)?.id, appearance = browserAppearance(args.appearance);
  if ((args.device !== undefined && !device) || (args.appearance !== undefined && !appearance) || !(device || appearance)) {
    return { ok: false, detail: "Pass device (responsive, iphone, ipad or desktop), appearance (system, light or dark), or both." };
  }
  target = target.acquire?.() ?? target;
  if (!target.contents()) return noBrowser();
  if (!target.view) return { ok: false, detail: "This page's size and theme cannot be changed here." };
  await target.view({ ...(device ? { device } : {}), ...(appearance ? { appearance } : {}) });
  target.check?.();
  await pause(100);
  const size = await runBrowserScript(target.contents()!, "({ width: innerWidth, height: innerHeight, dark: matchMedia('(prefers-color-scheme: dark)').matches })") as { width: number; height: number; dark: boolean };
  target.check?.();
  return { ok: true, detail: `The page is ${size.width} × ${size.height} and ${size.dark ? "dark" : "light"}. Take a new snapshot or screenshot.`, data: size };
}

const MAX_VALUE_CHARS = 20_000;

/**
 * Runs an expression in a page served from this computer, which is code the
 * agent works on. On any other site it would reach everything the person is
 * signed in to, so there it is refused.
 */
export async function browserEvaluate(target: BrowserTarget, expression: unknown): Promise<ToolResult> {
  if (typeof expression !== "string" || !expression.trim() || expression.length > 10_000) return { ok: false, detail: "Pass an expression of at most 10,000 characters. Wrap statements in (() => { … })()." };
  target = target.acquire?.() ?? target;
  const contents = target.contents();
  if (!contents) return noBrowser();
  let origin = "";
  try { origin = new URL(contents.getURL()).origin; } catch { /* An empty page. */ }
  if (!isLocalAddress(origin)) return { ok: false, detail: "JavaScript runs only in pages served from this computer, such as http://localhost:3000. Use browser_snapshot and browser_click on other sites." };
  refuseWhileShowingMessage(contents);
  // The page can have moved on by the time this runs, so it looks again itself.
  const script = `(async () => {
    if (location.origin !== ${JSON.stringify(origin)}) throw new Error("The page changed. Try again.");
    const value = await (${expression}
    );
    return JSON.stringify(value === undefined ? null : value) ?? JSON.stringify(String(value));
  })()`;
  try { new Script(script); }
  catch (error) { return { ok: false, detail: `${error instanceof Error ? error.message : String(error)}. Pass one expression, or wrap statements in (() => { … })().` }; }
  try {
    await finishLoading(contents, SCRIPT_TIMEOUT_MS);
    const json = await boundedBrowserOperation(contents.executeJavaScript(script), SCRIPT_TIMEOUT_MS, contents) as string;
    target.check?.();
    return json.length > MAX_VALUE_CHARS
      ? { ok: true, detail: `The value is ${json.length} characters; the first ${MAX_VALUE_CHARS} follow. Ask for less.\n\n${json.slice(0, MAX_VALUE_CHARS)}` }
      : { ok: true, detail: `Value: ${json}` };
  } catch (error) {
    target.check?.();
    return { ok: false, detail: `The expression failed: ${error instanceof Error ? error.message : String(error)}` };
  }
}

export async function browserScreenshot(target: BrowserTarget, only?: { snapshotId?: unknown; ref?: unknown }): Promise<ToolResult> {
  target = target.acquire?.() ?? target;
  const contents = target.contents();
  if (!contents) return noBrowser();
  refuseWhileShowingMessage(contents);
  let part: Electron.Rectangle | undefined;
  if (only?.ref !== undefined) {
    if (!validRef(only.ref) || !validSnapshot(only.snapshotId)) return STALE;
    const box = await runBrowserScript(contents, actionScript({ action: "box", snapshotId: only.snapshotId, ref: only.ref })) as { view: { width: number; height: number } }, zoom = contents.getZoomFactor();
    part = captureRect(box, zoom, { width: box.view.width * zoom, height: box.view.height * zoom });
    if (!part) return { ok: false, detail: "The element is off screen. Take a new snapshot." };
    await pause(50);
  }
  let image = await boundedBrowserOperation(part ? contents.capturePage(part) : contents.capturePage(), SCRIPT_TIMEOUT_MS, contents);
  target.check?.();
  if (image.isEmpty()) return { ok: false, detail: "The browser has no visible pixels to capture yet." };
  const size = image.getSize();
  const ratio = Math.min(1, 1280 / Math.max(size.width, size.height));
  if (ratio < 1) image = image.resize({ width: Math.max(1, Math.round(size.width * ratio)), height: Math.max(1, Math.round(size.height * ratio)) });
  const bytes = image.toJPEG(75);
  if (bytes.length > 1_500_000) return { ok: false, detail: "Screenshot exceeded the image budget. Reduce the browser viewport and retry." };
  return { ok: true, detail: part ? "Captured the element." : "Captured the current viewport (not the full page). Visible page content may be sensitive.", data: image.getSize(), image: { data: bytes.toString("base64"), mimeType: "image/jpeg" } };
}
