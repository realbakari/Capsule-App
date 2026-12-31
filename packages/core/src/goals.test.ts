import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { GoalRoute, Session, SessionGoal } from "@capsule/shared";
import { CapsuleEngine } from "./engine.js";
import { Goals } from "./goals.js";
import { continuationsAfterRestart } from "./restart-continuation.js";

describe("deciding what a message does to a goal", () => {
  let session: Session, route: GoalRoute, release: ReturnType<typeof vi.fn<() => Promise<boolean>>>, stop: ReturnType<typeof vi.fn<(id: string) => Promise<void>>>, running: { id: string } | undefined, records: string[];
  const goals = () => new Goals({
    repos: { getSession: () => session, setSessionGoal: (_id: string, goal?: SessionGoal) => { session = { ...session, goal }; }, findReplyRun: () => running } as never,
    route: () => route, agentCommands: () => route.harnessId === "gemini" ? ["goal"] : [], release, stop, changed: () => undefined, record: (_run, message) => records.push(message),
  });
  beforeEach(() => {
    session = { id: "s1" } as Session; route = { harnessId: "claude", harnessName: "Claude Code", runtime: "direct" };
    release = vi.fn(async () => true); stop = vi.fn(async () => undefined); running = undefined; records = [];
  });

  it("sets, resumes, and refuses in words before anything is sent", () => {
    expect(goals().fromMessage(session, { content: "fix it" })).toBeUndefined();
    expect(goals().fromMessage(session, { content: "/goal the tests pass" })).toEqual({ objective: "the tests pass" });
    expect(() => goals().fromMessage(session, { content: "/goal resume" })).toThrow("no goal to resume");
    session.goal = { objective: "ship it", status: "paused", setAt: "a", updatedAt: "a" };
    expect(goals().fromMessage(session, { content: "/goal resume" })).toEqual({ objective: "ship it" });
    expect(() => goals().fromMessage(session, { content: "/goal resume\n\n> Round last" })).toThrow("Remove the quote");
    expect(() => goals().fromMessage(session, { content: "/goal x", turnMode: "plan" })).toThrow("Act");
    session.carryOver = { replayTranscript: true } as Session["carryOver"];
    expect(() => goals().fromMessage(session, { content: "/goal x" })).toThrow("hasn't read the earlier conversation");
    route = { harnessId: "codex", harnessName: "Codex", runtime: "gateway" };
    expect(() => goals().fromMessage(session, { content: "/goal x" })).toThrow("not through the Gateway");
    route = { harnessId: "opencode", harnessName: "OpenCode", runtime: "direct" };
    expect(goals().fromMessage(session, { content: "/goal x" })).toBeUndefined();
    route = { ...route, runtime: "gateway" };
    expect(() => goals().fromMessage(session, { content: "/goal x" })).toThrow("doesn’t keep goals");
    // An agent with a /goal of its own keeps it.
    route = { harnessId: "gemini", harnessName: "Gemini", runtime: "direct" };
    expect(goals().fromMessage(session, { content: "/goal x" })).toBeUndefined();
  });

  it("records each step of a goal once, and keeps when it was set", () => {
    running = { id: "r1" };
    const service = goals();
    service.report("s1", { objective: "ship it", status: "active" }, running);
    const { setAt } = session.goal!;
    service.report("s1", { objective: "ship it", status: "active", checks: 1, lastCheck: "2 fail" }, running);
    service.report("s1", { objective: "ship it", status: "active", checks: 1, lastCheck: "2 fail" }, running);
    service.report("s1", { objective: "ship it", status: "complete", checks: 1 }, running);
    expect(records).toEqual(["Goal set", "Checked the goal: not met yet", "Goal met"]);
    expect(session.goal).toMatchObject({ status: "complete", setAt });
  });

  it("takes back a goal whose turn ended without a word, before the next message", async () => {
    session.goal = { objective: "ship it", status: "active", setAt: "a", updatedAt: "a" };
    await goals().settle("s1");
    expect(release).toHaveBeenCalledOnce();
    expect(session.goal).toMatchObject({ status: "paused" });
    await goals().settle("s1");
    expect(release).toHaveBeenCalledOnce();
  });

  it("puts a finished goal away when the conversation moves on, and keeps a paused one", async () => {
    session.goal = { objective: "ship it", status: "paused", setAt: "a", updatedAt: "a" };
    await goals().settle("s1");
    expect(session.goal).toBeDefined();
    session.goal = { objective: "ship it", status: "complete", setAt: "a", updatedAt: "a" };
    await goals().settle("s1");
    expect(session.goal).toBeUndefined();
    expect(release).not.toHaveBeenCalled();
  });

  it("clears one an agent can't be told about yet, and tells it before its next message", async () => {
    session.goal = { objective: "ship it", status: "active", setAt: "a", updatedAt: "a" };
    release.mockResolvedValueOnce(false);
    await goals().clear("s1");
    expect(session.goal).toMatchObject({ forget: true });
    expect(() => goals().fromMessage(session, { content: "/goal resume" })).toThrow("no goal to resume");
    await goals().settle("s1");
    expect(session.goal).toBeUndefined();
    expect(release).toHaveBeenCalledTimes(2);
  });

  it("stops the turn working toward a goal before clearing it", async () => {
    running = { id: "r1" };
    session.goal = { objective: "ship it", status: "active", setAt: "a", updatedAt: "a" };
    stop.mockImplementation(async () => { session.goal = { ...session.goal!, status: "paused" }; running = undefined; });
    await goals().clear("s1");
    expect(stop).toHaveBeenCalledWith("r1");
    expect(session.goal).toBeUndefined();
  });
});

