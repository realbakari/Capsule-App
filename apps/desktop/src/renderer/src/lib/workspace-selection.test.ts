import { describe, expect, it } from "vitest";
import type { Session } from "@capsule/shared";
import { blankConversation, resolveWorkspaceSelection, selectionAfterLeaving, selectionFor } from "./workspace-selection";

const projects = [{ id: "first" }, { id: "second" }];
const sessions = [
  { id: "archived", projectId: "first", state: "archived" as const },
  { id: "active", projectId: "first", state: "active" as const },
  { id: "other", projectId: "second", state: "active" as const },
];

it("restores an existing project and its selected thread", () => {
  expect(resolveWorkspaceSelection(projects, sessions, "second", "other"))
    .toEqual({ projectId: "second", sessionId: "other" });
});

it("recovers deleted navigation hints from the authoritative workspace", () => {
  expect(resolveWorkspaceSelection(projects, sessions, "deleted", "missing"))
    .toEqual({ projectId: "first", sessionId: "active" });
});

it("does not carry another project's thread into scoped reads", () => {
  expect(resolveWorkspaceSelection(projects, sessions, "first", "other"))
    .toEqual({ projectId: "first", sessionId: "active" });
});

it("clears a missing thread when no active fallback exists", () => {
  expect(resolveWorkspaceSelection(projects, sessions.slice(0, 1), "first", "missing"))
    .toEqual({ projectId: "first", sessionId: undefined });
});

it("keeps explicitly opened archived history readable", () => {
  expect(resolveWorkspaceSelection(projects, sessions, "first", "archived"))
    .toEqual({ projectId: "first", sessionId: "archived" });
});

it("supports first launch and an empty workspace without retaining invalid ids", () => {
  expect(resolveWorkspaceSelection(projects, sessions))
    .toEqual({ projectId: "first", sessionId: "active" });
  expect(resolveWorkspaceSelection([], sessions, "deleted", "other")).toEqual({});
});

it("opens a thread in its own project, and keeps the open one when its project is chosen again", () => {
  expect(selectionFor(sessions, "active", "second", "other")).toEqual({ projectId: "second", sessionId: "other" });
  expect(selectionFor(sessions, "active", "first")).toEqual({ projectId: "first", sessionId: "active" });
  expect(selectionFor(sessions, "other", "first")).toEqual({ projectId: "first", sessionId: "active" });
  expect(selectionFor(sessions, "active", "empty")).toEqual({ projectId: "empty", sessionId: undefined });
});

describe("settled and snoozed threads", () => {
  const now = Date.parse("2026-11-14T10:00:00.000Z");
  const shelved = [
    { id: "snoozed", projectId: "first", state: "active" as const, snoozedUntil: "2026-11-15T09:00:00.000Z" },
    { id: "settled", projectId: "first", state: "active" as const, settledAt: "2026-11-13T09:00:00.000Z" },
  ];
  const open = { id: "open", projectId: "first", state: "active" as const };

  it("are never chosen for the person, whether a project is opened or a thread went away", () => {
    expect(resolveWorkspaceSelection(projects, [...shelved, open], "first", "missing", now)).toEqual({ projectId: "first", sessionId: "open" });
    expect(resolveWorkspaceSelection(projects, shelved, "first", "missing", now)).toEqual({ projectId: "first", sessionId: undefined });
    expect(selectionFor([...shelved, open], "other", "first", undefined, now)).toEqual({ projectId: "first", sessionId: "open" });
    expect(selectionFor(shelved, "other", "first", undefined, now)).toEqual({ projectId: "first", sessionId: undefined });
  });

  it("stay open when the person opened them", () => {
    expect(resolveWorkspaceSelection(projects, [...shelved, open], "first", "snoozed", now).sessionId).toBe("snoozed");
    expect(selectionFor([...shelved, open], "settled", "first", undefined, now).sessionId).toBe("settled");
  });

  it("are passed over when the open thread is archived or deleted: the next row in the sidebar opens, then the one above", () => {
    const threads = [...shelved, open, { ...open, id: "above" }, { ...open, id: "leaving" }, { ...open, id: "below" }, { ...open, id: "elsewhere", projectId: "second" }];
    const order = ["above", "leaving", "elsewhere", "snoozed", "below"];
    expect(selectionAfterLeaving(order, threads, "leaving", now)).toBe("below");
    expect(selectionAfterLeaving(["above", "leaving", "snoozed", "elsewhere"], threads, "leaving", now)).toBe("above");
    // Not on screen: whatever a fresh start would open.
    expect(selectionAfterLeaving([], threads, "leaving", now)).toBe("open");
    expect(selectionAfterLeaving(order, [...shelved, { ...open, id: "leaving" }], "leaving", now)).toBeUndefined();
  });
});

describe("reusing a blank conversation", () => {
  const now = Date.parse("2026-11-20T12:00:00.000Z");
  const blank = { id: "blank", projectId: "first", agentId: "codex", mode: "code", state: "active", title: "New conversation", workspaceMode: "local", permissionProfile: "ask", createdAt: "2026-11-01T12:00:00.000Z", updatedAt: "2026-11-01T12:00:00.000Z" } as Session;
  const wanted = { projectId: "first", agentId: "codex", mode: "code" as const, workspaceMode: "local" as const, permissionProfile: "ask" };
  const find = (change: Partial<Session> = {}, want: Partial<typeof wanted> = {}, used = false) => blankConversation([{ ...blank, ...change }], { ...wanted, ...want }, () => used, now)?.id;

  it("takes one that is what a new one would be", () => {
    expect(find()).toBe("blank");
    expect(find({ harnessId: "codex", agentId: "general" })).toBe("blank");
  });

  it("leaves one for another project, agent, workspace or permission", () => {
    expect([find({ projectId: "second" }), find({ agentId: "claude" }), find({ workspaceMode: "worktree" }), find({ permissionProfile: "full" }), find({ turnMode: "plan" })]).toEqual(Array(5).fill(undefined));
  });

  it("leaves one with anything written, set or planned in it", () => {
    const theirs: Partial<Session>[] = [{ title: "Parser" }, { pinned: true }, { tags: ["later"] }, { pendingStart: {} as Session["pendingStart"] }, { snoozedUntil: "2999-01-01T00:00:00.000Z" }, { settledAt: blank.createdAt }, { state: "archived" }, { temporary: true }, { modelOverride: "large" }, { goal: {} as Session["goal"] }];
    for (const change of theirs) expect(find(change), JSON.stringify(change)).toBeUndefined();
    expect(find({}, {}, true)).toBeUndefined();
  });

  it("starts a worktree from the project as it is now, not from last week's", () => {
    expect(find({ workspaceMode: "worktree" }, { workspaceMode: "worktree" as never })).toBeUndefined();
    expect(find({ workspaceMode: "worktree", createdAt: "2026-11-20T09:00:00.000Z" }, { workspaceMode: "worktree" as never })).toBe("blank");
  });
});
