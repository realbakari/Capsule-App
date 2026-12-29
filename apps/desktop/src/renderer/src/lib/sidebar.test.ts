import { describe, expect, it } from "vitest";
import { threadShelf, type Run, type Session } from "@capsule/shared";
import {
  matchesThreadTags,
  movePinned,
  orderNeighbour,
  pinnedFirst,
  pinnedPlace,
  threadMatcher,
  previewThreads,
  compactRelativeTime,
  formatWorkingDurationLabel,
  resolveSidebarThreadKind,
  resolveProjectThreadKind,
  shouldRecedeThread,
  splitProjectThreads,
  groupSidebarThreads,
  holdThread,
  latestSidebarRuns,
  oldestWaitingSession,
  readSidebarGrouping,
  visibleStatusThreads,
  indexSidebarThreads,
  readFoldedProjects,
  readShowMore,
  restoredPinOrder,
  threadActivityAt,
} from "./sidebar.js";

const thread = (id: string, extra: Partial<Session> = {}): Session => ({
  id, title: id, projectId: "a", state: "active", updatedAt: "2026-09-01T00:00:00Z", ...extra,
} as Session);
const run = (sessionId: string, status: Run["status"], extra: Partial<Run> = {}): Run => ({
  id: `run-${sessionId}`, sessionId, status, createdAt: "2026-09-01T00:00:00Z", ...extra,
} as Run);

