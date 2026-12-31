import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { DirectAcpHost, DirectAcpSession } from "@capsule/acp";
import type { ReplyProgress, Run, RunEvent, Session } from "@capsule/shared";
import { CapsuleEngine } from "./engine.js";

const disposals: Array<() => Promise<void>> = [];
afterEach(async () => {
  for (const dispose of disposals.splice(0)) await dispose();
  vi.restoreAllMocks();
});

/** Exercise the real protocol → session → host → persisted reply path, without a CLI. */
async function fixture() {
  const directory = mkdtempSync(path.join(tmpdir(), "capsule-direct-replies-"));
  const engine = new CapsuleEngine({ databasePath: path.join(directory, "state.sqlite"), userDataDir: directory, autoConnect: false });
  disposals.push(async () => { await engine.stop(); rmSync(directory, { recursive: true, force: true }); });
  await engine.start();
  const project = engine.createProject({ name: "Reply boundaries", workingDirectory: directory });
  const thread = await engine.createSession({ projectId: project.id, mode: "chat" });
  const internal = engine as unknown as {
    usingMock: boolean;
    direct: DirectAcpHost;
    repos: { updateSession(session: Session): void; insertRun(run: Run): void };
    bindAcpReplies(): void;
    handleRuntimeEvent(session: Session, run: Run, event: RunEvent, stop: () => void): Promise<void>;
  };
  const key = "direct:acp:grok:reply-boundaries";
  thread.openclawSessionKey = key;
  internal.repos.updateSession(thread);
  const createdAt = new Date().toISOString();
  const run: Run = { id: "reply-run", projectId: project.id, sessionId: thread.id, agentId: "grok", prompt: "Review files", status: "running", createdAt, updatedAt: createdAt };
  internal.repos.insertRun(run);
  internal.usingMock = false;
  internal.bindAcpReplies();

  const session = new DirectAcpSession({ command: "unused-fixture", args: [] });
  const permissionResponses = vi.spyOn(session as unknown as { respond(id: number | string, result: unknown): void }, "respond");
  const protocol = session as unknown as {
    acpSessionId: string;
    handle(message: { jsonrpc: "2.0"; id?: number; method: string; params: unknown }): void;
  };
  protocol.acpSessionId = "fixture";
  const host = internal.direct as unknown as {
    sessions: Map<string, DirectAcpSession>;
    wire(key: string, session: DirectAcpSession): void;
  };
  host.wire(key, session);
  host.sessions.set(key, session);
  let resolve!: (result: { stopReason?: string }) => void;
  let reject!: (error: Error) => void;
  // The agent's answer to the prompt, not the prompt itself: the session only hears an agent whose turn it began.
  vi.spyOn(session as unknown as { request(): Promise<{ stopReason?: string }> }, "request").mockImplementation(() => new Promise((yes, no) => { resolve = yes; reject = no; }));
  const sending = internal.direct.send(key, "Review files");
  // Keep same-tick fixture messages ordered when reloading a keyset history page.
  let timestamp = Date.now();
  vi.spyOn(Date, "now").mockImplementation(() => ++timestamp);
  const update = (sessionUpdate: string, fields: Record<string, unknown>, sessionId = "fixture") => {
    protocol.handle({ jsonrpc: "2.0", method: "session/update", params: { sessionId, update: { sessionUpdate, ...fields } } });
  };
  const text = (value: string) => update("agent_message_chunk", { content: { type: "text", text: value } });
  const permission = (sessionId = "fixture", toolCall: Record<string, unknown> = { title: "Write file" }) => protocol.handle({
    jsonrpc: "2.0", id: 99, method: "session/request_permission", params: {
      sessionId, toolCall,
      options: [{ kind: "allow_once", optionId: "once" }, { kind: "reject_once", optionId: "deny" }],
    },
  });
  const messages = () => engine.listMessages(thread.id).map((message) => message.content);
  /** Marks the turn as one that reached the agent, as sending it does. */
  const reached = () => engine.repos.updateRun({ ...run, contractId: "fixture" });
  return { reached, engine, internal, thread, run, update, text, permission, permissionResponses, messages, sending, resolve, reject, directory };
}

