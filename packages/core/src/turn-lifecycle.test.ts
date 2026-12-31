import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { AgentAuthRequiredError, type DirectAcpHost } from "@capsule/acp";
import * as filesystem from "@capsule/filesystem";
import { OpenClawAdapter } from "@capsule/openclaw";
import type { FollowUps, Run, Session } from "@capsule/shared";
import { CapsuleEngine } from "./engine.js";

const cleanup: Array<() => Promise<void>> = [];
afterEach(async () => { for (const dispose of cleanup.splice(0)) await dispose(); vi.restoreAllMocks(); });

const KEY = "direct:acp:grok:fixture";

function deferred<T = void>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

/** A thread on a direct agent. Nothing real is spawned or contacted. */
async function fixture(harnessState: Session["harnessState"] = "running") {
  const dir = mkdtempSync(path.join(tmpdir(), "capsule-turn-lifecycle-"));
  const options = { databasePath: path.join(dir, "state.sqlite"), userDataDir: dir, autoConnect: false };
  const engine = new CapsuleEngine(options);
  await engine.start();
  cleanup.push(async () => { await engine.stop(); rmSync(dir, { recursive: true, force: true }); });
  const project = engine.createProject({ name: "Lifecycle fixture", workingDirectory: dir });
  const session = await engine.createSession({ projectId: project.id, mode: "chat", title: "Before" });
  const internal = engine as unknown as {
    usingMock: boolean; direct: DirectAcpHost; openclaw: OpenClawAdapter;
    checkpointPending: Map<string, Promise<void>>;
    captureTurnBaseline(run: Run, session: Session): Promise<void>;
    harnessStartRefusal(): string | undefined;
    decidePermissionRequest(): unknown;
    submitPromptHooks(): Promise<string[]>;
    bindAcpReplies(): void;
    handleAcpReply(payload: { sessionKey: string; text?: string; done?: boolean }): void;
  };
  Object.assign(session, { openclawSessionKey: KEY, harnessId: "grok", harnessState, permissionProfile: "approve-all" });
  engine.repos.updateSession(session);
  const spawn = vi.spyOn(internal.direct, "spawnAcpSession").mockRejectedValue(new Error("Unexpected native spawn"));
  vi.spyOn(internal.direct, "isRunning").mockImplementation((key) => key === KEY);
  const cancel = vi.spyOn(internal.direct, "cancelAcp").mockResolvedValue();
  const close = vi.spyOn(internal.direct, "closeAcp").mockResolvedValue();
  const send = vi.spyOn(internal.direct, "send").mockResolvedValue({ stopReason: "end_turn" });
  internal.usingMock = false;
  return { engine, internal, options, project, session, dir, spawn, cancel, close, send, read: () => engine.repos.getSession(session.id)! };
}

const message = (sessionId: string, content = "Work") => ({ sessionId, content, mode: "chat" as const });
const run = (engine: CapsuleEngine, sessionId: string) => engine.listRuns(sessionId)[0];

it("does not send a prompt whose turn was stopped while its checkpoint was being saved", async () => {
  const f = await fixture();
  const baseline = deferred();
  vi.spyOn(f.internal, "captureTurnBaseline").mockReturnValue(baseline.promise);
  const sending = f.engine.sendMessage(message(f.session.id));
  await vi.waitFor(() => expect(run(f.engine, f.session.id)).toBeDefined());
  await new Promise((resolve) => setTimeout(resolve, 20));
  await f.engine.stopRun(run(f.engine, f.session.id)!.id);
  baseline.resolve();
  expect((await sending).run).toMatchObject({ status: "cancelled" });
  expect(f.send).not.toHaveBeenCalled();
  expect(run(f.engine, f.session.id)).toMatchObject({ status: "cancelled", completedAt: expect.any(String) });
});

it("keeps what the person changed on the thread while its turn ran", async () => {
  const f = await fixture();
  const reply = deferred<{ stopReason?: string }>();
  f.send.mockReturnValue(reply.promise);
  const turn = await f.engine.sendMessage(message(f.session.id));
  await f.engine.setPermissionProfile(f.session.id, "strict");
  f.engine.renameSession(f.session.id, "After");
  f.engine.pinSession(f.session.id, true);
  f.engine.archiveSession(f.session.id);
  reply.resolve({ stopReason: "end_turn" });
  await vi.waitFor(() => expect(f.engine.getRun(turn.run.id)?.status).toBe("completed"));
  expect(f.read()).toMatchObject({ permissionProfile: "strict", title: "After", pinned: true, state: "archived", harnessState: "waiting" });
});