describe("cross-project status groups", () => {
  const projects = [{ id: "a", name: "Alpha" }, { id: "b", name: "Beta" }];

  it("indexes active conversations by project without reordering pins", () => {
    const sessions = [thread("first"), thread("pin", { pinned: true }), thread("other", { projectId: "b" }), thread("old", { state: "archived" })];
    expect([...indexSidebarThreads(sessions)].map(([project, threads]) => [project, threads.map((item) => item.id)]))
      .toEqual([["a", ["first", "pin"]], ["b", ["other"]]]);
  });

  it("keeps an older selected conversation visible without expanding its entire project", () => {
    const threads = Array.from({ length: 50 }, (_, index) => thread(String(index), { updatedAt: new Date(Date.UTC(2026, 8, 28) - index * 86_400_000).toISOString() }));
    const result = splitProjectThreads(threads, () => "ready", (item) => item.updatedAt, 3, [threads[49]!]);
    expect(result.rest.map((item) => item.id)).toEqual(["0", "1", "2", "49"]);
    expect(result.hidden).toBe(46);
  });

  it("classifies all projects once, retaining distinct failure and approval semantics", () => {
    const sessions = [thread("approval", { pinned: true, projectId: "b" }), thread("failed"), thread("queued"),
      thread("ready"), thread("empty"), thread("cancelled"), thread("idle", { harnessState: "waiting" }),
      thread("verdict"), thread("archived", { state: "archived" }), thread("orphan", { projectId: "missing" })];
    const latest = latestSidebarRuns([
      run("approval", "blocked"), run("failed", "failed", { error: "Agent exited" }), run("queued", "queued"),
      run("ready", "completed", { hasResult: true }), run("cancelled", "cancelled"),
      run("verdict", "failed", { error: "Verification failed" }),
    ]);
    const groups = groupSidebarThreads([...sessions, sessions[0]!], projects, latest);
    expect(groups.map((group) => [group.id, group.threads.map((item) => item.id)])).toEqual([
      ["attention", ["approval", "failed"]], ["working", ["queued"]], ["review", ["ready"]],
      ["other", ["cancelled", "verdict", "empty", "idle"]],
    ]);
    expect(groupSidebarThreads(sessions, projects, latest, " beta ")[0]?.threads.map((item) => item.id)).toEqual(["approval"]);
    expect(groupSidebarThreads(sessions, projects, latest, "ready")[0]?.id).toBe("review");
    expect(groupSidebarThreads(sessions, projects, latest, "absent")).toEqual([]);
  });

  it("uses latest summaries and updates groups without loading transcripts", () => {
    const sessions = [thread("one")];
    const old = run("one", "running");
    const ended = run("one", "completed", { createdAt: "2026-09-02", hasResult: true });
    expect(groupSidebarThreads(sessions, projects, latestSidebarRuns([old]))[0]?.id).toBe("working");
    expect(groupSidebarThreads(sessions, projects, latestSidebarRuns([ended, old]))[0]?.id).toBe("review");
    expect(groupSidebarThreads(sessions, projects, latestSidebarRuns([{ ...ended, hasResult: false }]))[0]?.id).toBe("other");
  });

  it("sorts pinned first, then recency and stable ID without mutating input", () => {
    const sessions = [thread("z"), thread("b"), thread("new", { createdAt: "2026-09-02" }), thread("pin", { pinned: true })];
    const original = [...sessions];
    expect(groupSidebarThreads(sessions, projects, new Map())[0]?.threads.map((item) => item.id)).toEqual(["pin", "new", "b", "z"]);
    expect(sessions).toEqual(original);
  });

  it("orders by the latest turn, not by a rename or pin that touched the record", () => {
    const sessions = [thread("renamed", { updatedAt: "2026-09-09T00:00:00Z" }), thread("asked")];
    const latest = latestSidebarRuns([run("asked", "completed", { createdAt: "2026-09-05T00:00:00Z", hasResult: true }),
      run("renamed", "completed", { createdAt: "2026-09-03T00:00:00Z", hasResult: true })]);
    expect(groupSidebarThreads(sessions, projects, latest)[0]?.threads.map((item) => item.id)).toEqual(["asked", "renamed"]);
  });

  it("never hides live work and keeps a selected settled thread visible", () => {
    const threads = Array.from({ length: 30 }, (_, i) => thread(String(i)));
    for (const id of ["attention", "working"] as const) expect(visibleStatusThreads({ id, label: id, threads }, false)).toHaveLength(30);
    const settled = { id: "other" as const, label: "Other", threads };
    expect(visibleStatusThreads(settled, false)).toHaveLength(20);
    expect(visibleStatusThreads(settled, false, "25")).toHaveLength(26);
    expect(visibleStatusThreads(settled, true)).toHaveLength(30);
  });

  it("defaults safely when the local preference is absent, invalid or denied", () => {
    for (const value of [null, "", "unexpected", "recent"]) expect(readSidebarGrouping(() => value)).toBe("recent");
    expect(readSidebarGrouping(() => "status")).toBe("status");
    expect(readSidebarGrouping(() => "project")).toBe("project");
    expect(readSidebarGrouping(() => "tag")).toBe("tag");
    expect(readSidebarGrouping(() => { throw new Error("Denied"); })).toBe("recent");
  });
});

describe("sidebar thread status", () => {
  it("keeps collapsed approvals prominent regardless of thread order", () => {
    expect(resolveProjectThreadKind(["working", "approval", "failed"])).toBe("approval");
    expect(resolveProjectThreadKind(["failed", "approval", "working"])).toBe("approval");
    expect(resolveProjectThreadKind(["approval", "failed"])).toBe("approval");
    expect(resolveProjectThreadKind(["failed", "working"])).toBe("working");
    expect(resolveProjectThreadKind(["ready", "failed"])).toBe("failed");
    expect(resolveProjectThreadKind(["ready"])).toBeUndefined();
    expect(resolveProjectThreadKind([])).toBeUndefined();
  });
  it("treats approval as the attention state", () => {
    expect(resolveSidebarThreadKind({ liveHarness: true, runStatus: "approval_required" })).toBe(
      "approval",
    );
  });

  it("marks a live harness or running turn as working", () => {
    expect(resolveSidebarThreadKind({ liveHarness: true })).toBe("working");
    expect(resolveSidebarThreadKind({ liveHarness: false, runStatus: "running" })).toBe("working");
  });

  it("recedes settled rows only", () => {
    expect(shouldRecedeThread("ready", false)).toBe(true);
    expect(shouldRecedeThread("working", false)).toBe(false);
    expect(shouldRecedeThread("approval", false)).toBe(false);
    expect(shouldRecedeThread("ready", true)).toBe(false);
  });

  it("does not treat an idle persistent harness as working", () => {
    expect(resolveSidebarThreadKind({ liveHarness: false, runStatus: "completed" })).toBe("ready");
  });
});

