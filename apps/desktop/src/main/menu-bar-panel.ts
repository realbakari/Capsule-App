import { BrowserWindow, screen, type Rectangle } from "electron";
import { MENU_BAR_ARGUMENT, MENU_BAR_CHANNELS, readMenuBarAction, type MenuBarCommand, type MenuBarModel } from "@capsule/shared";

const WIDTH = 360;
const MAX_HEIGHT = 760;
const GAP = 6;
/** The step an agent is on moves without an event the panel hears. */
const REFRESH_MS = 2_000;

export interface MenuBarHost {
  preload: string;
  load(window: BrowserWindow): void;
  model(): MenuBarModel;
  act(command: MenuBarCommand): void;
}

/** Under the icon, centred on it, and never past the screen's edge. */
export function panelBounds(icon: Rectangle, area: Rectangle, height: number): Rectangle {
  const x = Math.round(icon.x + icon.width / 2 - WIDTH / 2);
  const y = icon.y + icon.height + GAP;
  return {
    x: Math.max(area.x + GAP, Math.min(x, area.x + area.width - WIDTH - GAP)), y,
    width: WIDTH, height: Math.min(Math.max(1, Math.ceil(height)), MAX_HEIGHT, area.y + area.height - y - GAP),
  };
}

/** The window under the menu bar icon. Made at the first click, then kept so the next one is instant. */
export class MenuBarPanel {
  private window: BrowserWindow | undefined;
  private icon: Rectangle | undefined;
  private opening = false;
  private hiddenAt = 0;
  private timer: NodeJS.Timeout | undefined;

  constructor(private readonly host: MenuBarHost) {}

  toggle(icon: Rectangle): void {
    if (this.window?.isVisible()) { this.hide(); return; }
    // The press that took the focus away, and closed it, is this same click.
    if (Date.now() - this.hiddenAt < 250) return;
    this.icon = icon;
    this.opening = true;
    if (this.window) this.send();
    else this.create();
  }

  refresh(): void {
    if (this.window?.isVisible()) this.send();
  }

  close(): void {
    this.window?.destroy();
  }

  private send(): void {
    this.window?.webContents.send(MENU_BAR_CHANNELS.model, this.host.model());
  }

  private hide(): void {
    clearInterval(this.timer);
    this.opening = false;
    this.hiddenAt = Date.now();
    this.window?.hide();
  }

  /** The page says how tall it is once it has drawn, and only then is it shown. */
  private fit(height: unknown): void {
    if (!this.window || !this.icon || typeof height !== "number" || !Number.isFinite(height)) return;
    this.window.setBounds(panelBounds(this.icon, screen.getDisplayMatching(this.icon).workArea, height));
    if (!this.opening) return;
    this.opening = false;
    this.window.show();
    this.timer = setInterval(() => this.refresh(), REFRESH_MS);
  }

  private create(): void {
    const window = this.window = new BrowserWindow({
      // A panel takes the keyboard without bringing Capsule's own window forward.
      type: "panel", width: WIDTH, height: 1, show: false, frame: false, resizable: false, movable: false,
      minimizable: false, maximizable: false, fullscreenable: false, skipTaskbar: true,
      vibrancy: "popover", visualEffectState: "active", backgroundColor: "#00000000",
      webPreferences: { preload: this.host.preload, contextIsolation: true, nodeIntegration: false, sandbox: true, additionalArguments: [MENU_BAR_ARGUMENT] },
    });
    window.setAlwaysOnTop(true, "pop-up-menu");
    window.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true });
    window.on("blur", () => { if (window.isVisible()) this.hide(); });
    window.on("closed", () => { clearInterval(this.timer); this.window = undefined; });
    const { webContents } = window;
    webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    webContents.on("will-navigate", (event) => event.preventDefault());
    webContents.on("render-process-gone", () => window.destroy());
    webContents.ipc.handle(MENU_BAR_CHANNELS.read, () => this.host.model());
    webContents.ipc.on(MENU_BAR_CHANNELS.height, (_event, height: unknown) => this.fit(height));
    webContents.ipc.on(MENU_BAR_CHANNELS.act, (_event, value: unknown) => {
      const action = readMenuBarAction(value);
      if (!action) return;
      this.hide();
      if (action.kind !== "close") this.host.act(action);
    });
    this.host.load(window);
  }
}