it("keeps progress separate from the final reply while preserving token and code chunks", async () => {
  const f = await fixture();
  let boundaryCount = 0;
  f.internal.direct.onAcpReply((reply) => { if (reply.done) boundaryCount++; });
  f.text("Checking ");
  f.text("files.");
  f.update("tool_call", { toolCallId: "read", title: "Read files" }, "other-session");
  expect(f.messages()).toEqual([]);
  f.update("tool_call", { toolCallId: "read", title: "Read files" });
  expect(f.messages()).toEqual(["Checking files."]);
  expect(f.engine.getRun(f.run.id)?.status).toBe("running");
  f.update("tool_call", { toolCallId: "second-read", title: "Read another file" });
  expect(f.messages()).toEqual(["Checking files."]);
  expect(boundaryCount).toBe(1);

  f.text("The files are loaded.");
  f.update("agent_thought_chunk", { content: { type: "text", text: "Private reasoning" } });
  expect(f.messages()).toEqual(["Checking files.", "The files are loaded."]);
  for (let index = 0; index < 100; index++) {
    f.update("agent_thought_chunk", { content: { type: "text", text: "More reasoning" } });
  }
  expect(boundaryCount).toBe(2);
  f.text("Final answer.\n\n```ts\nconst va");
  // Background tool telemetry must not split a word or code block in the answer.
  f.update("tool_call_update", { toolCallId: "read", status: "completed" });
  f.update("usage_update", { used: 10, size: 100 });
  f.text("lue = 1;\n```");
  f.resolve({ stopReason: "end_turn" });
  await f.sending;
  const expected = ["Checking files.", "The files are loaded.", "Final answer.\n\n```ts\nconst value = 1;\n```"];
  expect(f.messages()).toEqual(expected);
  expect(f.engine.getRun(f.run.id)?.result).toBe(expected.join("\n\n"));
  await f.internal.handleRuntimeEvent(f.thread, f.run, {
    id: "end", runId: f.run.id, type: "lifecycle", message: "Completed", timestamp: new Date().toISOString(), data: { status: "completed" },
  }, () => {});
  expect(f.engine.getRun(f.run.id)?.result).toBe(expected.join("\n\n"));
  expect(f.engine.listMessagePage(f.thread.id).messages.map((message) => message.content)).toEqual(expected);
});

it("shows a message while it is being written, without saving it before it is finished", async () => {
  const f = await fixture();
  const progress: ReplyProgress[] = [];
  f.engine.events.on("reply", (value: ReplyProgress) => progress.push(value));
  f.text("The first part");
  await vi.waitFor(() => expect(progress).toEqual([{ sessionId: f.thread.id, runId: f.run.id, text: "The first part" }]));
  for (const word of [" and", " then", " the", " rest"]) f.text(word);
  await vi.waitFor(() => expect(progress).toHaveLength(2));
  // Many pieces, one report, and nothing in the conversation yet.
  expect(progress[1]!.text).toBe("The first part and then the rest");
  expect(f.messages()).toEqual([]);
  f.text(" done.");
  f.resolve({ stopReason: "end_turn" });
  await f.sending;
  expect(f.messages()).toEqual(["The first part and then the rest done."]);
  // A report still due when the message was saved would bring a finished message back as an unfinished one.
  await new Promise((resolve) => setTimeout(resolve, 200));
  expect(progress).toHaveLength(2);
});

it("flushes an interrupted final segment without duplicating earlier progress", async () => {
  const f = await fixture();
  f.text("Checking files.");
  f.update("tool_call", { toolCallId: "read", title: "Read files" });
  f.text("Partial answer");
  f.reject(new Error("Disconnected"));
  await expect(f.sending).rejects.toThrow("Disconnected");
  expect(f.messages()).toEqual(["Checking files.", "Partial answer"]);
  expect(f.engine.getRun(f.run.id)?.result).toBe("Checking files.\n\nPartial answer");
});

it.each(["unknown command", "failed to spawn", "No API key found", "ACP status:"])("keeps diagnostic prose containing %s without ending the direct turn", async (diagnostic) => {
  const f = await fixture();
  const progress = `The log says ${diagnostic}. I will inspect the configuration.`;
  f.text(progress);
  f.update("tool_call", { toolCallId: "inspect", title: "Inspect configuration" });
  expect(f.engine.getRun(f.run.id)).toMatchObject({ status: "running" });
  expect(f.engine.getRun(f.run.id)?.completedAt).toBeFalsy();
  f.text("Fixed the configuration.");
  f.resolve({ stopReason: "end_turn" });
  await f.sending;
  await f.internal.handleRuntimeEvent(f.thread, f.run, {
    id: "end", runId: f.run.id, type: "lifecycle", message: "Completed", timestamp: new Date().toISOString(), data: { status: "completed" },
  }, () => {});
  expect(f.messages()).toEqual([progress, "Fixed the configuration."]);
  expect(f.engine.getRun(f.run.id)).toMatchObject({ status: "completed", result: `${progress}\n\nFixed the configuration.` });
});