describe("sidebar time labels", () => {
  it("compacts relative time", () => {
    const now = Date.parse("2026-08-26T12:00:00.000Z");
    expect(compactRelativeTime("2026-08-26T11:59:30.000Z", now)).toBe("now");
    expect(compactRelativeTime("2026-08-26T11:59:10.000Z", now)).toBe("now");
    expect(compactRelativeTime("2026-08-26T11:10:00.000Z", now)).toBe("50m");
    expect(compactRelativeTime("2026-08-25T12:00:00.000Z", now)).toBe("1d");
  });

  it("formats a working duration", () => {
    expect(formatWorkingDurationLabel(4_000)).toBe("4s");
    expect(formatWorkingDurationLabel(125_000)).toBe("2m");
    expect(formatWorkingDurationLabel(3_700_000)).toBe("1h 1m");
  });
});

describe("splitProjectThreads", () => {
  it("keeps pinned and live rows out of the settled tail", () => {
    const threads = [
      { id: "p", pinned: true, updatedAt: "2026-08-26T10:00:00.000Z" },
      { id: "w", updatedAt: "2026-08-26T11:00:00.000Z" },
      { id: "a", updatedAt: "2026-08-26T11:30:00.000Z" },
      { id: "s", updatedAt: "2026-08-20T11:00:00.000Z" },
    ];
    const split = splitProjectThreads(threads, (thread) => {
      if (thread.id === "w") return "working";
      if (thread.id === "a") return "approval";
      return "ready";
    }, (thread) => thread.updatedAt);
    expect(split.pinned.map((item) => item.id)).toEqual(["p"]);
    expect(split.live.map((item) => item.id)).toEqual(["w", "a"]);
    expect(split.rest.map((item) => item.id)).toEqual(["s"]);
  });
});

describe("threads whose turn failed", () => {
  // Text written before a crash does not count as an answer.
  it("is failed even when the turn wrote something first", () => {
    const threads = [{ id: "s", projectId: "a", title: "S", state: "active", createdAt: "2026-08-20T11:00:00.000Z" }] as unknown as Session[];
    const run = { sessionId: "s", status: "failed", hasResult: true, error: "The agent stopped.", createdAt: "2026-08-20T11:00:00.000Z" } as unknown as Run;
    expect(resolveSidebarThreadKind({ liveHarness: false, runStatus: run.status, runError: run.error })).toBe("failed");
    const groups = groupSidebarThreads(threads, [{ id: "a", name: "Alpha" }], new Map([["s", run]]), "");
    expect(groups.find((group) => group.threads.length)?.id).toBe("attention");
  });

  it("is still failed when nothing came back", () => {
    expect(resolveSidebarThreadKind({ liveHarness: false, runStatus: "failed" })).toBe("failed");
  });
});

describe("contract verdicts in the sidebar", () => {
  it("does not call a thread failed over Capsule's own verdict", () => {
    expect(
      resolveSidebarThreadKind({
        liveHarness: false,
        runStatus: "failed",
        runError: "Verification failed",
      }),
    ).toBe("ready");
  });

  it("still reports a fault the runtime reported", () => {
    expect(
      resolveSidebarThreadKind({
        liveHarness: false,
        runStatus: "failed",
        runError: "Claude Code exited before answering.",
      }),
    ).toBe("failed");
  });
});