it("keeps what the person changed while a prompt hook was running", async () => {
  const f = await fixture();
  const hooks = deferred<string[]>();
  vi.spyOn(f.internal, "submitPromptHooks").mockReturnValue(hooks.promise);
  const sending = f.engine.sendMessage(message(f.session.id));
  await f.engine.setPermissionProfile(f.session.id, "strict");
  f.engine.renameSession(f.session.id, "After");
  hooks.resolve([]);
  await sending;
  expect(f.read()).toMatchObject({ permissionProfile: "strict", title: "After" });
  expect(f.send).toHaveBeenCalled();
});

it("keeps a tightened permission and a rename made while the agent starts", async () => {
  const f = await fixture("closed");
  vi.spyOn(f.internal, "harnessStartRefusal").mockReturnValue(undefined);
  const spawned = deferred<Awaited<ReturnType<DirectAcpHost["spawnAcpSession"]>>>();
  f.spawn.mockReturnValue(spawned.promise);
  const sending = f.engine.sendMessage(message(f.session.id));
  await vi.waitFor(() => expect(f.spawn).toHaveBeenCalled());
  await f.engine.setPermissionProfile(f.session.id, "strict");
  f.engine.renameSession(f.session.id, "After");
  spawned.resolve({ sessionKey: KEY, usedSlashCommand: false, command: "fixture", directSession: { sessionId: "s", harnessId: "grok", cwd: f.dir, launchSignature: "x" } });
  await sending;
  expect(f.read()).toMatchObject({ permissionProfile: "strict", title: "After", openclawSessionKey: KEY });
});

it.each(["cancelHarness", "closeHarness", "forceStop"] as const)("keeps a rename made while %s waits for the agent", async (action) => {
  const f = await fixture();
  const waiting = deferred();
  (action === "cancelHarness" ? f.cancel : f.close).mockReturnValueOnce(waiting.promise);
  const now = new Date().toISOString();
  if (action === "forceStop") f.engine.repos.insertRun({ id: "r", projectId: f.project.id, sessionId: f.session.id, agentId: "grok", prompt: "x", status: "running", createdAt: now, updatedAt: now });
  const acting = action === "forceStop" ? f.engine.forceStopRun("r") : f.engine[action](f.session.id);
  await new Promise((resolve) => setTimeout(resolve, 10));
  f.engine.renameSession(f.session.id, "After");
  waiting.resolve();
  await acting;
  expect(f.read()).toMatchObject({ title: "After", harnessState: action === "cancelHarness" ? "waiting" : "closed" });
});

it("answers a request from the permission in force when its hook finishes", async () => {
  const f = await fixture();
  let activity!: (payload: unknown) => void;
  vi.spyOn(f.internal.direct, "onActivity").mockImplementation((handler) => { activity = handler as never; return () => {}; });
  f.internal.bindAcpReplies();
  const now = new Date().toISOString();
  f.engine.repos.insertRun({ id: "r", projectId: f.project.id, sessionId: f.session.id, agentId: "grok", prompt: "x", status: "running", createdAt: now, updatedAt: now });
  const hook = deferred<unknown>();
  vi.spyOn(f.internal, "decidePermissionRequest").mockReturnValue(hook.promise);
  const allow = vi.fn();
  activity({ type: "permission", sessionKey: KEY, request: { title: "Edit", details: { kind: "edit", locations: [], subject: { title: "Edit", kind: "edit", paths: [] } }, allow, deny: vi.fn(), cancel: vi.fn() } });
  await f.engine.setPermissionProfile(f.session.id, "strict");
  hook.resolve({ decision: "ask", undecided: true });
  await vi.waitFor(() => expect(f.engine.listApprovals("pending")).toHaveLength(1));
  expect(allow).not.toHaveBeenCalled();
});

it("does not reorder threads when an agent's status is read and nothing changed", async () => {
  const f = await fixture();
  vi.spyOn(f.internal.direct, "statusAcp").mockResolvedValue({ text: "state: running", parsed: { state: "running" } } as never);
  const before = f.read().updatedAt;
  await new Promise((resolve) => setTimeout(resolve, 5));
  await f.engine.harnessStatus(f.session.id);
  expect(f.read().updatedAt).toBe(before);
});

it("records a turn as failed when the agent will not leave plan mode, and accepts the next one", async () => {
  const f = await fixture();
  vi.spyOn(f.internal.direct, "capabilities").mockReturnValue({ configOptions: [{ id: "mode", category: "mode", name: "Mode", currentValue: "plan",
    choices: [{ value: "default", name: "Act" }, { value: "plan", name: "Plan" }] }] } as never);
  const setConfig = vi.spyOn(f.internal.direct, "setConfig").mockRejectedValueOnce(new Error("timed out"));
  await expect(f.engine.sendMessage(message(f.session.id))).rejects.toThrow("timed out");
  expect(run(f.engine, f.session.id)).toMatchObject({ status: "failed", error: expect.stringContaining("timed out"), completedAt: expect.any(String) });
  expect(f.send).not.toHaveBeenCalled();
  setConfig.mockResolvedValue(undefined as never);
  await expect(f.engine.sendMessage(message(f.session.id, "Again"))).resolves.toBeDefined();
});