it("uses message IDs to separate replies without splitting token chunks around tools", async () => {
  const f = await fixture();
  const chunk = (messageId: string, text: string, sessionId?: string) => f.update("agent_message_chunk", {
    messageId, content: { type: "text", text },
  }, sessionId);
  chunk("progress", "Checking ");
  chunk("unrelated", "Wrong session", "another-session");
  chunk("progress", "files.");
  expect(f.messages()).toEqual([]);
  chunk("answer", "```ts\nconst va");
  expect(f.messages()).toEqual(["Checking files."]);
  f.update("tool_call", { toolCallId: "background", title: "Background operation" });
  f.update("tool_call_update", { toolCallId: "background", status: "completed" });
  chunk("answer", "lue = 1;\n```");
  // An empty first chunk can still announce a distinct message.
  chunk("summary", "");
  chunk("summary", "Done.");
  f.resolve({ stopReason: "end_turn" });
  await f.sending;
  const expected = ["Checking files.", "```ts\nconst value = 1;\n```", "Done."];
  expect(f.messages()).toEqual(expected);
  expect(f.engine.getRun(f.run.id)?.result).toBe(expected.join("\n\n"));
});

it("retains a genuine one-character answer instead of treating it as UI noise", async () => {
  const f = await fixture();
  f.text("0");
  f.resolve({ stopReason: "end_turn" });
  await f.sending;
  expect(f.messages()).toEqual(["0"]);
});

it("ends the progress message before an approval without completing the turn", async () => {
  const f = await fixture();
  f.text("The file needs permission.");
  f.permission("other-session");
  expect(f.messages()).toEqual([]);
  expect(f.engine.listApprovals("pending")).toEqual([]);
  f.permission();
  expect(f.messages()).toEqual(["The file needs permission."]);
  expect(f.engine.getRun(f.run.id)?.status).toBe("approval_required");
  const approval = f.engine.listApprovals("pending")[0]!;
  await f.engine.resolveApproval(approval.id, "approved_once");
  expect(f.engine.listRunEvents(f.run.id).filter((event) => event.type === "approval.resolved").map((event) => [event.message, event.data?.decision]))
    .toEqual([["Allowed: Write file", "approved_once"]]);
  f.text("The file is updated.");
  f.resolve({ stopReason: "end_turn" });
  await f.sending;
  expect(f.messages()).toEqual(["The file needs permission.", "The file is updated."]);
});

it("keeps a stretch of reasoning as one event, ended by the next tool, and never as a message", async () => {
  const f = await fixture();
  f.update("agent_thought_chunk", { content: { type: "text", text: "Check the " } });
  f.update("agent_thought_chunk", { content: { type: "text", text: "parser first." } });
  f.update("tool_call", { toolCallId: "read", title: "Read parser" });
  f.update("agent_thought_chunk", { content: { type: "text", text: "Now the tests." } });
  f.text("Done.");
  f.resolve({ stopReason: "end_turn" });
  await f.sending;
  const kinds = f.engine.listRunEvents(f.run.id).filter((event) => event.type === "thinking" || event.type === "tool").map((event) => [event.type, event.type === "thinking" ? event.message : event.data?.toolCallId]);
  expect(kinds).toEqual([["thinking", "Check the parser first."], ["tool", "read"], ["thinking", "Now the tests."]]);
  expect(f.messages()).toEqual(["Done."]);
});

it("answers a request the approval preset covers without asking, and asks for the rest", async () => {
  const f = await fixture();
  f.permission("fixture", { title: "Edit notes", kind: "edit", locations: [{ path: path.join(f.directory, "notes.md") }] });
  expect(f.permissionResponses.mock.calls).toEqual([[99, { outcome: { outcome: "selected", optionId: "once" } }]]);
  expect(f.engine.listApprovals("pending")).toEqual([]);
  expect(f.engine.listRunEvents(f.run.id).some((event) => event.type === "approval.auto" && event.message === "Allowed under Auto: Edit notes")).toBe(true);
  f.permission("fixture", { title: "Run tests", kind: "execute" });
  expect(f.engine.listApprovals("pending")).toHaveLength(1);
});