describe("settled and snoozed shelves", () => {
  const projects = [{ id: "a", name: "Alpha" }];
  const later = new Date(Date.now() + 3_600_000).toISOString();
  const answered = { hasResult: true };

  it("takes settled threads out of Ready for review and folds the shelves", () => {
    const sessions = [thread("done", { settledAt: "2026-09-02T00:00:00Z" }), thread("later", { snoozedUntil: later }), thread("fresh")];
    const latest = latestSidebarRuns([run("done", "completed", answered), run("later", "completed", answered), run("fresh", "completed", answered)]);
    const groups = groupSidebarThreads(sessions, projects, latest);
    expect(groups.map((group) => [group.id, group.threads.map((item) => item.id)])).toEqual([
      ["review", ["fresh"]], ["snoozed", ["later"]], ["settled", ["done"]],
    ]);
    expect(visibleStatusThreads(groups[2]!, false)).toEqual([]);
    expect(visibleStatusThreads(groups[2]!, false, "done").map((item) => item.id)).toEqual(["done"]);
  });

  it("never hides a decision or running work on a shelf", () => {
    const sessions = [thread("asks", { settledAt: "2026-09-02T00:00:00Z" }), thread("busy", { snoozedUntil: later })];
    const latest = latestSidebarRuns([run("asks", "approval_required", answered), run("busy", "running", answered)]);
    expect(groupSidebarThreads(sessions, projects, latest).map((group) => group.id)).toEqual(["attention", "working"]);
    const kinds: Record<string, "approval" | "working"> = { asks: "approval", busy: "working" };
    const split = splitProjectThreads(sessions, (item) => kinds[item.id]!, (item) => item.updatedAt);
    expect(split.live.map((item) => item.id)).toEqual(["asks", "busy"]);
    expect(split.shelvedSettled).toEqual([]);
  });

  it("splits a project's threads into its shelves, soonest wake first", () => {
    const soon = new Date(Date.now() + 60_000).toISOString();
    const threads = [thread("a", { snoozedUntil: later }), thread("b", { snoozedUntil: soon }), thread("c", { settledAt: "x" }), thread("d")];
    const split = splitProjectThreads(threads, () => "ready", (item) => item.updatedAt);
    expect(split.shelvedSnoozed.map((item) => item.id)).toEqual(["b", "a"]);
    expect(split.shelvedSettled.map((item) => item.id)).toEqual(["c"]);
    expect(split.rest.map((item) => item.id)).toEqual(["d"]);
  });
});

describe("thread activity", () => {
  const session = { createdAt: "2026-09-01T00:00:00Z" };
  it("is the latest turn's start or finish, or the thread's creation", () => {
    expect(threadActivityAt(session)).toBe("2026-09-01T00:00:00Z");
    expect(threadActivityAt(session, { createdAt: "2026-09-02T00:00:00Z" })).toBe("2026-09-02T00:00:00Z");
    expect(threadActivityAt(session, { createdAt: "2026-09-02T00:00:00Z", completedAt: "2026-09-03T00:00:00Z" })).toBe("2026-09-03T00:00:00Z");
  });
});

describe("kept sidebar layout", () => {
  it("reads folded projects and show-more depths, ignoring anything malformed", () => {
    expect([...readFoldedProjects(() => '["a", 3, "b"]')]).toEqual(["a", "b"]);
    expect(readFoldedProjects(() => "{")).toEqual(new Set());
    expect(readFoldedProjects(() => { throw new Error("denied"); })).toEqual(new Set());
    expect(readShowMore(() => '{"a": 6, "b": "x", "c": -1, "d": 2.5}')).toEqual({ a: 6 });
    expect(readShowMore(() => "[1]")).toEqual({});
    expect(readShowMore(() => null)).toEqual({});
  });
});

describe("restoring a pin", () => {
  it("puts the unpinned thread back where it was, after-the-fact pins last", () => {
    const before = ["a", "b", "c"];
    expect(restoredPinOrder(before, [{ id: "a", pinOrder: 0 }, { id: "c", pinOrder: 2 }, { id: "b", pinOrder: 3 }])).toEqual(["a", "b", "c"]);
    expect(restoredPinOrder(before, [{ id: "new", pinOrder: 3 }, { id: "c", pinOrder: 2 }, { id: "b", pinOrder: 4 }])).toEqual(["b", "c", "new"]);
  });
});

