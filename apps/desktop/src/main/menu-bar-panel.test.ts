import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { readMenuBarAction, type ProviderSubscriptionUsage } from "@capsule/shared";
import { LastLimits } from "./last-limits";
import { panelBounds } from "./menu-bar-panel";

vi.mock("electron", () => ({ BrowserWindow: class {}, screen: {} }));

const folders: string[] = [];
afterEach(() => { for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true }); });

describe("the menu bar panel", () => {
  const area = { x: 0, y: 25, width: 1440, height: 800 };

  it("opens under its icon, inside the screen", () => {
    expect(panelBounds({ x: 900, y: 0, width: 30, height: 25 }, area, 400)).toEqual({ x: 735, y: 31, width: 360, height: 400 });
    expect(panelBounds({ x: 1410, y: 0, width: 30, height: 25 }, area, 400).x).toBe(1074);
    // On a second screen to the left.
    expect(panelBounds({ x: -1430, y: 0, width: 30, height: 25 }, { ...area, x: -1440 }, 400).x).toBe(-1434);
    expect(panelBounds({ x: 900, y: 0, width: 30, height: 25 }, { ...area, height: 300 }, 5_000).height).toBe(288);
  });

  it("takes only the actions it offers", () => {
    expect(readMenuBarAction({ kind: "open-session", sessionId: "abc-1" })).toEqual({ kind: "open-session", sessionId: "abc-1" });
    expect(readMenuBarAction({ kind: "usage", extra: 1 })).toEqual({ kind: "usage" });
    for (const bad of [undefined, "show", { kind: "quit" }, { kind: "open-session" }, { kind: "open-session", sessionId: "../x" }]) expect(readMenuBarAction(bad)).toBeUndefined();
  });

  it("keeps each agent's last limits after its conversation closes, and after a restart", () => {
    const folder = mkdtempSync(path.join(tmpdir(), "capsule-limits-")), file = path.join(folder, "limits.json");
    folders.push(folder);
    const report = (providerId: "claude" | "codex", observedAtMs: number, usedPercent: number): ProviderSubscriptionUsage => ({ providerId, observedAtMs, window: { usedPercent, resetsAtMs: 9_000, windowDurationMins: 300 } });
    const snapshot = (...reports: ProviderSubscriptionUsage[]) => ({ reports: reports.map((item) => ({ sessionId: "s", title: "T", report: item })), truncated: false });
    const limits = new LastLimits(file);
    // Two conversations of one agent: the newer report is the one that holds.
    expect(limits.see(snapshot(report("codex", 200, 40), report("codex", 100, 30), report("claude", 150, 10)))).toEqual([report("claude", 150, 10), report("codex", 200, 40)]);
    expect(limits.see(snapshot())).toHaveLength(2);
    expect(new LastLimits(file).see(snapshot(report("claude", 300, 12)))).toEqual([report("claude", 300, 12), report("codex", 200, 40)]);
    writeFileSync(file, JSON.stringify([{ providerId: "someone", observedAtMs: 1 }, { ...report("codex", 1, 5), window: { usedPercent: "5" } }]));
    expect(new LastLimits(file).see(snapshot())).toEqual([]);
    writeFileSync(file, "not json");
    expect(new LastLimits(file).see(snapshot())).toEqual([]);
    expect(readFileSync(file, "utf8")).toBe("not json");
  });
});