it("reads the project's other folders without asking, but not through a link that leaves them or hides a secret", async () => {
  const f = await fixture();
  const extra = mkdtempSync(path.join(tmpdir(), "capsule-extra-")), away = mkdtempSync(path.join(tmpdir(), "capsule-away-"));
  disposals.push(async () => { for (const folder of [extra, away]) rmSync(folder, { recursive: true, force: true }); });
  f.engine.updateProject(f.engine.getRun(f.run.id)!.projectId, { extraFolders: [extra] });
  symlinkSync(away, path.join(extra, "away"));
  writeFileSync(path.join(extra, ".env"), "TOKEN=x");
  symlinkSync(path.join(extra, ".env"), path.join(extra, "harmless.md"));
  const read = (file: string) => { f.permission("fixture", { title: "Read notes", kind: "read", locations: [{ path: file }] }); return f.engine.listApprovals("pending").length; };
  expect([read(path.join(extra, "notes.md")), read(path.join(extra, "away", "notes.md")), read(path.join(extra, "harmless.md"))]).toEqual([0, 1, 2]);
});

it("runs an everyday command under Auto without asking, and asks about a risky one or one it only describes", async () => {
  const f = await fixture();
  f.permission("fixture", { title: "Run the tests", kind: "execute", rawInput: { command: "pnpm test" } });
  expect(f.engine.listApprovals("pending")).toEqual([]);
  f.permission("fixture", { title: "Publish", kind: "execute", rawInput: { command: "git push origin main" } });
  f.permission("fixture", { title: "ls", kind: "execute" });
  // The folder's Git settings are read before a command with Git in it is answered.
  await vi.waitFor(() => expect(f.engine.listApprovals("pending")).toHaveLength(2));
  expect(f.engine.listApprovals("pending").map((item) => item.action).sort()).toEqual(["Publish", "ls"]);
  expect(f.permissionResponses).toHaveBeenCalledTimes(1);
});

it("asks for every request under Ask and none under Full", async () => {
  const f = await fixture();
  await f.engine.setPermissionProfile(f.thread.id, "strict");
  f.permission("fixture", { title: "Edit notes", kind: "edit", locations: [{ path: path.join(f.directory, "notes.md") }] });
  expect(f.engine.listApprovals("pending")).toHaveLength(1);
  await f.engine.resolveApproval(f.engine.listApprovals("pending")[0]!.id, "denied");
  await f.engine.setPermissionProfile(f.thread.id, "approve-all");
  f.permission("fixture", { title: "Run tests", kind: "execute" });
  expect(f.engine.listApprovals("pending")).toEqual([]);
  expect(f.permissionResponses.mock.calls.at(-1)).toEqual([99, { outcome: { outcome: "selected", optionId: "once" } }]);
});

it.each(["stop", "output-limit", "completion"])("cancels pending permission outcomes on %s, without selecting denial", async (ending) => {
  const f = await fixture();
  f.permission();
  const approval = f.engine.listApprovals("pending")[0]!;
  const cancel = vi.spyOn(f.internal.direct, "cancelAcp").mockResolvedValue();
  if (ending === "stop") await f.engine.stopRun(f.run.id);
  else if (ending === "output-limit") f.text("x".repeat(1024 * 1024 + 1));
  else await f.internal.handleRuntimeEvent(f.thread, f.run, {
    id: "end", runId: f.run.id, type: "lifecycle", message: "Completed", timestamp: new Date().toISOString(), data: { status: "completed" },
  }, () => {});
  expect(f.permissionResponses.mock.calls).toEqual([[99, { outcome: { outcome: "cancelled" } }]]);
  expect(f.engine.listApprovals("cancelled").map((item) => item.id)).toEqual([approval.id]);
  await expect(f.engine.resolveApproval(approval.id, "approved_once")).rejects.toThrow("no longer waiting");
  expect(f.permissionResponses).toHaveBeenCalledOnce();
  if (ending !== "completion") expect(cancel).toHaveBeenCalledOnce();
  if (ending === "output-limit") expect(f.engine.getRun(f.run.id)).toMatchObject({ status: "failed", error: expect.stringContaining("Cancellation was requested") });
  f.resolve({ stopReason: "end_turn" });
  await f.sending;
});

