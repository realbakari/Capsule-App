import { BrowserWindow, type BrowserWindowConstructorOptions } from "electron";

/** A small window over whatever is on screen. It takes the keyboard without bringing Capsule's own window forward, and its page has only the bridge `argument` names. */
export function panelWindow(preload: string, argument: string, options: BrowserWindowConstructorOptions): BrowserWindow {
  const window = new BrowserWindow({
    type: "panel", height: 1, show: false, frame: false, resizable: false, movable: false,
    minimizable: false, maximizable: false, fullscreenable: false, skipTaskbar: true,
    vibrancy: "popover", visualEffectState: "active", backgroundColor: "#00000000", ...options,
    webPreferences: { preload, contextIsolation: true, nodeIntegration: false, sandbox: true, additionalArguments: [argument] },
  });
  window.setAlwaysOnTop(true, "pop-up-menu");
  window.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true });
  window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  window.webContents.on("will-navigate", (event) => event.preventDefault());
  window.webContents.on("render-process-gone", () => window.destroy());
  return window;
}