it("shows a follow-up at once, and hands it over when the turn before it is saved", async () => {
  const f = await fixture();
  const saved = deferred();
  f.internal.checkpointPending.set(f.dir, saved.promise);
  const sending = f.engine.sendMessage(message(f.session.id, "And the other file?"));
  await vi.waitFor(() => expect(run(f.engine, f.session.id)).toMatchObject({ status: "running", prompt: "And the other file?" }));
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(f.send).not.toHaveBeenCalled();
  saved.resolve();
  await sending;
  await vi.waitFor(() => expect(f.send).toHaveBeenCalledOnce());
});

it("ends a project's agents and waits for their checkpoints before removing it", async () => {
  const f = await fixture();
  const now = new Date().toISOString();
  f.engine.repos.insertRun({ id: "r", projectId: f.project.id, sessionId: f.session.id, agentId: "grok", prompt: "x", status: "running", createdAt: now, updatedAt: now });
  const checkpoint = deferred();
  f.internal.checkpointPending.set(f.dir, checkpoint.promise);
  let deleted = false;
  const deleting = f.engine.deleteProject(f.project.id).then(() => { deleted = true; });
  await vi.waitFor(() => expect(f.close).toHaveBeenCalledWith(KEY));
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(deleted).toBe(false);
  expect(f.read()).toBeDefined();
  checkpoint.resolve();
  await deleting;
  expect(f.engine.getProject(f.project.id)).toBeUndefined();
});

it("keeps a project whose agent will not exit, on every try, and closes idle agents too", async () => {
  const f = await fixture();
  f.close.mockRejectedValue(new Error("The agent process has not exited."));
  await expect(f.engine.deleteProject(f.project.id)).rejects.toThrow(/Before.*not exited/s);
  await expect(f.engine.deleteProject(f.project.id)).rejects.toThrow("not exited");
  expect(f.engine.getProject(f.project.id)).toBeDefined();
  f.close.mockResolvedValue();
  await f.engine.deleteProject(f.project.id);
  expect(f.engine.getProject(f.project.id)).toBeUndefined();
});

it("holds a queued follow-up whose start recorded a failed turn, instead of sending it every retry", async () => {
  const f = await fixture("closed");
  vi.spyOn(f.internal, "harnessStartRefusal").mockReturnValue(undefined);
  f.spawn.mockRejectedValue(new Error("The agent crashed while starting."));
  f.engine.updateFollowUps(f.session.id, { type: "add", prompt: { content: "Then add tests", attachments: [] } });
  const followUps = (f.engine as unknown as { followUps: { drain(id: string): Promise<void>; get(id: string): FollowUps } }).followUps;
  for (let index = 0; index < 4; index += 1) await followUps.drain(f.session.id);
  expect(f.engine.listRuns(f.session.id)).toHaveLength(1);
  expect(followUps.get(f.session.id)).toMatchObject({ queue: [{ content: "Then add tests" }], held: expect.stringContaining("crashed while starting") });
});

it.each(["follow-up", "board card"])("sends a %s once after Capsule quits while its prompt hook runs", async (kind) => {
  const dir = mkdtempSync(path.join(tmpdir(), "capsule-quit-sending-"));
  const options = { databasePath: path.join(dir, "state.sqlite"), userDataDir: dir, autoConnect: false };
  let engine = new CapsuleEngine(options);
  cleanup.push(async () => { await engine.stop(); rmSync(dir, { recursive: true, force: true }); });
  await engine.start();
  const project = engine.createProject({ name: "Quit", workingDirectory: dir });
  const hook = deferred<string[]>();
  const hooks = vi.spyOn(engine as unknown as { submitPromptHooks(): Promise<string[]> }, "submitPromptHooks").mockReturnValue(hook.promise);
  let id: string;
  if (kind === "follow-up") {
    id = (await engine.createSession({ projectId: project.id, mode: "chat" })).id;
    engine.updateFollowUps(id, { type: "add", prompt: { content: "Do it", attachments: [] } });
  } else {
    const first = await engine.createBoardCard({ projectId: project.id, prompt: "First", dependsOn: [], autoStart: false });
    id = (await engine.createBoardCard({ projectId: project.id, prompt: "Do it", dependsOn: [first.id], autoStart: true })).id;
    void engine.updateBoardCard(id, { type: "unlink", dependsOn: first.id }).then(() => engine.updateBoardCard(id, { type: "start" })).catch(() => undefined);
  }
  await vi.waitFor(() => expect(hooks).toHaveBeenCalled(), { timeout: 4000 });
  await engine.stop();
  hook.resolve([]);
  await new Promise((resolve) => setTimeout(resolve, 20));

  engine = new CapsuleEngine(options);
  await engine.start();
  // A draft that does not start on its own is still a draft; the queue goes by itself.
  if (kind === "board card" && engine.repos.getSession(id)?.pendingStart && !engine.listRuns(id).length) await engine.updateBoardCard(id, { type: "start" }).catch(() => undefined);
  await vi.waitFor(() => expect(engine.listRuns(id).map((item) => item.prompt)).toEqual(["Do it"]), { timeout: 4000 });
  await engine.stop();
  engine = new CapsuleEngine(options);
  await engine.start();
  await new Promise((resolve) => setTimeout(resolve, 300));
  expect(engine.listRuns(id)).toHaveLength(1);
  expect(engine.repos.getSession(id)?.pendingStart).toBeUndefined();
});

