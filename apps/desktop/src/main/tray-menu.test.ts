import { describe, expect, it } from "vitest";
import type { AttentionSummary, RunEvent } from "@capsule/shared";
import { dockMenuTemplate, menuBarModel, trayMenuTemplate, type TrayMenuInput, type TrayMenuItem } from "./tray-menu";

const quiet: AttentionSummary = { items: [], counts: { "needs-input": 0, blocked: 0, ready: 0, running: 0 } };

function input(overrides: Partial<TrayMenuInput> = {}): TrayMenuInput {
  return {
    summary: quiet,
    sessions: [
      { id: "a", title: "Fix login", projectId: "p", state: "active", createdAt: "2026-11-01T00:00:00Z" },
      { id: "b", title: "Write docs", projectId: "p", state: "active", createdAt: "2026-11-02T00:00:00Z" },
      { id: "c", title: "Old idea", projectId: "p", state: "archived", createdAt: "2026-11-03T00:00:00Z" },
    ],
    latestRuns: [{ id: "run-a", sessionId: "a", createdAt: "2026-11-05T00:00:00Z", completedAt: "2026-11-05T00:10:00Z" }],
    projectNames: new Map([["p", "Example"]]),
    canOpenWindow: true,
    ...overrides,
  };
}

const labels = (items: TrayMenuItem[]) => items.map((item) => item.type === "separator" ? "—" : item.label);

it("puts what waits, new work and recent conversations on the Dock icon, one click from each", () => {
  const summary: AttentionSummary = {
    items: [{ sessionId: "b", title: "Write docs", state: "needs-input", at: "2026-11-06T00:00:00Z" }],
    counts: { "needs-input": 1, blocked: 0, ready: 0, running: 0 },
  };
  const menu = dockMenuTemplate(input({ summary }));
  expect(labels(menu)).toEqual(["●  Write docs", "—", "New Conversation", "Quick Task", "—", "Fix login"]);
  expect(menu.at(-1)).toMatchObject({ action: { kind: "open-session", sessionId: "a" } });
  expect(labels(dockMenuTemplate(input({ sessions: [], latestRuns: [] })))).toEqual(["New Conversation", "Quick Task"]);
});

describe("trayMenuTemplate", () => {
  it("says nothing needs you, then offers work and the window, with no About or Approvals rows", () => {
    const menu = trayMenuTemplate(input());
    expect(labels(menu)).toEqual(["Nothing needs you", "—", "New Conversation", "Recent", "Show Capsule", "—", "Settings…", "—", "Quit Capsule"]);
    expect(menu[0]!.enabled).toBe(false);
  });

  it("lists recent active threads by activity, newest first, with their project", () => {
    const recent = trayMenuTemplate(input()).find((item) => item.label === "Recent")!.submenu!;
    expect(recent.map((item) => item.label)).toEqual(["Fix login", "Write docs"]);
    expect(recent[0]).toMatchObject({ sublabel: "Example", action: { kind: "open-session", sessionId: "a" } });
  });

  it("leads with what is waiting and keeps those threads out of Recent", () => {
    const summary: AttentionSummary = {
      items: [{ sessionId: "b", title: "Write docs", state: "needs-input", at: "2026-11-06T00:00:00Z" }],
      counts: { "needs-input": 1, blocked: 0, ready: 0, running: 0 },
    };
    const menu = trayMenuTemplate(input({ summary }));
    expect(menu[0]!.label).toBe("1 needs input");
    expect(menu[1]).toMatchObject({ label: "●  Write docs", sublabel: "Example", action: { kind: "open-session", sessionId: "b" } });
    expect(menu.find((item) => item.label === "Recent")!.submenu!.map((item) => item.label)).toEqual(["Fix login"]);
  });

  it("caps the waiting list and points to the rest", () => {
    const items = Array.from({ length: 10 }, (_, index) => ({ sessionId: `s${index}`, title: `T${index}`, state: "running" as const, at: "2026-11-06T00:00:00Z" }));
    const menu = trayMenuTemplate(input({ summary: { items, counts: { "needs-input": 0, blocked: 0, ready: 0, running: 10 } } }));
    expect(menu.filter((item) => item.label?.startsWith("○")).length).toBe(8);
    expect(menu.find((item) => item.label === "2 more in Capsule")?.action).toEqual({ kind: "show" });
  });

  it("disables window rows while the window cannot open, but Quit always works", () => {
    const menu = trayMenuTemplate(input({ canOpenWindow: false }));
    expect(menu.find((item) => item.label === "Show Capsule")!.enabled).toBe(false);
    expect(menu.find((item) => item.label === "Quit Capsule")!.enabled).not.toBe(false);
  });
});

describe("menuBarModel", () => {
  const nothing = { approvals: [], eventsOf: () => [], limits: [] };

  it("says what each waiting conversation asks, and the turn a working one is in", () => {
    const summary: AttentionSummary = {
      items: [
        { sessionId: "b", title: "Write docs", state: "needs-input", at: "2026-11-06T00:00:00Z" },
        { sessionId: "a", title: "Fix login", state: "running", at: "2026-11-05T00:00:00Z" },
      ],
      counts: { "needs-input": 1, blocked: 0, ready: 0, running: 1 },
    };
    const latestRuns = [{ id: "run-a", sessionId: "a", createdAt: "" }, { id: "run-b", sessionId: "b", createdAt: "" }];
    const model = menuBarModel({
      ...input({ summary, latestRuns }), ...nothing,
      approvals: [{ id: "x", runId: "run-b", agentId: "claude", agentName: "Claude Code", action: "Run a command", target: "pnpm add left-pad", reason: "", status: "pending", createdAt: "" }],
      eventsOf: (runId) => [{ id: "e", runId, timestamp: "", type: "tool", message: "Read" } satisfies RunEvent],
    });
    expect(model.threads).toMatchObject([{ id: "b", project: "Example", state: "needs-input" }, { id: "a", state: "running", events: [{ runId: "run-a" }] }]);
    expect(model.threads[0]!.asks).toContain("Claude Code");
    expect(model.threads[1]!.asks).toBeUndefined();
    expect(model.recent).toEqual([]);
  });

  it("counts what it leaves out, and lists recent work when nothing waits", () => {
    const items = Array.from({ length: 10 }, (_, index) => ({ sessionId: `s${index}`, title: `T${index}`, state: "ready" as const, at: "" }));
    expect(menuBarModel({ ...input({ summary: { ...quiet, items } }), ...nothing })).toMatchObject({ more: 2, threads: { length: 8 } });
    expect(menuBarModel({ ...input(), ...nothing }).recent.map((thread) => thread.id)).toEqual(["a", "b"]);
  });
});
