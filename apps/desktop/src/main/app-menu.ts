import type { MenuItemConstructorOptions } from "electron";
import type { WindowCommand } from "./window-commands";
import type { ZoomDirection } from "./window-state";

export interface AppMenuInput {
  mac: boolean;
  appName: string;
  safeMode: boolean;
  /** Opens the window first when it is closed, so no item is ever silent. */
  command(command: WindowCommand): void;
  quickTask(): void;
  restart(safeMode: boolean): void;
  reload(): void;
  /** Closes the terminal tab or panel in use, or the window when neither is. */
  closeTab(): void;
  zoom(direction: ZoomDirection): void;
  openUrl(url: string): void;
}

/** The application menu, as data. */
export function appMenuTemplate({ mac, appName, safeMode, command, quickTask, restart, reload, closeTab, zoom, openUrl }: AppMenuInput): MenuItemConstructorOptions[] {
  const separator = (): MenuItemConstructorOptions => ({ type: "separator" });
  const item = (label: string, name: string, accelerator?: string): MenuItemConstructorOptions =>
    ({ label, ...(accelerator ? { accelerator } : {}), click: () => command({ command: name }) });
  const settings = item("Settings…", "settings", "CommandOrControl+,");
  const about = item("About Capsule", "about");
  // About shows the version, checks and reports what it found.
  const updates = item("Check for Updates…", "check-updates");
  const restartItem: MenuItemConstructorOptions = {
    label: safeMode ? "Restart Normally" : "Restart Without Customizations",
    click: () => restart(!safeMode),
  };
  return [
    ...(mac ? [{
      label: appName,
      submenu: [
        about, updates, separator(), settings, restartItem, separator(),
        { role: "services" }, separator(),
        { role: "hide" }, { role: "hideOthers" }, { role: "unhide" }, separator(),
        { role: "quit" },
      ],
    } satisfies MenuItemConstructorOptions] : []),
    {
      label: "File",
      submenu: [
        item("New Conversation", "new-task", "CommandOrControl+N"),
        ...(mac ? [{ label: "Quick Task", click: () => quickTask() }] : []),
        item("Open Folder…", "open-folder", "CommandOrControl+O"),
        item("Open Files…", "open-files", "CommandOrControl+Shift+O"),
        item("New Project from Folder…", "new-project", "CommandOrControl+Shift+N"),
        ...(mac ? [] : [separator(), settings, restartItem]),
        separator(),
        { label: "Close Tab", accelerator: "CommandOrControl+W", click: () => closeTab() },
        { role: "close", label: "Close Window", accelerator: "CommandOrControl+Shift+W" },
      ],
    },
    { role: "editMenu" },
    {
      label: "View",
      submenu: [
        item("Command Palette", "palette", "CommandOrControl+K"),
        item("Skills", "skills", "CommandOrControl+Shift+S"),
        item("Agents", "harness", "CommandOrControl+Shift+R"),
        separator(),
        { label: "Reload", accelerator: "CommandOrControl+R", click: () => reload() },
        { role: "toggleDevTools" },
        separator(),
        { label: "Actual Size", accelerator: "CommandOrControl+0", click: () => zoom("reset") },
        { label: "Zoom In", accelerator: "CommandOrControl+Plus", click: () => zoom("in") },
        // The same key without Shift, which is how most people press it.
        { label: "Zoom In", accelerator: "CommandOrControl+=", visible: false, acceleratorWorksWhenHidden: true, click: () => zoom("in") },
        { label: "Zoom Out", accelerator: "CommandOrControl+-", click: () => zoom("out") },
        separator(),
        { role: "togglefullscreen" },
      ],
    },
    { role: "windowMenu" },
    {
      role: "help",
      submenu: [
        about,
        ...(mac ? [] : [updates]),
        { label: "Explore skills.sh", click: () => openUrl("https://skills.sh") },
      ],
    },
  ];
}
