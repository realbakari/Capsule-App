import { expect, it, vi } from "vitest";
import { parseChordSequence, readQuickTask, type KeybindingEntry } from "@capsule/shared";

const register = vi.hoisted(() => vi.fn((_keys: string, _press: () => void) => true));
const unregister = vi.hoisted(() => vi.fn());
vi.mock("electron", () => ({ BrowserWindow: class {}, globalShortcut: { register, unregister }, screen: {} }));
const { accelerator, quickTaskBounds, QuickTaskKeys } = await import("./quick-task");

const sequence = (keys: string) => {
  const parsed = parseChordSequence(keys);
  if (!parsed.ok) throw new Error(parsed.message);
  return parsed.sequence;
};

it("spells a shortcut the way macOS takes it, and refuses keys other apps need", () => {
  expect(["alt+shift+space", "cmd+ctrl+k", "ctrl+left", "f13", "cmd+,", "cmd++"].map((keys) => accelerator(sequence(keys))))
    .toEqual(["Alt+Shift+Space", "Command+Control+K", "Control+Left", "F13", "Command+,", "Command+Plus"]);
  expect(["k", "shift+k", "cmd+k cmd+t"].map((keys) => accelerator(sequence(keys)))).toEqual([undefined, undefined, undefined]);
});

it("follows the shortcut in keybindings.json and says when it cannot work", () => {
  const entry = (keys: string, action: string | null): KeybindingEntry => ({ context: "global", sequence: sequence(keys), action }) as KeybindingEntry;
  const keys = new QuickTaskKeys(() => undefined);
  keys.follow([]);
  expect(register).toHaveBeenLastCalledWith("Alt+Shift+Space", expect.any(Function));
  expect(keys.status).toEqual({ keys: "alt+shift+space" });
  keys.follow([]);
  expect(register).toHaveBeenCalledTimes(1);

  register.mockReturnValueOnce(false);
  keys.follow([entry("cmd+ctrl+j", "quick-task")]);
  expect(unregister).toHaveBeenCalledWith("Alt+Shift+Space");
  expect(keys.status).toEqual({ keys: "cmd+ctrl+j", problem: "macOS did not accept these keys." });
  // They may be free by now, so they are asked for again.
  keys.follow([entry("cmd+ctrl+j", "quick-task")]);
  expect(keys.status.problem).toBeUndefined();

  keys.follow([entry("cmd+k cmd+t", "quick-task")]);
  expect(keys.status.problem).toContain("one key");
  keys.follow([entry("alt+shift+space", null)]);
  expect(keys.status).toEqual({});
});

it("opens in the upper part of the screen in use and stays on it", () => {
  expect(quickTaskBounds({ x: 1440, y: 25, width: 1440, height: 875 }, 104)).toEqual({ x: 1840, y: 200, width: 640, height: 104 });
  expect(quickTaskBounds({ x: 0, y: 0, width: 600, height: 400 }, 900)).toEqual({ x: 16, y: 80, width: 568, height: 304 });
});

it("takes a task only with a project, an agent and something to do", () => {
  const task = { projectId: "proj_1", agentId: "claude", content: "Fix it", attachments: [] };
  expect(readQuickTask(task)).toEqual(task);
  expect(readQuickTask({ ...task, content: " ", attachments: [{ name: "a.md", path: "/a.md" }] })).toBeDefined();
  for (const bad of [null, { ...task, projectId: "../x y" }, { ...task, agentId: undefined }, { ...task, content: "  " }, { ...task, attachments: [{ name: "a" }] }]) expect(readQuickTask(bad)).toBeUndefined();
});