it("keeps the part of a direct reply that had arrived when Capsule quit", async () => {
  const f = await fixture();
  const now = new Date().toISOString();
  f.engine.repos.insertRun({ id: "r", projectId: f.project.id, sessionId: f.session.id, agentId: "grok", prompt: "x", status: "running", createdAt: now, updatedAt: now });
  f.internal.handleAcpReply({ sessionKey: KEY, text: "Half an ans" });
  await f.engine.stop();
  const reopened = new CapsuleEngine(f.options);
  cleanup.unshift(() => reopened.stop());
  await reopened.start();
  expect(reopened.getRun("r")).toMatchObject({ status: "cancelled", result: "Half an ans" });
  expect(reopened.listMessages(f.session.id).map((item) => item.content)).toContain("Half an ans");
});

it("never leaves an earlier Gateway client connected behind a new one", async () => {
  const f = await fixture();
  const live = new Set<unknown>();
  vi.spyOn(OpenClawAdapter.prototype, "connect").mockImplementation(async function (this: OpenClawAdapter) { live.add(this); });
  vi.spyOn(OpenClawAdapter.prototype, "disconnect").mockImplementation(async function (this: OpenClawAdapter) { live.delete(this); });
  vi.spyOn(OpenClawAdapter.prototype, "listAgents").mockResolvedValue([]);
  await f.engine.connectGateway();
  await f.engine.connectGateway();
  expect([...live]).toEqual([f.internal.openclaw]);
});

it("sends nothing queued in an archived thread until it is restored", async () => {
  const f = await fixture();
  f.engine.updateFollowUps(f.session.id, { type: "add", prompt: { content: "Later", attachments: [] } });
  f.engine.archiveSession(f.session.id);
  const followUps = (f.engine as unknown as { followUps: { drain(id: string): Promise<void>; get(id: string): FollowUps } }).followUps;
  await followUps.drain(f.session.id);
  expect(f.engine.listRuns(f.session.id)).toHaveLength(0);
  expect(followUps.get(f.session.id)).toMatchObject({ queue: [{ content: "Later" }], blocked: expect.stringContaining("archived") });
  await f.engine.restoreSession(f.session.id);
  await vi.waitFor(() => expect(f.send).toHaveBeenCalled(), { timeout: 3000 });
});

it("does not archive a quiet thread that still has something to send", async () => {
  const f = await fixture("closed");
  f.engine.updateFollowUps(f.session.id, { type: "schedule", resume: { runId: "r", prompt: "Again", at: Date.now() + 9e8 } });
  f.engine.repos.updateSession({ ...f.read(), updatedAt: "2020-01-01T00:00:00.000Z" });
  await f.engine.updateSettings({ archiveInactiveAfter: "7d" as never });
  (f.engine as unknown as { archiveInactiveSessions(): number }).archiveInactiveSessions();
  expect(f.read().state).toBe("active");
});

it.each(["completed", "failed"] as const)("does not archive a quiet thread whose %s turn nobody has seen", async (status) => {
  const f = await fixture();
  if (status === "failed") f.send.mockRejectedValueOnce(new Error("The folder is gone."));
  const { run } = await f.engine.sendMessage(message(f.session.id));
  await vi.waitFor(() => expect(f.engine.getRun(run.id)?.status).toBe(status));
  const quiet = () => f.engine.repos.updateSession({ ...f.read(), harnessState: "closed", updatedAt: "2020-01-01T00:00:00.000Z" });
  const archive = () => (f.engine as unknown as { archiveInactiveSessions(): number }).archiveInactiveSessions();
  await f.engine.updateSettings({ archiveInactiveAfter: "7d" as never });
  quiet();
  archive();
  expect(f.read().state).toBe("active");
  f.engine.triageSession(f.session.id, { kind: "viewed" });
  quiet();
  // Reading it counts as using it, so it goes a week after that.
  archive();
  expect(f.read().state).toBe("active");
  const later = vi.spyOn(Date, "now").mockReturnValue(Date.now() + 8 * 24 * 60 * 60_000);
  try { archive(); } finally { later.mockRestore(); }
  expect(f.read().state).toBe("archived");
});

