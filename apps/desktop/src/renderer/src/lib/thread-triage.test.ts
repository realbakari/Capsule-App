import { describe, expect, it } from "vitest";
import type { Run, Session } from "@capsule/shared";
import { afterThread, formatWakeTime, waitingThreads } from "./thread-triage";

const thread = (id: string, extra: Partial<Session> = {}): Session => ({
  id, title: id, projectId: "p", state: "active", updatedAt: "2026-11-14T10:00:00.000Z", lastViewedAt: "2026-11-14T09:00:00.000Z", ...extra,
} as Session);
const done = (status: Run["status"], at = "2026-11-14T10:00:00.000Z") => ({ status, completedAt: at, updatedAt: at, createdAt: at });

describe("settle and next", () => {
  it("goes to a decision first, then unread news, never a shelf", () => {
    const sessions = [thread("current"), thread("news"), thread("asks"), thread("snoozed", { snoozedUntil: "2999-01-01T00:00:00.000Z" }), thread("read", { lastViewedAt: "2026-11-14T11:00:00.000Z" })];
    const latest = new Map([
      ["current", done("completed")], ["news", done("completed")], ["asks", done("approval_required")],
      ["snoozed", done("completed")], ["read", done("completed")],
    ]);
    expect(waitingThreads(sessions, latest).map(({ id }) => id)).toEqual(["asks", "current", "news"]);
    latest.set("asks", done("completed", "2026-11-14T08:00:00.000Z"));
    expect(waitingThreads(sessions, latest).map(({ id }) => id)).toEqual(["current", "news"]);
  });

  it("takes the newest result, not the thread whose record changed last", () => {
    // Renamed after its turn, which moves updatedAt and nothing the person is waiting for.
    const sessions = [thread("renamed", { updatedAt: "2026-11-14T12:00:00.000Z" }), thread("newest")];
    const latest = new Map([
      ["renamed", { ...done("completed", "2026-11-14T10:00:00.000Z"), createdAt: "2026-11-14T09:58:00.000Z" }],
      ["newest", { ...done("completed", "2026-11-14T11:00:00.000Z"), createdAt: "2026-11-14T10:58:00.000Z" }],
    ]);
    expect(waitingThreads(sessions, latest)[0]?.id).toBe("newest");
  });

  it("goes through everything that waits, then starts again", () => {
    const sessions = [thread("b"), thread("a"), thread("c")];
    const latest = new Map([["a", done("approval_required", "2026-11-14T12:00:00.000Z")], ["b", done("approval_required", "2026-11-14T11:00:00.000Z")], ["c", done("approval_required")]]);
    const next = (id?: string) => afterThread(waitingThreads(sessions, latest), id)?.id;
    expect([next(), next("a"), next("b"), next("c"), next("elsewhere")]).toEqual(["a", "b", "c", "a", "a"]);
  });

  it("stays put when nothing is waiting", () => {
    expect(waitingThreads([thread("current")], new Map())).toEqual([]);
    expect(afterThread([thread("current")], "current")).toBeUndefined();
  });
});

describe("wake times", () => {
  it("names the day only when it is not today", () => {
    const now = new Date(2026, 10, 14, 10, 0);
    expect(formatWakeTime(new Date(2026, 10, 14, 18, 0).toISOString(), now, "24h")).toBe("18:00");
    expect(formatWakeTime(new Date(2026, 10, 15, 9, 0).toISOString(), now, "24h")).toBe("tomorrow 09:00");
  });
});