describe("movePinned", () => {
  const pinned = [
    { id: "c", projectId: "p", pinned: true, pinOrder: 2 },
    { id: "a", projectId: "p", pinned: true, pinOrder: 0 },
    { id: "hidden", projectId: "p", pinned: true, pinOrder: 1 },
    { id: "loose", projectId: "p", pinned: false },
    { id: "elsewhere", projectId: "q", pinned: true, pinOrder: 0 },
  ];
  it("returns the project's whole pinned order, so a filtered list can still be reordered", () => {
    expect(movePinned(pinned, "p", "c", "a")).toEqual(["c", "a", "hidden"]);
    expect(movePinned(pinned, "p", "a", "c")).toEqual(["hidden", "c", "a"]);
  });
  it("does nothing for a drop onto itself, an unpinned thread or another project", () => {
    expect(movePinned(pinned, "p", "a", "a")).toBeUndefined();
    expect(movePinned(pinned, "p", "a", "loose")).toBeUndefined();
    expect(movePinned(pinned, "p", "elsewhere", "a")).toBeUndefined();
  });
});

it("keeps the open thread past the cut, and says how many the next step reveals", () => {
  const threads = Array.from({ length: 9 }, (_, index): { id: string; pinned?: boolean } => ({ id: String(index) }));
  expect(previewThreads(threads, 2, "7").map((item) => item.id)).toEqual(["0", "1", "7"]);
  const split = splitProjectThreads(threads, () => "ready", (thread) => String(9 - Number(thread.id)), 3, [threads[4]!]);
  expect(split).toMatchObject({ hidden: 5, nextReveal: 2 });
});

it("holds a renamed conversation where the rename began, until it is archived or deleted", () => {
  const session = { id: "a", projectId: "p", title: "A", state: "active", createdAt: "", updatedAt: "", snoozedUntil: "2026-01-01T10:00:00.000Z" } as Session;
  const run = { id: "r", sessionId: "a", status: "running", createdAt: "1" } as Run;
  const later = new Map([["a", { ...run, status: "completed" } as Run]]);
  const [asleep, awake] = [Date.parse("2026-01-01T09:00:00Z"), Date.parse("2026-01-01T11:00:00Z")];
  const settled = { ...session, settledAt: "2026-01-01T09:30:00Z" };
  expect(holdThread([settled], later, { session, run, since: asleep }, asleep)).toEqual({ sessions: [session], runs: new Map([["a", run]]) });
  expect(holdThread([settled], later, { session, since: asleep }, asleep).runs.size).toBe(0);
  // Waking on the clock does not move it either, and one already awake is not put back to sleep.
  expect(threadShelf(holdThread([session], later, { session, since: asleep }, awake).sessions[0]!, awake)).toBe("snoozed");
  expect(threadShelf(holdThread([session], later, { session, since: awake }, awake).sessions[0]!, awake)).toBe("active");
  for (const gone of [[], [{ ...session, state: "archived" as const }]]) expect(holdThread(gone, later, { session, run, since: asleep }).sessions).toBe(gone);
});

describe("oldestWaitingSession", () => {
  const ask = (sessionId: string | undefined, createdAt: string, status: "pending" | "denied" = "pending") => ({ sessionId, createdAt, status });
  it("picks the longest wait among listed conversations", () => {
    const listed = [{ id: "a" }, { id: "b" }, { id: "c" }];
    expect(oldestWaitingSession([ask("b", "2026-01-03"), ask("a", "2026-01-02"), ask("gone", "2026-01-01"), ask(undefined, "2026-01-01"), ask("c", "2026-01-01", "denied")], listed)).toBe("a");
    expect(oldestWaitingSession([], listed)).toBeUndefined();
  });
});