/** Fails the next `times` writes of one kind the way SQLite does when the disk has no room. */
function failWrites(target: object, method: string, times = 1) {
  const full = Object.assign(new Error("database or disk is full"), { code: "SQLITE_FULL" });
  const spy = vi.spyOn(target as Record<string, (...args: unknown[]) => unknown>, method);
  for (let index = 0; index < times; index++) spy.mockImplementationOnce(() => { throw full; });
  return spy;
}

it("keeps a reply the disk had no room for, leaves the agent alone and saves it on the next try", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  try {
    const f = await fixture();
    failWrites(f.internal.repos, "insertMessage");
    f.text("Checking files.");
    expect(() => f.update("tool_call", { toolCallId: "read", title: "Read files" })).not.toThrow();
    expect(f.messages()).toEqual([]);
    f.text("Final ");
    await vi.advanceTimersByTimeAsync(1000);
    expect(f.messages()).toEqual(["Checking files."]);
    f.text("answer.");
    f.resolve({ stopReason: "end_turn" });
    await f.sending;
    expect(f.messages()).toEqual(["Checking files.", "Final answer."]);
    expect(f.engine.getRun(f.run.id)?.result).toBe("Checking files.\n\nFinal answer.");
  } finally { vi.useRealTimers(); }
});

it("ends a turn it cannot save, says why, and records the real ending once it can", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  try {
    const f = await fixture();
    const seen: Array<[string, string | undefined]> = [];
    f.engine.events.on("run", (run: Run) => { seen.push([run.status, run.error]); });
    const ending = f.engine as unknown as { endDirectTurn(session: Session, run: Run, event: RunEvent): Promise<void> };
    f.text("The answer.");
    f.resolve({ stopReason: "end_turn" });
    await f.sending;
    failWrites(f.internal.repos, "updateRun", 2);
    await ending.endDirectTurn(f.thread, f.run, {
      id: "end", runId: f.run.id, type: "lifecycle", message: "", timestamp: new Date().toISOString(), data: { status: "completed" },
    });
    expect(seen.at(-1)).toEqual(["failed", "Capsule could not save: the disk is full."]);
    expect(f.engine.getRun(f.run.id)).toMatchObject({ status: "failed", error: "Capsule could not save: the disk is full." });
    await vi.advanceTimersByTimeAsync(10_000);
    expect(f.engine.getRun(f.run.id)).toMatchObject({ status: "completed", result: "The answer." });
    expect(f.engine.getRun(f.run.id)?.error).toBeFalsy();
    expect(f.messages()).toEqual(["The answer."]);
  } finally { vi.useRealTimers(); }
});

it("adds no empty message when all that was said before Capsule stopped was a code", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const f = await fixture();
  f.text("\ue200genui\ue202{\"list_auto");
  await vi.advanceTimersByTimeAsync(1000);
  vi.useRealTimers();
  const copy = path.join(f.directory, "after-crash.sqlite");
  (f.engine as unknown as { db: { sqlite: { exec(sql: string): void } } }).db.sqlite.exec(`VACUUM INTO '${copy}'`);
  const reopened = new CapsuleEngine({ databasePath: copy, userDataDir: path.join(f.directory, "second"), autoConnect: false });
  await reopened.start();
  try {
    expect(reopened.listMessages(f.thread.id).map((message) => message.content)).toEqual([]);
    expect(reopened.getRun(f.run.id)).toMatchObject({ status: "cancelled" });
  } finally { await reopened.stop(); }
  f.resolve({ stopReason: "end_turn" });
  await f.sending;
});