it("keeps the earlier conversation for the next prompt when the agent refused this one", async () => {
  const f = await fixture();
  f.engine.repos.updateSession({ ...f.read(), carryOver: { brief: "The parser rejects trailing commas." } });
  f.send.mockRejectedValueOnce(new Error("This file type is not supported."));
  const refused = await f.engine.sendMessage(message(f.session.id));
  await vi.waitFor(() => expect(f.engine.getRun(refused.run.id)?.status).toBe("failed"));
  expect(f.read().carryOver?.brief).toContain("trailing commas");
  const taken = await f.engine.sendMessage(message(f.session.id, "Again"));
  await vi.waitFor(() => expect(f.engine.getRun(taken.run.id)?.completedAt).toBeTruthy());
  expect(String(f.send.mock.calls.at(-1)?.[1])).toContain("trailing commas");
  expect(f.read().carryOver).toBeUndefined();
});

it("does not wake a snoozed thread each time its running turn says something", async () => {
  const f = await fixture();
  const reply = deferred<{ stopReason?: string }>();
  f.send.mockReturnValue(reply.promise);
  await f.engine.sendMessage(message(f.session.id));
  f.engine.triageSession(f.session.id, { kind: "snooze", until: new Date(Date.now() + 3_600_000).toISOString() });
  f.internal.handleAcpReply({ sessionKey: KEY, text: "A part", done: true });
  expect(f.read().snoozedUntil).toBeTruthy();
  reply.resolve({ stopReason: "end_turn" });
});

it("keeps the connection and the running turn when a new Gateway connection fails", async () => {
  const f = await fixture();
  const before = f.internal.openclaw;
  vi.spyOn(OpenClawAdapter.prototype, "connect").mockRejectedValue(new Error("No OpenClaw Gateway"));
  const disconnect = vi.spyOn(OpenClawAdapter.prototype, "disconnect").mockResolvedValue();
  await expect(f.engine.connectGateway()).rejects.toThrow("No OpenClaw Gateway");
  expect(f.internal.openclaw).toBe(before);
  expect(disconnect).not.toHaveBeenCalled();
});

it("records a stopped turn as stopped when its agent goes down instead of confirming", async () => {
  const f = await fixture();
  const reply = deferred<{ stopReason?: string }>();
  f.send.mockReturnValue(reply.promise);
  const turn = await f.engine.sendMessage(message(f.session.id));
  f.cancel.mockImplementation(async () => { reply.reject(new Error("The agent stopped unexpectedly.")); await new Promise((resolve) => setTimeout(resolve, 20)); throw new Error("not confirmed"); });
  await f.engine.stopRun(turn.run.id).catch(() => undefined);
  expect(f.engine.getRun(turn.run.id)).toMatchObject({ status: "cancelled" });
  expect(f.engine.getRun(turn.run.id)?.error).toBeFalsy();
});

it("keeps a saved agent session that was only busy, and starts afresh if it still will not open", async () => {
  const f = await fixture("closed");
  vi.spyOn(f.internal, "harnessStartRefusal").mockReturnValue(undefined);
  const saved = { sessionId: "saved", harnessId: "grok", cwd: f.dir, launchSignature: "x" } as const;
  f.engine.repos.updateSession({ ...f.read(), directSession: saved });
  f.spawn.mockImplementation(async (input) => {
    if (input.resume) throw new Error("Session saved is already active in the CLI");
    return { sessionKey: KEY, usedSlashCommand: false, command: "fixture", directSession: { ...saved, sessionId: "fresh" } };
  });
  await expect(f.engine.sendMessage(message(f.session.id))).rejects.toThrow("saved agent session is kept");
  expect(f.read().directSession?.sessionId).toBe("saved");
  await f.engine.sendMessage(message(f.session.id, "Again"));
  expect(f.read().directSession?.sessionId).toBe("fresh");
});

it("gives a task no more permission than the thread whose agent created it", async () => {
  const f = await fixture();
  await f.engine.updateSettings({ defaultPermission: "approve-all" });
  await f.engine.setPermissionProfile(f.session.id, "strict");
  await f.engine.callAgentTaskTool(f.session.id, "create_task", { title: "Child", prompt: "Do it" });
  expect(f.engine.listSessions().find((item) => item.title === "Child")?.permissionProfile).toBe("strict");
  await f.engine.updateSettings({ defaultPermission: "default" });
  await f.engine.setPermissionProfile(f.session.id, "approve-all");
  await f.engine.callAgentTaskTool(f.session.id, "create_task", { title: "Second", prompt: "Do it" });
  expect(f.engine.listSessions().find((item) => item.title === "Second")?.permissionProfile).toBe("default");
});

