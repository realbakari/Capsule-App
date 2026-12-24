import type { MenuItemConstructorOptions } from "electron";
import type { WindowCommand } from "./window-commands";

export interface AppMenuInput {
  mac: boolean;
  appName: string;
  safeMode: boolean;
  /** Opens the window first when it is closed, so no item is ever silent. */
  command(command: WindowCommand): void;
  restart(safeMode: boolean): void;
  reload(): void;
  openUrl(url: string): void;
}

/** The application menu, as data. */
export function appMenuTemplate({ mac, appName, safeMode, command, restart, reload, openUrl }: AppMenuInput): MenuItemConstructorOptions[] {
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
        item("Open Folder…", "open-folder", "CommandOrControl+O"),
        item("Open Files…", "open-files", "CommandOrControl+Shift+O"),
        item("New Project from Folder…", "new-project", "CommandOrControl+Shift+N"),
        ...(mac ? [] : [separator(), settings, restartItem]),
        { role: "close" },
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
