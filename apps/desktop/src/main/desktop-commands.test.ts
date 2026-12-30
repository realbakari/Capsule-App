import { describe, expect, it, vi } from "vitest";
import { IPC_EVENTS } from "@capsule/shared";
import { appMenuTemplate } from "./app-menu";
import { EventFanout } from "./event-fanout";
import { readAppLink, revealOnActivate, WindowCommands } from "./window-commands";

function desktop({ open = true } = {}) {
  const window: unknown[] = [];
  const paired: unknown[] = [];
  const events = new EventFanout({ send: (channel, payload) => { if (open) window.push([channel, payload]); } });
  events.subscribe((channel, payload) => paired.push([channel, payload]));
  const reveal = vi.fn(() => { open = true; });
  const commands = new WindowCommands({ canOpen: () => true, reveal, toWindow: (channel, payload) => events.toWindow(channel, payload) });
  return { window, paired, events, commands, reveal };
}

describe("commands given on this computer", () => {
  it("reach its window and no paired device, while conversation news reaches both", () => {
    const { window, paired, events, commands } = desktop();
    commands.rendererReady();
    const given = [{ command: "new-task" }, { command: "open-session", sessionId: "a" }, { command: "settings" }];
    for (const command of given) commands.run(command);
    expect(window).toEqual(given.map((command) => [IPC_EVENTS.state, command]));
    expect(paired).toEqual([]);
    events.broadcast(IPC_EVENTS.state, { command: "sessions-updated" });
    expect(paired).toEqual([[IPC_EVENTS.state, { command: "sessions-updated" }]]);
    expect(window).toHaveLength(4);
  });

  it("keeps updating the window and other devices when one listener fails, until it unsubscribes", () => {
    const { window, paired, events } = desktop();
    const failing = vi.fn(() => { throw new Error("socket closed"); });
    const off = events.subscribe(failing);
    events.broadcast("a", 1);
    off();
    events.broadcast("a", 2);
    expect(failing).toHaveBeenCalledOnce();
    expect([window.length, paired.length]).toEqual([2, 2]);
  });

  it.each(["settings", "about"])("opens a closed window for the %s menu item and delivers once it has painted", (name) => {
    const { window, commands, reveal } = desktop({ open: false });
    const menu = appMenuTemplate({ mac: true, appName: "Capsule", safeMode: false, command: (command) => commands.run(command), quickTask: vi.fn(), restart: vi.fn(), reload: vi.fn(), closeTab: vi.fn(), zoom: vi.fn(), openUrl: vi.fn() });
    const label = name === "settings" ? "Settings…" : "About Capsule";
    const item = (menu[0]!.submenu as Electron.MenuItemConstructorOptions[]).find((entry) => entry.label === label)!;
    (item.click as () => void)();
    expect(reveal).toHaveBeenCalledOnce();
    expect(window).toEqual([]);
    commands.rendererReady();
    expect(window).toEqual([[IPC_EVENTS.state, { command: name }]]);
  });

  it("holds a command while the renderer is gone and delivers it after the reload", () => {
    const { window, commands } = desktop();
    commands.rendererReady();
    commands.ready = false;
    commands.run({ command: "palette" });
    expect(window).toEqual([]);
    commands.rendererReady();
    commands.rendererReady();
    expect(window).toEqual([[IPC_EVENTS.state, { command: "palette" }]]);
  });
});

describe("the application menu", () => {
  const closeTab = vi.fn();
  const zoom = vi.fn();
  const build = (mac: boolean) => appMenuTemplate({ mac, appName: "Capsule", safeMode: true, command: vi.fn(), quickTask: vi.fn(), restart: vi.fn(), reload: vi.fn(), closeTab, zoom, openUrl: vi.fn() });
  const labels = (item: Electron.MenuItemConstructorOptions) => (item.submenu as Electron.MenuItemConstructorOptions[]).map((entry) => entry.label ?? entry.role ?? entry.type);

  it("keeps Settings and restart in the app menu on macOS and in File elsewhere", () => {
    expect(labels(build(true)[0]!)).toEqual(["About Capsule", "Check for Updates…", "separator", "Settings…", "Restart Normally", "separator", "services", "separator", "hide", "hideOthers", "unhide", "separator", "quit"]);
    expect(labels(build(true)[1]!)).toEqual(["New Conversation", "Quick Task", "Open Folder…", "Open Files…", "New Project from Folder…", "separator", "Close Tab", "Close Window"]);
    expect(labels(build(false)[0]!)).toEqual(["New Conversation", "Open Folder…", "Open Files…", "New Project from Folder…", "separator", "Settings…", "Restart Normally", "separator", "Close Tab", "Close Window"]);
  });

  it("gives ⌘W to the tab in use and ⇧⌘W to the window", () => {
    for (const mac of [true, false]) {
      const file = build(mac)[mac ? 1 : 0]!.submenu as Electron.MenuItemConstructorOptions[];
      const [tab, window] = file.slice(-2);
      expect(tab!.accelerator).toBe("CommandOrControl+W");
      expect(window).toMatchObject({ role: "close", accelerator: "CommandOrControl+Shift+W" });
      closeTab.mockClear();
      (tab!.click as () => void)();
      expect(closeTab).toHaveBeenCalledOnce();
    }
  });

  it("zooms from View, with the unshifted key as well", () => {
    const view = build(true).find((item) => item.label === "View")!.submenu as Electron.MenuItemConstructorOptions[];
    const keys = Object.fromEntries(view.filter((item) => item.accelerator).map((item) => [item.accelerator, item]));
    for (const [key, direction] of [["CommandOrControl+Plus", "in"], ["CommandOrControl+=", "in"], ["CommandOrControl+-", "out"], ["CommandOrControl+0", "reset"]] as const) {
      zoom.mockClear();
      (keys[key]!.click as () => void)();
      expect(zoom).toHaveBeenCalledWith(direction);
    }
    expect(view.filter((item) => item.visible !== false).map((item) => item.label).filter(Boolean)).toEqual(["Command Palette", "Skills", "Agents", "Reload", "Actual Size", "Zoom In", "Zoom Out"]);
  });
});

describe("app links", () => {
  it("opens only views that exist, and leaves the rest to bringing the window forward", () => {
    expect(readAppLink("capsule://settings")).toEqual({ command: { command: "settings" } });
    expect(readAppLink("capsule:///Skills")).toEqual({ command: { command: "skills" } });
    for (const link of ["capsule://runs", "capsule://new-task", "capsule://"]) expect(readAppLink(link)).toEqual({});
    expect(readAppLink("capsule://thread/sess_a1-B")).toEqual({ command: { command: "open-session", sessionId: "sess_a1-B" } });
    for (const link of ["capsule://thread", "capsule://thread/", "capsule://thread/a/b", "capsule://thread/..%2Fx", `capsule://thread/${"a".repeat(81)}`]) expect(readAppLink(link)).toEqual({});
    expect(readAppLink("https://settings")).toBeUndefined();
    expect(readAppLink("not a link")).toBeUndefined();
  });
});

it("a Dock click opens a closed window at any time, but not one that has yet to paint", () => {
  expect(revealOnActivate(undefined, false)).toBe(true);
  expect(revealOnActivate({ isVisible: () => false }, false)).toBe(false);
  expect(revealOnActivate({ isVisible: () => false }, true)).toBe(true);
  expect(revealOnActivate({ isVisible: () => true }, false)).toBe(true);
});