it("records a stopped turn as stopped when its agent goes down after Stop has given up", async () => {
  const f = await fixture();
  const reply = deferred<{ stopReason?: string }>();
  f.send.mockReturnValue(reply.promise);
  const turn = await f.engine.sendMessage(message(f.session.id));
  f.cancel.mockRejectedValue(new Error("not confirmed"));
  await expect(f.engine.stopRun(turn.run.id)).rejects.toThrow("not confirmed");
  reply.reject(new Error("The agent stopped unexpectedly."));
  await vi.waitFor(() => expect(f.engine.getRun(turn.run.id)?.completedAt).toBeTruthy());
  expect(f.engine.getRun(turn.run.id)).toMatchObject({ status: "cancelled" });
  expect(f.engine.getRun(turn.run.id)?.error).toBeFalsy();
});

it("resumes the session a cleared conversation moved to, and never replays what was cleared", async () => {
  const f = await fixture();
  f.internal.bindAcpReplies();
  const saved = { sessionId: "before-clear", harnessId: "grok", cwd: f.dir, launchSignature: "x", configuration: { model: "m" } };
  f.engine.repos.updateSession({ ...f.read(), directSession: saved });
  await f.engine.sendMessage(message(f.session.id, "Cleared secret"));
  await vi.waitFor(() => expect(run(f.engine, f.session.id)?.completedAt).toBeTruthy());

  Object.assign(f.internal.direct, { sessionId: () => "after-clear" });
  await new Promise((resolve) => setTimeout(resolve, 5));
  (f.internal.direct as unknown as { emitter: { emit(name: string, payload: unknown): void } }).emitter.emit("activity", { type: "configuration", sessionKey: KEY });
  expect(f.read().directSession).toMatchObject({ ...saved, sessionId: "after-clear" });
  await new Promise((resolve) => setTimeout(resolve, 5));
  await f.engine.sendMessage(message(f.session.id, "Asked since"));
  await vi.waitFor(() => expect(run(f.engine, f.session.id)?.completedAt).toBeTruthy());

  // The process is gone, and the agent will not open the cleared session again.
  f.engine.repos.updateSession({ ...f.read(), openclawSessionKey: undefined, harnessState: "closed" });
  vi.spyOn(f.internal, "harnessStartRefusal").mockReturnValue(undefined);
  vi.spyOn(f.internal.direct, "reapplyConfiguration").mockResolvedValue({ model: "m" });
  f.spawn.mockImplementation(async (input) => {
    if (input.resume) throw new Error("No such session");
    return { sessionKey: KEY, usedSlashCommand: false, command: "fixture", directSession: { ...saved, sessionId: "fresh" } };
  });
  await f.engine.sendMessage(message(f.session.id, "Next"));
  await vi.waitFor(() => expect(f.send).toHaveBeenCalledTimes(3));
  expect(f.spawn.mock.calls[0]![0].resume?.sessionId).toBe("after-clear");
  const prompt = String(f.send.mock.calls[2]![1]);
  expect(prompt).toContain("Asked since");
  expect(prompt).not.toContain("Cleared secret");
});

it("keeps the saved session and its model when a new one needs a sign-in to take that model", async () => {
  const f = await fixture("closed");
  const saved = { sessionId: "saved", harnessId: "grok", cwd: f.dir, launchSignature: "x", configuration: { model: "m" } };
  f.engine.repos.updateSession({ ...f.read(), openclawSessionKey: undefined, directSession: saved });
  vi.spyOn(f.internal, "harnessStartRefusal").mockReturnValue(undefined);
  const reapply = vi.spyOn(f.internal.direct, "reapplyConfiguration").mockRejectedValueOnce(new AgentAuthRequiredError("Grok Build"));
  f.spawn.mockImplementation(async (input) => {
    if (input.resume) throw new Error("No such session");
    return { sessionKey: KEY, usedSlashCommand: false, command: "fixture", directSession: { ...saved, sessionId: "fresh", configuration: undefined } };
  });
  await f.engine.sendMessage(message(f.session.id)).catch(() => undefined);
  await vi.waitFor(() => expect(run(f.engine, f.session.id)).toMatchObject({ status: "failed", error: expect.stringContaining("Grok Build is not signed in") }));
  expect(f.send).not.toHaveBeenCalled();
  // The agent that could not take the model is not left running, and signing in leads back to the same choice.
  expect(f.close).toHaveBeenCalledWith(KEY);
  expect(f.read()).toMatchObject({ harnessState: "error", directSession: saved });
  expect(f.read().openclawSessionKey).toBeUndefined();
  reapply.mockResolvedValue({ model: "m" });
  await f.engine.sendMessage(message(f.session.id, "Again"));
  await vi.waitFor(() => expect(f.send).toHaveBeenCalledOnce());
  expect(reapply).toHaveBeenLastCalledWith(KEY, { model: "m" });
  expect(f.read().directSession).toMatchObject({ sessionId: "fresh", configuration: { model: "m" } });
});