it("does not restart a goal by itself after Capsule restarts", () => {
  const run = { id: "r1", sessionId: "s1", prompt: "/goal the tests pass", createdAt: new Date().toISOString(), skillId: undefined };
  expect(continuationsAfterRestart([{ run, route: "direct" }], [{ id: "s1", state: "active" }], () => [])).toEqual([]);
  expect(continuationsAfterRestart([{ run: { ...run, prompt: "fix it" }, route: "direct" }], [{ id: "s1", state: "active" }], () => [])).toHaveLength(1);
});

describe("a goal in a conversation", () => {
  let directory: string, engine: CapsuleEngine;
  beforeEach(async () => { directory = mkdtempSync(path.join(tmpdir(), "capsule-goal-")); engine = new CapsuleEngine({ databasePath: path.join(directory, "state.sqlite"), userDataDir: directory, autoConnect: false }); await engine.start(); });
  afterEach(async () => { await engine.stop(); rmSync(directory, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 }); });
  const conversation = async () => {
    const project = engine.createProject({ name: "App", workingDirectory: directory });
    return engine.createSession({ projectId: project.id });
  };
  const goalOf = (id: string) => engine.listSessions().find((item) => item.id === id)?.goal;

  it("runs as one turn until it is met", async () => {
    const session = await conversation();
    const { run } = await engine.sendMessage({ sessionId: session.id, content: "/goal the tests pass" });
    await vi.waitFor(() => expect(goalOf(session.id)).toMatchObject({ objective: "the tests pass", status: "active", checks: 1 }), { timeout: 20_000 });
    await vi.waitFor(() => expect(engine.getRun(run.id)?.status).toBe("completed"), { timeout: 20_000 });
    expect(goalOf(session.id)).toMatchObject({ status: "complete", checks: 2, lastCheck: "All 48 tests pass." });
    await engine.clearSessionGoal(session.id);
    expect(goalOf(session.id)).toBeUndefined();
  }, 45_000);

  it("stops with its turn, resumes with /goal resume, and can be cleared while working", async () => {
    const session = await conversation();
    const first = await engine.sendMessage({ sessionId: session.id, content: "/goal the tests pass" });
    await vi.waitFor(() => expect(goalOf(session.id)?.status).toBe("active"), { timeout: 5_000 });
    await engine.stopRun(first.run.id);
    await engine.sendMessage({ sessionId: session.id, content: "/goal resume" });
    await vi.waitFor(() => expect(goalOf(session.id)).toMatchObject({ objective: "the tests pass", status: "active" }), { timeout: 5_000 });
    await engine.clearSessionGoal(session.id);
    expect(goalOf(session.id)).toBeUndefined();
    expect(engine.listRuns(session.id).every((run) => run.completedAt)).toBe(true);
  }, 30_000);

  it("refuses a goal it can't take without leaving a turn behind", async () => {
    const session = await conversation();
    await expect(engine.sendMessage({ sessionId: session.id, content: "/goal clear" })).rejects.toThrow("no goal");
    expect(engine.listRuns(session.id)).toEqual([]);
  });
});
