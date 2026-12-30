import { globalShortcut, screen, type BrowserWindow, type Rectangle, type WebContents } from "electron";
import {
  QUICK_TASK_ARGUMENT, QUICK_TASK_CHANNELS, readQuickTask, resolveKeymap, defaultBindings, formatChordSequence,
  type ChordSequence, type KeybindingEntry, type QuickTaskGiven, type QuickTaskInput, type QuickTaskModel, type QuickTaskShortcut,
} from "@capsule/shared";
import { panelWindow } from "./panel-window";

const WIDTH = 640;
/** More than everything the page can show at once: its parts scroll before this. */
const MAX_HEIGHT = 640;

export interface QuickTaskHost {
  preload: string;
  load(window: BrowserWindow): void;
  model(): Promise<QuickTaskModel>;
  start(input: QuickTaskInput): Promise<{ sessionId: string }>;
  open(sessionId: string): void;
  /** Whether this page has the microphone. */
  dictating(page: WebContents): boolean;
  /** Ends dictation and keeps its words. */
  finishDictation(): void;
}

/** Centred, with its top a fifth of the way down, so it grows downward and its first line never moves. */
export function quickTaskBounds(area: Rectangle, height: number): Rectangle {
  const width = Math.min(WIDTH, area.width - 32), top = Math.round(area.height * 0.2);
  return { x: Math.round(area.x + (area.width - width) / 2), y: area.y + top, width, height: Math.min(Math.max(1, Math.ceil(height)), MAX_HEIGHT, area.height - top - 16) };
}

/** The window for handing over a task from any app. Hidden rather than closed, so what was typed is there the next time. */
export class QuickTaskWindow {
  private window: BrowserWindow | undefined;
  private area: Rectangle | undefined;
  private height = 0;
  private opening = false;
  /** What arrived before the page could take it. Undefined once the page is listening. */
  private early: QuickTaskGiven[] | undefined;
  /** Capsule could not start when the page asked what to offer. It asks again the next time it is opened. */
  private failed = false;

  constructor(private readonly host: QuickTaskHost) {}

  toggle(): void {
    if (this.window?.isVisible()) this.window.hide();
    else this.show();
  }

  show(given?: QuickTaskGiven): void {
    this.opening = true;
    // The screen the person is working on.
    if (!this.window?.isVisible()) this.area = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
    if (!this.window) this.create();
    if (this.early) {
      if (given) this.early.push(given);
      if (this.failed && this.window) { this.failed = false; this.host.load(this.window); }
      return;
    }
    if (given) this.window?.webContents.send(QUICK_TASK_CHANNELS.given, given);
    void this.refresh().catch(() => undefined); // What it already offers stands.
    this.fit(this.height);
  }

  owns(sender: WebContents): boolean { return sender === this.window?.webContents; }

  close(): void { this.window?.destroy(); }

  private async refresh(): Promise<void> {
    const model = await this.host.model();
    this.window?.webContents.send(QUICK_TASK_CHANNELS.model, model);
  }

  /** The page says how tall it is once it has drawn, and only then is it shown. */
  private fit(height: unknown): void {
    if (!this.window || !this.area || typeof height !== "number" || !Number.isFinite(height) || height <= 0) return;
    this.height = height;
    const placed = this.window.isVisible() ? this.window.getBounds() : undefined;
    // Once moved by hand it stays there.
    const bounds = quickTaskBounds(this.area, height);
    this.window.setBounds(placed ? { ...placed, height: bounds.height } : bounds);
    if (!this.opening) return;
    this.opening = false;
    this.window.show();
  }

  private create(): void {
    const window = this.window = panelWindow(this.host.preload, QUICK_TASK_ARGUMENT, { width: WIDTH, movable: true });
    this.early = [];
    // The first dictation asks for the microphone in a window of its own, and nobody should be recorded by a window they cannot see.
    window.on("blur", () => { if (!this.host.dictating(window.webContents)) window.hide(); });
    window.on("hide", () => { if (this.host.dictating(window.webContents)) this.host.finishDictation(); });
    // ⌘W, like Escape, keeps what was typed.
    window.on("close", (event) => { event.preventDefault(); window.hide(); });
    window.on("closed", () => { this.window = undefined; this.height = 0; });
    const { ipc } = window.webContents;
    ipc.handle(QUICK_TASK_CHANNELS.read, async () => {
      const model = await this.host.model().catch((error: unknown) => { this.failed = true; throw error; });
      const given = this.early ?? [];
      this.early = undefined;
      return { model, given };
    });
    ipc.handle(QUICK_TASK_CHANNELS.start, (_event, value: unknown) => {
      const input = readQuickTask(value);
      if (!input) throw new Error("Write what should be done first.");
      return this.host.start(input).catch((error: unknown) => {
        // They have moved on, thinking it started. Say otherwise without taking the keyboard.
        if (!window.isDestroyed() && !window.isVisible()) window.showInactive();
        throw error;
      });
    });
    ipc.on(QUICK_TASK_CHANNELS.height, (_event, height: unknown) => this.fit(height));
    ipc.on(QUICK_TASK_CHANNELS.close, () => window.hide());
    ipc.on(QUICK_TASK_CHANNELS.open, (_event, sessionId: unknown) => {
      if (typeof sessionId !== "string") return;
      window.hide();
      this.host.open(sessionId);
    });
    this.host.load(window);
  }
}

const KEYS: Record<string, string> = { " ": "Space", "+": "Plus", arrowup: "Up", arrowdown: "Down", arrowleft: "Left", arrowright: "Right", enter: "Return" };

/** One key with a modifier, spelled as Electron spells it. Anything else would take a key every app needs, or cannot be heard outside Capsule. */
export function accelerator(sequence: ChordSequence): string | undefined {
  const [chord, second] = sequence;
  if (!chord || second || !(chord.meta || chord.ctrl || chord.alt || /^f\d{1,2}$/u.test(chord.key))) return undefined;
  return [...(chord.meta ? ["Command"] : []), ...(chord.ctrl ? ["Control"] : []), ...(chord.alt ? ["Alt"] : []), ...(chord.shift ? ["Shift"] : []),
    KEYS[chord.key] ?? (chord.key.length === 1 ? chord.key.toUpperCase() : chord.key.replace(/^./u, (first) => first.toUpperCase()))].join("+");
}

/** Keeps the keys that open the window as keybindings.json has them. Another app may use them too, which macOS does not say. */
export class QuickTaskKeys {
  private held: string | undefined;
  status: QuickTaskShortcut = {};

  constructor(private readonly press: () => void) {}

  follow(entries: readonly KeybindingEntry[]): void {
    const sequence = resolveKeymap(defaultBindings(), entries).find((binding) => binding.action === "quick-task")?.sequence;
    const wanted = sequence && accelerator(sequence);
    if (wanted && wanted === this.held) return;
    this.release();
    if (!sequence) { this.status = {}; return; }
    const keys = formatChordSequence(sequence);
    if (!wanted) { this.status = { keys, problem: "Outside Capsule this needs one key with ⌘, ⌃ or ⌥." }; return; }
    let taken = true;
    try { taken = !globalShortcut.register(wanted, this.press); } catch { /* Not a key Electron knows. */ }
    if (!taken) this.held = wanted;
    this.status = { keys, ...(taken ? { problem: "macOS did not accept these keys." } : {}) };
  }

  release(): void {
    if (this.held) globalShortcut.unregister(this.held);
    this.held = undefined;
  }
}