it("keeps what a direct agent had said when Capsule stops without warning, exactly once", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const f = await fixture();
  f.text("Checking files.");
  f.update("tool_call", { toolCallId: "read", title: "Read files" });
  f.text("Half an ans");
  await vi.advanceTimersByTimeAsync(1000);
  vi.useRealTimers();
  // A second engine on a copy of the file as it stands: the first never got to stop.
  const copy = path.join(f.directory, "after-crash.sqlite");
  (f.engine as unknown as { db: { sqlite: { exec(sql: string): void } } }).db.sqlite.exec(`VACUUM INTO '${copy}'`);
  const reopened = new CapsuleEngine({ databasePath: copy, userDataDir: path.join(f.directory, "second"), autoConnect: false });
  await reopened.start();
  try {
    const said = () => reopened.listMessages(f.thread.id).map((message) => message.content);
    expect(said()).toEqual(["Checking files.", "Half an ans"]);
    expect(reopened.getRun(f.run.id)).toMatchObject({ status: "cancelled", result: "Checking files.\n\nHalf an ans" });
  } finally { await reopened.stop(); }
  // The turn that did carry on: the whole message replaces the piece.
  f.text("wer.");
  f.resolve({ stopReason: "end_turn" });
  await f.sending;
  expect(f.messages()).toEqual(["Checking files.", "Half an answer."]);
  expect(f.engine.getRun(f.run.id)?.result).toBe("Checking files.\n\nHalf an answer.");
});

it("shows a message sent into the turn, and queues it again when the turn stops before it is read", async () => {
  const f = await fixture();
  const host = f.internal.direct as unknown as { sessions: Map<string, DirectAcpSession & { steer?: (text: string) => Promise<void> }>; emitter: { emit(name: string, payload: unknown): void } };
  const session = host.sessions.get(f.thread.openclawSessionKey!)!;
  f.internal.repos.updateSession({ ...f.engine.listSessions().find((item) => item.id === f.thread.id)!, harnessId: "grok", harnessState: "running" });
  await expect(f.engine.steerHarness(f.thread.id, "Also the tests")).rejects.toThrow("cannot take a message during its turn");
  expect(f.messages()).toEqual([]);
  const taken: string[] = [];
  vi.spyOn(session, "running", "get").mockReturnValue(true);
  session.steer = async (text) => { taken.push(text); };
  await f.engine.steerHarness(f.thread.id, "Also the tests");
  await f.engine.steerHarness(f.thread.id, "And the docs");
  expect([taken, f.messages()]).toEqual([["Also the tests", "And the docs"], ["Also the tests", "And the docs"]]);
  host.emitter.emit("activity", { type: "unread", sessionKey: f.thread.openclawSessionKey, texts: ["And the docs"] });
  expect(f.messages()).toEqual(["Also the tests"]);
  expect(f.engine.getFollowUps(f.thread.id)).toMatchObject({ queue: [{ content: "And the docs" }], held: expect.stringContaining("stopped") });
  f.resolve({ stopReason: "cancelled" }); await f.sending;
});

it("puts a message the agent never read back in the queue after a restart, and leaves one it read", async () => {
  const f = await fixture();
  const host = f.internal.direct as unknown as { sessions: Map<string, DirectAcpSession & { steer?: (text: string) => Promise<void> }> };
  const session = host.sessions.get(f.thread.openclawSessionKey!)!;
  f.internal.repos.updateSession({ ...f.engine.listSessions().find((item) => item.id === f.thread.id)!, harnessId: "grok", harnessState: "running" });
  vi.spyOn(session, "running", "get").mockReturnValue(true);
  const waiting: string[] = [];
  const report = () => (session as unknown as { emitter: { emit(name: string, payload: unknown): void } }).emitter.emit("steers", { unread: [...waiting] });
  session.steer = async (text) => { waiting.push(text); report(); };
  await f.engine.steerHarness(f.thread.id, "Also the tests");
  await f.engine.steerHarness(f.thread.id, "Leave the migrations alone");
  waiting.shift(); report();
  const reopen = async (name: string) => {
    const copy = path.join(f.directory, `${name}.sqlite`);
    (f.engine as unknown as { db: { sqlite: { exec(sql: string): void } } }).db.sqlite.exec(`VACUUM INTO '${copy}'`);
    const engine = new CapsuleEngine({ databasePath: copy, userDataDir: path.join(f.directory, name), autoConnect: false });
    await engine.start();
    const state = { said: engine.listMessages(f.thread.id).map((message) => message.content), ...engine.getFollowUps(f.thread.id) };
    await engine.stop();
    return state;
  };
  expect(await reopen("mid-turn")).toMatchObject({ said: ["Also the tests"], queue: [{ content: "Leave the migrations alone" }], held: expect.stringContaining("quit") });
  // Once the turn has read everything there is nothing to give back.
  waiting.shift(); report();
  expect(await reopen("all-read")).toMatchObject({ said: ["Also the tests", "Leave the migrations alone"], queue: [] });
  f.resolve({ stopReason: "end_turn" }); await f.sending;
});