it("announces what was sent before the turn, whoever sent it", async () => {
  const f = await fixture();
  const seen: string[] = [];
  f.engine.events.on("message", (item) => { if (item.role === "user") seen.push(item.content); });
  f.engine.events.on("run", () => { seen.push("run"); });
  await f.engine.sendMessage(message(f.session.id, "From the queue"));
  expect(seen.slice(0, 2)).toEqual(["From the queue", "run"]);
  expect(seen.filter((item) => item !== "run")).toHaveLength(1);
});

it("holds what was queued behind a message that was refused before its turn began", async () => {
  const f = await fixture();
  vi.spyOn(f.internal, "submitPromptHooks").mockImplementation(async () => {
    f.engine.updateFollowUps(f.session.id, { type: "add", prompt: { content: "Then this", attachments: [] } });
    throw new Error("Refused by a hook");
  });
  await expect(f.engine.sendMessage(message(f.session.id), "person")).rejects.toThrow("Refused by a hook");
  expect(f.engine.getFollowUps(f.session.id)).toMatchObject({ queue: [{ content: "Then this" }], held: "Paused because the message before it was not sent." });
  // What the queue does by itself once a turn has settled.
  await (f.engine as unknown as { followUps: { drain(id: string): Promise<void> } }).followUps.drain(f.session.id);
  expect(f.send).not.toHaveBeenCalled();
  expect(f.engine.listRuns(f.session.id)).toEqual([]);
});

it("saves the folder on a second try when the first runs out of time", async () => {
  const f = await fixture();
  const slow = "`git add` took longer than 30 seconds and was stopped.";
  const capture = vi.spyOn(filesystem, "captureCheckpoint").mockResolvedValueOnce({ ok: true, detail: "base" })
    .mockResolvedValueOnce({ ok: false, detail: slow }).mockResolvedValue({ ok: true, detail: "commit" });
  const { run: turn } = await f.engine.sendMessage(message(f.session.id));
  await vi.waitFor(() => expect(f.engine.getRun(turn.id)?.checkpointRef).toBeTruthy());
  expect(capture.mock.calls.at(-1)?.[2]?.timeout).toBeGreaterThan(30_000);
  expect(f.engine.listRunEvents(turn.id).some((event) => event.type === "snapshot")).toBe(false);
});

it("says why a turn has no snapshot when both tries fail, and not for a folder without Git", async () => {
  const f = await fixture();
  const capture = vi.spyOn(filesystem, "captureCheckpoint").mockResolvedValue({ ok: false, detail: "`git add` took longer than 2 minutes and was stopped." });
  const { run: turn } = await f.engine.sendMessage(message(f.session.id));
  await vi.waitFor(() => expect(f.engine.listRunEvents(turn.id).filter((event) => event.type === "snapshot").map((event) => event.message))
    .toEqual(["Snapshot failed: `git add` took longer than 2 minutes and was stopped."]));
  await expect(f.engine.turnDiff(turn.id)).rejects.toThrow("took longer than 2 minutes");
  expect(f.engine.getRun(turn.id)?.status).toBe("completed");
  capture.mockResolvedValue({ ok: false, detail: "Not a Git repository.", notRepository: true });
  const next = await f.engine.sendMessage(message(f.session.id));
  await vi.waitFor(() => expect(f.engine.getRun(next.run.id)?.status).toBe("completed"));
  await f.internal.checkpointPending.get(f.dir);
  expect(f.engine.listRunEvents(next.run.id).some((event) => event.type === "snapshot")).toBe(false);
});

it("announces that Git may have changed when a turn ends", async () => {
  const f = await fixture();
  const commands: Array<string | undefined> = [];
  f.engine.events.on("state", (payload?: { command?: string }) => commands.push(payload?.command));
  const { run: turn } = await f.engine.sendMessage(message(f.session.id));
  await vi.waitFor(() => expect(f.engine.getRun(turn.id)?.status).toBe("completed"));
  expect(commands.filter((command) => command === "git-updated")).toHaveLength(1);
});

it("closes an idle agent when its conversation is archived, keeping what resumes it", async () => {
  const f = await fixture("waiting");
  const directSession = { sessionId: "native", harnessId: "grok" as const, cwd: f.dir, launchSignature: "x" };
  f.engine.repos.updateSession({ ...f.read(), directSession });
  f.engine.archiveSession(f.session.id);
  await vi.waitFor(() => expect(f.close).toHaveBeenCalledExactlyOnceWith(KEY));
  expect(f.read()).toMatchObject({ state: "archived", harnessState: "closed", directSession });
  await f.engine.restoreSession(f.session.id);
  vi.spyOn(f.internal.direct, "isRunning").mockReturnValue(false);
  vi.spyOn(f.internal, "harnessStartRefusal").mockReturnValue(undefined);
  f.spawn.mockResolvedValue({ sessionKey: KEY, usedSlashCommand: false, command: "fixture", directSession });
  await f.engine.sendMessage(message(f.session.id));
  expect(f.spawn).toHaveBeenCalledWith(expect.objectContaining({ resume: directSession }));
});