describe("searching the list", () => {
  const thread = (extra: Partial<Session> = {}) => ({ id: "t", title: "Fix login redirect", projectId: "p", state: "active", updatedAt: "", ...extra } as Session);
  const found = (query: string, extra?: Partial<Session>) => threadMatcher(query)(thread(extra), "Café site");

  it("wants every word, in any order, across the title, project, branch and pull request", () => {
    expect(found("redirect fix")).toBe(true);
    expect(found("cafe login")).toBe(true);
    expect(found("redirect logout")).toBe(false);
    expect(found('"redirect fix"')).toBe(false);
    expect(found("auth-loop")).toBe(false);
    expect(found("auth-loop fix", { worktreeBranch: "capsule/auth-loop" })).toBe(true);
    expect(found("42", { pullRequest: { number: 42, url: "", state: "OPEN", isDraft: false, seenAt: "" } })).toBe(true);
    expect(found("")).toBe(true);
  });

  it("reads #42 as a pull request as well as a tag", () => {
    const pullRequest = { number: 42, url: "", state: "OPEN", isDraft: false, seenAt: "" };
    expect(matchesThreadTags(thread({ pullRequest }), ["42"])).toBe(true);
    expect(matchesThreadTags(thread({ pullRequest }), ["4"])).toBe(false);
    expect(matchesThreadTags(thread({ tags: ["42"] }), ["42"])).toBe(true);
    expect(matchesThreadTags(thread({ pullRequest }), ["42", "bug"])).toBe(false);
  });

  it("finds the same threads grouped by status", () => {
    const groups = groupSidebarThreads([thread()], [{ id: "p", name: "Site" }], new Map(), "redirect site");
    expect(groups.flatMap((group) => group.threads.map((item) => item.id))).toEqual(["t"]);
  });
});

it("says a folded project holds something unread once nothing in it is more pressing", () => {
  expect(resolveProjectThreadKind(["ready"], true)).toBe("unread");
  expect(resolveProjectThreadKind(["ready", "failed"], true)).toBe("failed");
  expect(resolveProjectThreadKind(["ready"], false)).toBeUndefined();
});

it("hands back the threads Show more hides, so an unread one can be said", () => {
  const threads = [1, 2, 3, 4, 5].map((day) => ({ id: `t${day}`, updatedAt: `2026-09-0${day}T00:00:00Z` } as Session));
  const split = splitProjectThreads(threads, () => "ready", (item) => item.updatedAt, 3);
  expect(split.folded.map((item) => item.id)).toEqual(["t2", "t1"]);
});

describe("moving without dragging", () => {
  const pin = (id: string, pinOrder: number, extra: Partial<Session> = {}) => ({ id, projectId: "p", state: "active", pinned: true, pinOrder, updatedAt: "", ...extra } as Session);
  const pins = [pin("c", 3), pin("a", 0), pin("asleep", 1, { snoozedUntil: "2999-01-01T00:00:00Z" }), pin("b", 2), pin("elsewhere", 0, { projectId: "q" })];

  it("steps over a pin the list does not show, and stops at the ends", () => {
    expect(pinnedPlace(pins, pins[3]!)).toEqual({ up: "a", down: "c" });
    expect(pinnedPlace(pins, pins[1]!)).toEqual({ up: undefined, down: "b" });
    expect(pinnedPlace(pins, pins[4]!)).toEqual({ up: undefined, down: undefined });
    expect(pinnedPlace(pins, { ...pins[1]!, pinned: false })).toBeUndefined();
    expect(orderNeighbour(["x", "y"], "x")).toEqual({ up: undefined, down: "y" });
    expect(orderNeighbour(["x", "y"], "gone")).toEqual({ up: undefined, down: undefined });
  });

  it("lists pins in the order the person gave them, ahead of the rest", () => {
    const rest = { id: "new", projectId: "p", state: "active", updatedAt: "" } as Session;
    expect(pinnedFirst([rest, ...pins.slice(0, 2)]).map((item) => item.id)).toEqual(["a", "c", "new"]);
  });
});