it("keeps a message that says the same as an earlier one in its turn", async () => {
  const f = await fixture();
  f.text("All tests pass.");
  f.update("tool_call", { toolCallId: "edit", title: "Edit a file" });
  f.text("All tests pass.");
  f.resolve({ stopReason: "end_turn" });
  await f.sending;
  expect(f.messages()).toEqual(["All tests pass.", "All tests pass."]);
});

it("never shows or saves a code meant for the agent's own app", async () => {
  const f = await fixture();
  const progress: ReplyProgress[] = [];
  f.engine.events.on("reply", (event: ReplyProgress) => progress.push(event));
  f.text("Rain is likely.\ue200cite\ue202turn0sea");
  await vi.waitFor(() => expect(progress.at(-1)?.text).toBe("Rain is likely."));
  f.text("rch1\ue201 Take a coat.\n::browser-complete{title=\"Opened the forecast\"}");
  f.resolve({ stopReason: "end_turn" });
  await f.sending;
  await vi.waitFor(() => expect(f.messages()).toEqual(["Rain is likely. Take a coat.\nOpened the forecast"]));
  expect(f.engine.getRun(f.run.id)?.result ?? "").not.toMatch(/[\ue200-\ue202]|::/u);
});

/** A task the agent put in the background, reported as Kimi Code reports one: its input comes in an update, and its result does not repeat it. */
function delegate(f: Awaited<ReturnType<typeof fixture>>, id: string, description: string, status = "completed") {
  f.update("tool_call", { toolCallId: id, title: "Agent", status: "pending" });
  f.update("tool_call_update", { toolCallId: id, status: "in_progress", rawInput: { description, prompt: "Private", subagent_type: "coder", run_in_background: true } });
  f.update("tool_call_update", { toolCallId: id, status });
}

it("says work an agent put in the background may have stopped, without claiming it had not finished, and tells the agent", async () => {
  const f = await fixture();
  f.reached();
  delegate(f, "one", "Review the parser");
  // It never started, so nothing was lost.
  delegate(f, "two", "Audit the lockfile", "failed");
  f.resolve({ stopReason: "end_turn" }); await f.sending;
  expect(f.internal.direct.working(f.thread.openclawSessionKey!)).toBe(true);
  const notices = () => f.engine.listRunEvents(f.run.id).filter((event) => event.type === "notice").map((event) => event.message);
  expect(notices()).toEqual([]);
  const host = f.internal.direct as unknown as { sessions: Map<string, DirectAcpSession> };
  const session = host.sessions.get(f.thread.openclawSessionKey!)!;
  (session as unknown as { emitter: { emit(name: string, payload: unknown): void } }).emitter.emit("exit", { code: 0, stderr: "" });
  expect(notices()).toEqual(["Work put in the background may have been cut off when the agent closed. The agent had not said whether it finished: Review the parser"]);
  const { backgroundWork } = f.engine as unknown as { backgroundWork: { brief(id: string): { text: string } | undefined } };
  expect(backgroundWork.brief(f.thread.id)?.text).toBe("[Note from Capsule: this work you put in the background may have stopped before it finished, because your process ended: Review the parser. Check what it left before you start it again.]\n\n");
});

it.each(["reports on it", "is stopped"])("says nothing of background work once the agent %s", async (how) => {
  const f = await fixture();
  f.reached();
  delegate(f, "one", "Review the parser");
  f.resolve({ stopReason: "end_turn" }); await f.sending;
  const host = f.internal.direct as unknown as { sessions: Map<string, DirectAcpSession> };
  const key = f.thread.openclawSessionKey!, session = host.sessions.get(key)!;
  const { emitter } = session as unknown as { emitter: { emit(name: string, payload: unknown): void } };
  if (how === "is stopped") await f.internal.direct.cancelAcp(key);
  else emitter.emit("wake", { finished: Promise.resolve({ stopReason: "end_turn" }) });
  emitter.emit("exit", { code: 0, stderr: "" });
  expect(f.engine.listRunEvents(f.run.id).filter((event) => event.type === "notice")).toEqual([]);
});