it.each(["a turn", "an approval", "background work", "a queued message"])("leaves the agent of an archived conversation running during %s", async (work) => {
  const f = await fixture("waiting");
  const at = new Date().toISOString();
  const active = (status: Run["status"]) => f.engine.repos.insertRun({ id: "live", projectId: f.project.id, sessionId: f.session.id, agentId: "grok", prompt: "Work", status, createdAt: at, updatedAt: at });
  if (work === "a turn") active("running");
  if (work === "an approval") active("approval_required");
  if (work === "background work") vi.spyOn(f.internal.direct, "working").mockReturnValue(true);
  if (work === "a queued message") f.engine.updateFollowUps(f.session.id, { type: "add", prompt: { content: "Later", attachments: [] } });
  f.engine.archiveSession(f.session.id);
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(f.close).not.toHaveBeenCalled();
  expect(f.read()).toMatchObject({ state: "archived", harnessState: "waiting" });
});

it("returns an agent to the mode it had before a plan turn, chosen or not, even after another setting changed", async () => {
  const f = await fixture();
  const mode = { id: "work-mode", category: "mode", name: "Mode", currentValue: "ask",
    choices: [{ value: "ask", name: "Ask" }, { value: "code", name: "Code" }, { value: "review", name: "Review" }, { value: "plan", name: "Plan" }] };
  const effort = { id: "effort", category: "thought_level", name: "Effort", currentValue: "low", choices: [{ value: "low", name: "Low" }, { value: "high", name: "High" }] };
  const reported = { configOptions: [mode, effort] };
  vi.spyOn(f.internal.direct, "capabilities").mockReturnValue(reported as never);
  vi.spyOn(f.internal.direct, "statusAcp").mockResolvedValue({ text: "state: idle", parsed: { state: "idle", reported } } as never);
  vi.spyOn(f.internal.direct, "setConfig").mockImplementation(async (_key, id, value) => { reported.configOptions.find((item) => item.id === id)!.currentValue = String(value); });
  const turn = async (turnMode: "plan" | "act") => {
    await f.engine.setSessionTurnMode(f.session.id, turnMode);
    const { run: { id } } = await f.engine.sendMessage(message(f.session.id));
    await vi.waitFor(() => expect(f.engine.getRun(id)?.status).toBe("completed"));
    return mode.currentValue;
  };
  // The mode it started in, never picked.
  expect(await turn("plan")).toBe("plan");
  expect(await turn("act")).toBe("ask");

  f.engine.repos.updateSession({ ...f.read(), directSession: { sessionId: "native", harnessId: "grok", cwd: f.dir, launchSignature: "fixture" } });
  await f.engine.setHarnessConfig(f.session.id, "work-mode", "review");
  expect(await turn("plan")).toBe("plan");
  await f.engine.setHarnessConfig(f.session.id, "effort", "high");
  expect(f.read().directSession?.configuration).toEqual({ "work-mode": "review", effort: "high" });
  expect(await turn("act")).toBe("review");

  // Left in plan by an earlier run of Capsule, only the saved choice is known.
  mode.currentValue = "plan";
  expect(await turn("act")).toBe("review");
});

it("saves a reply typed into a notification before anything is sent, ahead of a queue a stopped turn left, and holds one typed on a locked computer", async () => {
  const f = await fixture();
  const queue = () => { const { queue: items, held } = f.engine.getFollowUps(f.session.id); return [items.map((item) => item.content), held]; };
  f.engine.replyFromNotification(f.session.id, "Now the docs", false);
  expect(queue()).toEqual([["Now the docs"], undefined]);
  f.engine["followUps"].hold(f.session.id, "Paused after the turn was stopped.");
  f.engine.replyFromNotification(f.session.id, "Try again first", false);
  expect(queue()).toEqual([["Try again first", "Now the docs"], undefined]);
  expect(f.engine.replyFromNotification(f.session.id, "Delete it all", true)).toBe(true);
  await f.engine["followUps"].drain(f.session.id);
  expect(queue()).toEqual([["Try again first", "Now the docs", "Delete it all"], expect.stringContaining("locked")]);
  // Neither the next reply nor a message from the window sends what nobody has seen.
  expect(f.engine.replyFromNotification(f.session.id, "And tests", false)).toBe(true);
  f.engine["followUps"].releaseForPerson(f.session.id);
  await f.engine["followUps"].drain(f.session.id);
  expect(queue()).toEqual([["Try again first", "Now the docs", "Delete it all", "And tests"], expect.stringContaining("locked")]);
  expect(f.send).not.toHaveBeenCalled();
});
