import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { expect, it, vi } from "vitest";
import { DirectClaudeSession } from "@capsule/claude";
import { DirectCodexSession } from "@capsule/codex";
import * as harness from "@capsule/harness";
import { PRESET_HARNESSES } from "@capsule/shared";
import { agentDirectory, engineIn, useScriptedAgent } from "./test-fixture.js";

it.each(["normal", "approval"])("carries %s native Claude turns and configured settings through a database reopen", async (scenario) => {
  const directory = agentDirectory("capsule-claude-flow-");
  useScriptedAgent("claude", scenario);
  const open = () => engineIn(directory, { autoConnect: true });
  let engine = open();
  await engine.start();
  const project = engine.createProject({ name: "Native session fixture", workingDirectory: directory });
  const sessions = engine.listSessions();
  const discovered = await engine.discoverHarness(project.id, "claude");
  expect(discovered.models?.availableModels.map((row) => row.modelId)).toEqual(["one", "two"]);
  expect(engine.listSessions()).toEqual(sessions);
  const { session } = await engine.spawnHarness({ projectId: project.id, harnessId: "claude", model: "one" });
  expect(session.openclawSessionKey).toMatch(/^direct:claude:claude:/);
  // Under Ask every command waits for the person; Auto runs an everyday one like this.
  if (scenario === "approval") await engine.setPermissionProfile(session.id, "strict");
  await engine.setHarnessConfig(session.id, "effort", "high");
  await engine.setHarnessConfig(session.id, "permissions", "acceptEdits");
  expect(engine.listMessages(session.id)).toHaveLength(0);
  for (let index = 0; index < 2; index++) {
    if (index) { await engine.stop(); engine = open(); await engine.start(); }
    const next = await engine.sendMessage({ sessionId: session.id, content: index ? "Continue" : "First", agentId: "claude", mode: "chat" });
    if (scenario === "approval") {
      await vi.waitFor(() => expect(engine.listApprovals("pending")).toHaveLength(1));
      await engine.resolveApproval(engine.listApprovals("pending")[0]!.id, "approved_once");
    }
    await vi.waitFor(() => expect(engine.getRun(next.run.id)?.status).toBe("completed"));
    expect(engine.listSessions().find((item) => item.id === session.id)?.directSession?.sessionId).toBe(session.directSession?.sessionId);
  }
  const answers = engine.listMessages(session.id).filter((message) => message.role === "assistant");
  expect(answers.map((answer) => JSON.parse(answer.content))).toEqual([0, 1].map(() => ({ model: "one", effort: "high", permissions: "acceptEdits" })));
  await engine.setHarnessConfig(session.id, "permissions", "default");
  expect(engine.listSessions().find((item) => item.id === session.id)?.directSession?.configuration?.permissions).toBe("default");
});

it("records what was declined for the person once, and asks them about a tool and a subagent by name", async () => {
  const directory = agentDirectory("capsule-asks-flow-");
  const engine = engineIn(directory, { autoConnect: true });
  await engine.start();
  const project = engine.createProject({ name: "Requests fixture", workingDirectory: directory });
  const ask = async (scenario: string) => {
    useScriptedAgent("codex", scenario);
    const { session } = await engine.spawnHarness({ projectId: project.id, harnessId: "codex" });
    const { run } = await engine.sendMessage({ sessionId: session.id, content: "Work", agentId: "codex", mode: "chat" });
    await vi.waitFor(() => expect(engine.getRun(run.id)?.completedAt ?? engine.listApprovals("pending")[0]).toBeTruthy());
    const asked = engine.listApprovals("pending").map((item) => item.action);
    for (const item of engine.listApprovals("pending")) await engine.resolveApproval(item.id, "approved_once");
    await vi.waitFor(() => expect(engine.getRun(run.id)?.status).toBe("completed"));
    return { asked, notices: engine.listRunEvents(run.id).filter((event) => event.type === "notice").map((event) => event.message) };
  };
  // Auto answers everyday commands by itself. Another server's tool is not one.
  expect(await ask("mcp-tool")).toEqual({ asked: ["Allow create_issue from tracker?"], notices: [] });
  expect(await ask("permissions")).toEqual({ asked: ["Allow more access?"], notices: [] });
  expect(await ask("mcp-url")).toEqual({ asked: [], notices: ["tracker asked you to open a page (example.com). Capsule can't do that yet, so it was declined."] });
  await engine.updateSettings({ defaultPermission: "strict" });
  expect(await ask("child-approval")).toEqual({ asked: ["Allow this command for the subagent Euler?"], notices: [] });
});

async function claudeFixture(scenario: string) {
  const directory = agentDirectory("capsule-claude-flow-");
  useScriptedAgent("claude", scenario);
  const open = () => engineIn(directory, { autoConnect: true });
  const state = { engine: open() };
  await state.engine.start();
  const project = state.engine.createProject({ name: "Native session fixture", workingDirectory: directory });
  const { session } = await state.engine.spawnHarness({ projectId: project.id, harnessId: "claude" });
  return {
    directory, session, state,
    reopen: async () => { await state.engine.stop(); state.engine = open(); await state.engine.start(); },
  };
}

it("keeps what Claude expects to be asked next with the turn that ended", async () => {
  const f = await claudeFixture("suggests");
  const { engine } = f.state;
  const { run } = await engine.sendMessage({ sessionId: f.session.id, content: "Work", agentId: "claude", mode: "chat" });
  const suggested = () => engine.listRunEvents(run.id).filter((event) => event.type === "suggestion").map((event) => event.message);
  await vi.waitFor(() => expect(suggested()).toEqual(["Now add a test for it"]));
  expect(engine.getRun(run.id)?.status).toBe("completed");
  expect(engine.listMessages(f.session.id).filter((message) => message.role === "assistant")).toHaveLength(1);
});

it("lets the browser grant answer for the browser's steps, and asks about another server's in the agent's words", async () => {
  const directory = agentDirectory("capsule-browser-flow-");
  useScriptedAgent("claude", "browser");
  const engine = engineIn(directory, { autoConnect: true });
  let given = true;
  engine.offerDirectMcpServers(() => ({ servers: given ? [{ type: "http", name: "capsule-browser", url: "http://127.0.0.1:1/mcp" }] : [], dispose: () => {} }));
  await engine.start();
  await engine.updateSettings({ defaultPermission: "strict" });
  const project = engine.createProject({ name: "Browser fixture", workingDirectory: directory });
  const asked = async () => {
    const { session } = await engine.spawnHarness({ projectId: project.id, harnessId: "claude" });
    const { run } = await engine.sendMessage({ sessionId: session.id, content: "Work", agentId: "claude", mode: "chat" });
    await vi.waitFor(() => expect(engine.getRun(run.id)?.completedAt ?? engine.listApprovals("pending")[0]).toBeTruthy());
    return engine.listApprovals("pending").map((item) => item.action);
  };
  expect(await asked()).toEqual([]);
  // The phone is told what to call the step. Its title stays the name hooks match.
  expect(engine.listRuns().flatMap((run) => engine.listRunEvents(run.id)).find((event) => event.type === "tool")?.data)
    .toMatchObject({ title: "mcp__capsule-browser__browser_click", plainName: "Click in the page", kind: "browse" });
  // A server of the project's own that took the name has no grant behind it.
  given = false;
  expect(await asked()).toEqual(["Allow mcp__capsule-browser__browser_click?"]);
});

it("after a crash, returns to the queue only what Claude's own transcript does not show it read", async () => {
  const f = await claudeFixture("steer-saved");
  const { engine } = f.state;
  await engine.sendMessage({ sessionId: f.session.id, content: "Work", agentId: "claude", mode: "chat" });
  await vi.waitFor(async () => { await engine.steerHarness(f.session.id, "Also the tests (read)"); });
  await engine.steerHarness(f.session.id, "Leave the migrations alone");
  const transcript = () => readdirSync(path.join(f.directory, "cli-state", "projects"), { recursive: true }).map(String).filter((name) => name.endsWith(".jsonl"))
    .map((name) => readFileSync(path.join(f.directory, "cli-state", "projects", name), "utf8")).join("");
  await vi.waitFor(() => expect(transcript()).toContain("Leave the migrations alone"));
  // What a crash leaves: the database as it is now, with the turn still open.
  const copy = path.join(f.directory, "crashed.sqlite");
  (engine as unknown as { db: { sqlite: { exec(sql: string): void } } }).db.sqlite.exec(`VACUUM INTO '${copy}'`);
  const reopened = engineIn(path.join(f.directory, "crashed"), { databasePath: copy });
  await reopened.start();
  expect(reopened.getFollowUps(f.session.id)).toMatchObject({ queue: [{ content: "Leave the migrations alone" }], held: expect.stringContaining("quit") });
  expect(reopened.listMessages(f.session.id).map((message) => message.content)).toEqual(["Work", "Also the tests (read)"]);
});

/** One turn done by an agent that starts a report once `flag` exists, as the next message is being prepared. */
async function lateWake() {
  const f = await claudeFixture("late-wake");
  const { engine } = f.state;
  const flag = path.join(f.directory, "wake"); vi.stubEnv("CAPSULE_CLAUDE_TEST_WAKE", flag);
  // Started again so the agent sees where the flag is.
  await engine.closeHarness(f.session.id);
  const send = (content: string) => engine.sendMessage({ sessionId: f.session.id, content, agentId: "claude", mode: "chat" });
  const first = await send("Build it");
  await vi.waitFor(() => expect(engine.getRun(first.run.id)?.status).toBe("completed"));
  const preparing = engine as unknown as { captureTurnBaseline(...args: unknown[]): Promise<void> };
  return { f, engine, flag, send, first, preparing };
}

it("records the turn Claude starts by itself about finished background work, with its approval answerable", async () => {
  const f = await claudeFixture("background");
  const { engine } = f.state;
  await engine.setPermissionProfile(f.session.id, "strict");
  const first = await engine.sendMessage({ sessionId: f.session.id, content: "Build it", agentId: "claude", mode: "chat" });
  await vi.waitFor(() => expect(engine.listRuns(f.session.id)).toHaveLength(2));
  expect(engine.getRun(first.run.id)?.status).toBe("completed");
  const wake = engine.listRuns(f.session.id).find((run) => run.id !== first.run.id)!;
  await vi.waitFor(() => expect(engine.listApprovals("pending").map((item) => item.runId)).toEqual([wake.id]));
  expect(engine.getRun(wake.id)?.status).toBe("approval_required");
  expect(engine.listRunEvents(wake.id).some((event) => event.message.includes("Build finished"))).toBe(true);
  await engine.resolveApproval(engine.listApprovals("pending")[0]!.id, "approved_once");
  await vi.waitFor(() => expect(engine.getRun(wake.id)?.status).toBe("completed"));
  expect(engine.listMessages(f.session.id).find((message) => message.runId === wake.id)?.content).toBe("The build finished; checking its log.");
});

it("keeps a background subagent's request answerable after the reply ends", async () => {
  const f = await claudeFixture("helper-asks");
  const { engine } = f.state;
  await engine.setPermissionProfile(f.session.id, "strict");
  const first = await engine.sendMessage({ sessionId: f.session.id, content: "Review it", agentId: "claude", mode: "chat" });
  await vi.waitFor(() => expect(engine.getRun(first.run.id)?.status).toBe("completed"));
  await vi.waitFor(() => expect(engine.listApprovals("pending")).toHaveLength(1));
  const waiting = engine.listApprovals("pending")[0]!;
  expect([waiting.action, waiting.runId === first.run.id]).toEqual(["Allow Bash for the subagent reviewer?", false]);
  expect(engine.getRun(waiting.runId)?.status).toBe("approval_required");
  await engine.resolveApproval(waiting.id, "approved_once");
  await vi.waitFor(() => expect(engine.getRun(waiting.runId)?.status).toBe("completed"));
  // Shown once at a time, and the first card was closed rather than answered.
  expect(engine.listApprovals().map((item) => item.status).sort()).toEqual(["approved_once", "cancelled"]);
});

it("lets Claude finish a report it began as a message was being sent, then sends the message", async () => {
  const { f, engine, flag, send, first, preparing } = await lateWake();
  vi.spyOn(preparing, "captureTurnBaseline").mockImplementation(async () => { writeFileSync(flag, ""); await new Promise((resolve) => setTimeout(resolve, 80)); });
  const second = await send("What next?");
  await vi.waitFor(() => expect(engine.getRun(second.run.id)?.completedAt).toBeTruthy());
  expect(engine.getRun(second.run.id)).toMatchObject({ status: "completed" });
  const report = engine.listRuns(f.session.id).find((run) => ![first.run.id, second.run.id].includes(run.id))!;
  expect(report.status).toBe("completed");
  const said = (id: string) => engine.listMessages(f.session.id).filter((message) => message.runId === id && message.role === "assistant").map((message) => message.content);
  expect(said(report.id)).toEqual(["The build finished."]);
  expect(said(second.run.id)).toHaveLength(1);
  expect(said(second.run.id)[0]).toContain('"model"');
});

it("says in the turn when Claude no longer takes the model a conversation was using", async () => {
  const f = await claudeFixture("normal");
  await f.state.engine.setHarnessConfig(f.session.id, "model", "two");
  const send = (content: string) => f.state.engine.sendMessage({ sessionId: f.session.id, content, agentId: "claude", mode: "chat" });
  const first = await send("One");
  await vi.waitFor(() => expect(f.state.engine.getRun(first.run.id)?.status).toBe("completed"));
  useScriptedAgent("claude", "reject");
  await f.reopen();
  const second = await send("Two");
  await vi.waitFor(() => expect(f.state.engine.getRun(second.run.id)?.completedAt).toBeTruthy());
  const notices = (id: string) => f.state.engine.listRunEvents(id).filter((event) => event.type === "notice").map((event) => event.message);
  expect(notices(first.run.id)).toEqual([]);
  expect(notices(second.run.id)).toEqual([expect.stringMatching(/^Claude Code didn't accept Two\. Using .+ instead\.$/u)]);
});

it("holds an update for what Claude still runs in the background, and stops it when asked", async () => {
  const f = await claudeFixture("task");
  const { engine } = f.state;
  const first = await engine.sendMessage({ sessionId: f.session.id, content: "Build it", agentId: "claude", mode: "chat" });
  await vi.waitFor(() => expect(engine.getRun(first.run.id)?.status).toBe("completed"));
  expect([engine.backgroundAgents(), engine.hasBackgroundTasks()]).toEqual([1, true]);
  expect((await engine.harnessStatus(f.session.id)).parsed?.background).toEqual([{ id: "watch", name: "Watch the build" }]);
  await expect(engine.prepareForUpdate()).rejects.toThrow("when your agents finish");
  await engine.cancelHarness(f.session.id);
  await vi.waitFor(async () => expect((await engine.harnessStatus(f.session.id)).parsed?.background).toBeUndefined());
  expect([engine.backgroundAgents(), engine.hasBackgroundTasks()]).toEqual([0, false]);
  await engine.prepareForUpdate();
});

it("stops one of the things Claude left running and leaves the other", async () => {
  const f = await claudeFixture("task");
  const { engine } = f.state;
  await engine.sendMessage({ sessionId: f.session.id, content: "Start two", agentId: "claude", mode: "chat" });
  const running = async () => (await engine.harnessStatus(f.session.id)).parsed?.background?.map((task) => task.name);
  await vi.waitFor(async () => expect(await running()).toEqual(["Watch the build", "Serve the docs"]));
  await engine.stopBackgroundTask(f.session.id, "watch");
  await vi.waitFor(async () => expect(await running()).toEqual(["Serve the docs"]));
});

it("says what fills Claude's context, largest first, without the room that is left or tools it has not loaded", async () => {
  const f = await claudeFixture("small-window");
  expect(await f.state.engine.contextBreakdown(f.session.id)).toEqual({
    parts: [{ name: "Messages", tokens: 9000 }, { name: "Memory files", tokens: 1200 }], files: [{ path: "/work/app/CLAUDE.md", tokens: 1200 }],
  });
});

it("lists Claude's reported limits, and gives a turn that hit one its reset time", async () => {
  const f = await claudeFixture("limit-hit");
  const { engine } = f.state;
  const sent = await engine.sendMessage({ sessionId: f.session.id, content: "Build it", agentId: "claude", mode: "chat" });
  await vi.waitFor(() => expect(engine.getRun(sent.run.id)?.status).toBe("failed"));
  expect(engine.providerUsage()).toEqual([expect.objectContaining({ sessionId: f.session.id, report: expect.objectContaining({ providerId: "claude", weekly: expect.objectContaining({ usedPercent: 100 }) }) })]);
  expect(engine.getRun(sent.run.id)?.error).toMatch(/^You've hit your limit\. Resets on .+\.$/u);

  // The account is the same in every conversation, so agents that work with Claude are told before they hand it work.
  const { channel } = await engine.createChannel({ name: "launch", topic: "", members: [{ projectId: f.session.projectId, harnessId: "claude" }, { projectId: f.session.projectId, harnessId: "codex" }] });
  const codex = channel.members[1]!.sessionId;
  const { data } = await engine.callTeamTool(codex, "channel_members", {});
  expect(data).toMatchObject([{ name: "claude", limit: expect.stringMatching(/^Usage limit reached until .+/u) }, { name: "codex" }]);
  expect((data as object[])[1]).not.toHaveProperty("limit");
  expect((await engine.callTeamTool(codex, "channel_post", { text: "@claude please review" })).detail).toMatch(/@claude will get a turn\. @claude: Usage limit reached until .+, so its turn may fail\./u);
});

it("stops only the message that waits for Claude's own report", async () => {
  const { f, engine, flag, send, first, preparing } = await lateWake();
  let report: { id: string } | undefined;
  vi.spyOn(preparing, "captureTurnBaseline").mockImplementation(async () => {
    writeFileSync(flag, "");
    await vi.waitFor(() => { report = engine.listRuns(f.session.id).find((run) => run.id !== first.run.id && !run.prompt); expect(report).toBeTruthy(); });
    await engine.stopRun(engine.listRuns(f.session.id).find((run) => run.prompt === "What next?")!.id);
  });
  const second = await send("What next?");
  expect(engine.getRun(second.run.id)?.status).toBe("cancelled");
  await vi.waitFor(() => expect(engine.getRun(report!.id)?.status).toBe("completed"));
  expect(engine.listMessages(f.session.id).find((message) => message.runId === report!.id)?.content).toBe("The build finished.");
  expect(engine.listMessages(f.session.id).some((message) => message.runId === second.run.id && message.role === "assistant")).toBe(false);
});

it.each(["claude", "codex"] as const)("applies saved permission rules to %s, and a rule that denies wins over Auto", async (harnessId) => {
  const directory = agentDirectory("capsule-rules-flow-");
  useScriptedAgent(harnessId, "approval");
  const configDir = path.join(directory, "home", ".capsule");
  mkdirSync(configDir, { recursive: true });
  const engine = engineIn(directory, { autoConnect: true, configDir });
  await engine.start();
  const project = engine.createProject({ name: "Rules fixture", workingDirectory: directory });
  const { session } = await engine.spawnHarness({ projectId: project.id, harnessId });
  const turn = async (permissions: Record<string, string[]>, profile: "strict" | "default") => {
    writeFileSync(path.join(configDir, "settings.json"), JSON.stringify({ permissions }));
    engine.reloadConfig();
    await engine.setPermissionProfile(session.id, profile);
    const { run } = await engine.sendMessage({ sessionId: session.id, content: "Work", agentId: harnessId, mode: "chat" });
    await vi.waitFor(() => expect(engine.getRun(run.id)?.completedAt ?? engine.listApprovals("pending")[0]).toBeTruthy());
    const asked = engine.listApprovals("pending");
    for (const item of asked) await engine.resolveApproval(item.id, "approved_once");
    await vi.waitFor(() => expect(engine.getRun(run.id)?.completedAt).toBeTruthy());
    return [asked.length, engine.listRunEvents(run.id).filter((event) => event.type === "approval.auto").map((event) => event.message.split(" in ")[0])];
  };
  expect(await turn({ deny: ["execute(pwd)"] }, "default")).toEqual([0, ["Denied by execute(pwd)"]]);
  expect(await turn({ ask: ["execute(pwd)"] }, "default")).toEqual([1, ["Asked by execute(pwd)"]]);
  expect(await turn({ allow: ["execute(pwd)"] }, "strict")).toEqual([0, ["Allowed by execute(pwd)"]]);
});

it("runs an everyday command under Auto without asking, and records that it did", async () => {
  const f = await claudeFixture("approval");
  const { engine } = f.state;
  await engine.setPermissionProfile(f.session.id, "default");
  const { run } = await engine.sendMessage({ sessionId: f.session.id, content: "First", agentId: "claude", mode: "chat" });
  await vi.waitFor(() => expect(engine.getRun(run.id)?.status).toBe("completed"));
  expect(engine.listApprovals()).toEqual([]);
  expect(engine.listRunEvents(run.id).filter((event) => event.type === "approval.auto")).toHaveLength(1);
});

it("starts a fresh Claude session with the transcript when the saved one cannot be resumed", async () => {
  const f = await claudeFixture("normal");
  const first = await f.state.engine.sendMessage({ sessionId: f.session.id, content: "Remember the word marmalade", agentId: "claude", mode: "chat" });
  await vi.waitFor(() => expect(f.state.engine.getRun(first.run.id)?.status).toBe("completed"));
  const saved = f.state.engine.listSessions().find((item) => item.id === f.session.id)!.directSession!.sessionId;
  await f.reopen();
  // Claude's own record of the conversation is gone, as after a reinstall or a cleared profile.
  rmSync(path.join(f.directory, "cli-state"), { recursive: true, force: true });
  const { engine } = f.state;
  const next = await engine.sendMessage({ sessionId: f.session.id, content: "Which word?", agentId: "claude", mode: "chat" });
  await vi.waitFor(() => expect(engine.getRun(next.run.id)?.status).toBe("completed"));
  const thread = engine.listSessions().find((item) => item.id === f.session.id)!;
  expect(thread.directSession?.sessionId).not.toBe(saved);
  expect(thread.carryOver?.replayTranscript).toBeUndefined();
  expect(engine.listRunEvents(next.run.id).find((event) => event.data?.resumeFailed)?.message).toMatch(/Started a new agent session; the earlier conversation was passed along/);
  const projects = path.join(f.directory, "cli-state", "projects");
  const [folder] = readdirSync(projects);
  const sent = readFileSync(path.join(projects, folder!, `${thread.directSession!.sessionId}.jsonl`), "utf8");
  expect(sent).toContain("conversation-so-far");
  expect(sent).toContain("marmalade");
  // The fresh session never had what the first message carried.
  expect(engine.listRunEvents(next.run.id).filter((event) => event.type === "standing.instructions")).toHaveLength(1);
});

it("takes the conversation and the standing instructions to another agent picked after a restart", async () => {
  const directory = agentDirectory("capsule-switch-flow-");
  for (const id of ["claude", "codex"] as const) useScriptedAgent(id, "normal");
  const configDir = path.join(directory, "home", ".capsule");
  mkdirSync(configDir, { recursive: true });
  writeFileSync(path.join(configDir, "me.md"), "Prefer tabs to spaces.");
  writeFileSync(path.join(configDir, "settings.json"), JSON.stringify({ personalInstructions: "me.md" }));
  const open = () => engineIn(directory, { autoConnect: true, configDir });
  let engine = open();
  await engine.start();
  const project = engine.createProject({ name: "Switch fixture", workingDirectory: directory });
  const { session } = await engine.spawnHarness({ projectId: project.id, harnessId: "codex" });
  const turn = async (content: string, agentId: string) => {
    const { run } = await engine.sendMessage({ sessionId: session.id, content, agentId, mode: "chat" });
    await vi.waitFor(() => expect(engine.getRun(run.id)?.status).toBe("completed"));
    const native = engine.listSessions().find((item) => item.id === session.id)!.directSession!;
    const [folder] = agentId === "claude" ? readdirSync(path.join(directory, "cli-state", "projects")) : [];
    return { events: engine.listRunEvents(run.id), sent: folder ? readFileSync(path.join(directory, "cli-state", "projects", folder, `${native.sessionId}.jsonl`), "utf8") : "" };
  };
  await turn("Remember the word marmalade", "codex");
  await engine.stop(); engine = open(); await engine.start();
  const switched = await turn("Which word?", "claude");
  expect(switched.sent).toContain("marmalade");
  expect(switched.sent).toContain("Prefer tabs to spaces.");
  expect(switched.events.filter((event) => event.message.startsWith("Carried the earlier conversation"))).toHaveLength(1);
  // Once: the same agent's next turn already has both.
  const next = await turn("And now?", "claude");
  expect(next.events.some((event) => event.type === "standing.instructions" || event.message.startsWith("Carried the earlier"))).toBe(false);
  // Back again: the first agent has missed everything since.
  const back = await turn("What did I miss?", "codex");
  expect(back.events.some((event) => event.message.startsWith("Carried the earlier"))).toBe(true);
});

it.each(["the window", "a paired device"])("switches agents from %s while the first is still connected, closing it and keeping the conversation", async (from) => {
  const directory = agentDirectory("capsule-live-switch-");
  for (const id of ["claude", "codex"] as const) useScriptedAgent(id, "normal");
  const engine = engineIn(directory, { autoConnect: true });
  await engine.start();
  const project = engine.createProject({ name: "Switch fixture", workingDirectory: directory });
  const { session } = await engine.spawnHarness({ projectId: project.id, harnessId: "codex" });
  const thread = () => engine.listSessions().find((item) => item.id === session.id)!;
  const turn = async (content: string, agentId: string) => {
    const { run } = await engine.sendMessage({ sessionId: session.id, content, agentId, mode: "chat" });
    await vi.waitFor(() => expect(engine.getRun(run.id)?.status).toBe("completed"));
    return engine.listRunEvents(run.id).map((event) => event.message);
  };
  await turn("Remember the word marmalade", "codex");
  const readers = () => engine.listRunEvents(engine.repos.listRunOutlines(session.id)[0]!.id).filter((event) => event.type === "usage.context").map((event) => event.data?.harnessId);
  expect(new Set(readers())).toEqual(new Set(["codex"]));
  const closed = vi.spyOn(DirectCodexSession.prototype, "close");
  const model = (await engine.discoverHarness(project.id, "claude", undefined, session.id)).models!.availableModels.at(-1)!.modelId;
  if (from === "the window") await engine.spawnHarness({ projectId: project.id, sessionId: session.id, harnessId: "claude", model });
  else await engine.setSessionModel(session.id, model, "claude");
  expect(closed).toHaveBeenCalled();
  expect(thread()).toMatchObject({ harnessId: "claude", modelOverride: model });
  expect(await turn("Which word?", "claude")).toEqual(expect.arrayContaining([expect.stringMatching(/^Carried the earlier conversation/u)]));
  expect(new Set(readers())).toEqual(new Set(["claude"]));
  expect(thread().openclawSessionKey).toMatch(/^direct:claude:/u);
  const [folder] = readdirSync(path.join(directory, "cli-state", "projects"));
  expect(readFileSync(path.join(directory, "cli-state", "projects", folder!, `${thread().directSession!.sessionId}.jsonl`), "utf8")).toContain("marmalade");
  // One that is not installed leaves the connected agent where it is.
  const lookup = vi.mocked(harness.whichBinary).mockReturnValue(undefined);
  await expect(engine.spawnHarness({ projectId: project.id, sessionId: session.id, harnessId: "codex" })).rejects.toThrow();
  await expect(engine.setSessionModel(session.id, "model-two", "codex")).rejects.toThrow();
  expect(thread()).toMatchObject({ harnessId: "claude", harnessState: "waiting" });
  // One that is there but fails to start: the first agent picks up where it was.
  lookup.mockReturnValue(process.execPath);
  PRESET_HARNESSES.find((item) => item.id === "codex")!.nativeCommand!.args = ["--no-such-option"];
  await expect(engine.spawnHarness({ projectId: project.id, sessionId: session.id, harnessId: "codex" })).rejects.toThrow();
  const native = thread().directSession!.sessionId;
  expect((await turn("Still there?", "claude")).some((message) => /^Carried the earlier/u.test(message))).toBe(false);
  expect(thread().directSession!.sessionId).toBe(native);
});

it("keeps the saved Claude session when it is slow to reopen, and resumes the same one on the next send", async () => {
  const f = await claudeFixture("normal");
  const first = await f.state.engine.sendMessage({ sessionId: f.session.id, content: "First", agentId: "claude", mode: "chat" });
  await vi.waitFor(() => expect(f.state.engine.getRun(first.run.id)?.status).toBe("completed"));
  const saved = () => f.state.engine.listSessions().find((item) => item.id === f.session.id)?.directSession?.sessionId;
  const identity = saved();
  await f.reopen();
  // The real wait, shortened.
  const target = DirectClaudeSession.prototype as unknown as { deadline(promise: Promise<unknown>, ms: number, message: string): Promise<unknown> };
  const deadline = target.deadline;
  const waits: number[] = [];
  vi.spyOn(target, "deadline").mockImplementation(function (this: unknown, promise, ms, message) { waits.push(ms); return deadline.call(this, promise, Math.min(ms, 300), message); });
  vi.stubEnv("CAPSULE_CLAUDE_TEST_HANG", "1");
  const send = () => f.state.engine.sendMessage({ sessionId: f.session.id, content: "Continue", agentId: "claude", mode: "chat" });
  await expect(send()).rejects.toThrow("Your saved agent session is kept");
  // Long enough for slow MCP servers and a long conversation, not only for a setting.
  expect(waits[0]).toBeGreaterThanOrEqual(120_000);
  expect(saved()).toBe(identity);
  vi.stubEnv("CAPSULE_CLAUDE_TEST_HANG", "");
  vi.mocked(target.deadline).mockRestore();
  const next = await send();
  expect(saved()).toBe(identity);
  await vi.waitFor(() => expect(f.state.engine.getRun(next.run.id)?.status).toBe("completed"));
});

it("has Claude review its own actions under Auto, and ask again at once for Ask or a new hook", async () => {
  const directory = agentDirectory("capsule-review-flow-");
  useScriptedAgent("claude", "approval");
  const configDir = path.join(directory, "home", ".capsule");
  mkdirSync(configDir, { recursive: true });
  const engine = engineIn(directory, { autoConnect: true, configDir });
  await engine.start();
  const project = engine.createProject({ name: "Review fixture", workingDirectory: directory });
  const { session } = await engine.spawnHarness({ projectId: project.id, harnessId: "claude" });
  const turn = async (during?: () => unknown) => {
    const { run } = await engine.sendMessage({ sessionId: session.id, content: "Work", agentId: "claude", mode: "chat" });
    if (during) {
      await vi.waitFor(() => expect(engine.listApprovals("pending")).toHaveLength(1));
      await during();
      await engine.resolveApproval(engine.listApprovals("pending")[0]!.id, "approved_once");
    }
    await vi.waitFor(() => expect(engine.getRun(run.id)?.status).toBe("completed"));
    return JSON.parse(engine.listMessages(session.id).filter((message) => message.role === "assistant").at(-1)!.content).permissions as string;
  };
  // From the first message, before Claude has said which model it is using.
  expect(await turn()).toBe("auto");
  await engine.setPermissionProfile(session.id, "strict");
  expect(await turn(() => undefined)).toBe("default");
  // Loosened while it works: the change waits for the next turn.
  expect(await turn(() => engine.setPermissionProfile(session.id, "default"))).toBe("default");
  expect(await turn()).toBe("auto");
  const reported = () => engine.harnessStatus(session.id).then((status) => status.parsed?.reported?.configOptions?.find((option) => option.id === "permissions")?.currentValue);
  writeFileSync(path.join(configDir, "settings.json"), JSON.stringify({ permissions: { deny: ["execute(git push *)"] } }));
  engine.reloadConfig();
  // It holds each step against the rules first, so a rule takes nothing away.
  expect(await turn()).toBe("auto");
  writeFileSync(path.join(configDir, "settings.json"), JSON.stringify({ hooks: { PermissionRequest: [{ matcher: "^never$", hooks: [{ type: "command", command: "true" }] }] } }));
  engine.reloadConfig();
  await vi.waitFor(async () => expect(await reported()).toBe("default"));
  expect(await turn()).toBe("default");
  writeFileSync(path.join(configDir, "settings.json"), "{}");
  engine.reloadConfig();
  expect(await turn()).toBe("auto");
  await engine.setPermissionProfile(session.id, "strict");
  expect(await reported()).toBe("default");
  // An answer nobody defined leaves the request waiting rather than allowing it.
  await turn(async () => {
    const waiting = engine.listApprovals("pending")[0]!;
    await expect(engine.resolveApproval(waiting.id, "rejected" as never)).rejects.toThrow("not an answer");
    expect(engine.listApprovals("pending").map((item) => item.id)).toEqual([waiting.id]);
  });
  // Nothing here was the person's own choice of permission, so none is saved as one.
  expect(engine.listSessions().find((item) => item.id === session.id)?.directSession?.configuration?.permissions).toBeUndefined();
});

it.each([[true, 0], [false, 1]])("lets an agent post to its team's board under Auto only when Capsule gave it the board (%s)", async (given, asks) => {
  const directory = agentDirectory("capsule-board-flow-");
  useScriptedAgent("claude", "board");
  const engine = engineIn(directory, { autoConnect: true });
  engine.offerDirectMcpServers(() => ({ servers: given ? [{ type: "http", name: "capsule-team", url: "http://127.0.0.1:1/mcp" }] : [], dispose: () => {} }));
  await engine.start();
  const project = engine.createProject({ name: "Board fixture", workingDirectory: directory });
  const { session } = await engine.spawnHarness({ projectId: project.id, harnessId: "claude" });
  const { run } = await engine.sendMessage({ sessionId: session.id, content: "Work", agentId: "claude", mode: "chat" });
  await vi.waitFor(() => expect(engine.getRun(run.id)?.completedAt ?? engine.listApprovals("pending")[0]).toBeTruthy());
  expect(engine.listApprovals("pending")).toHaveLength(asks);
});

it("puts the earlier conversation in front of a command of Claude's own, and keeps it for later when the command has no use for it", async () => {
  const f = await claudeFixture("normal");
  const turn = async (content: string) => {
    const { engine } = f.state;
    const { run } = await engine.sendMessage({ sessionId: f.session.id, content, agentId: "claude", mode: "chat" });
    await vi.waitFor(() => expect(engine.getRun(run.id)?.status).toBe("completed"));
    const projects = path.join(f.directory, "cli-state", "projects");
    const native = engine.listSessions().find((item) => item.id === f.session.id)!.directSession!.sessionId;
    const lines = readFileSync(path.join(projects, readdirSync(projects)[0]!, `${native}.jsonl`), "utf8").trim().split("\n");
    return (JSON.parse(lines.at(-1)!) as { message: { content: string | Array<{ type: string; text: string }> } }).message.content;
  };
  const lose = async () => { await f.reopen(); rmSync(path.join(f.directory, "cli-state"), { recursive: true, force: true }); };
  await turn("Remember the word marmalade");
  await lose();
  expect(await turn("/review the last change")).toEqual([{ type: "text", text: expect.stringContaining("marmalade") }, { type: "text", text: "/review the last change" }]);
  await lose();
  expect(await turn("/compact")).toBe("/compact");
  expect(await turn("Which word?")).toEqual(expect.stringContaining("marmalade"));
  expect(await turn("Again?")).toBe("Again?");
});

it.each(["Capsule closes", "the agent closes"])("says once what was left running when %s, and tells the agent with the next message", async (how) => {
  const f = await claudeFixture("task");
  const send = async (content: string) => {
    const { engine } = f.state;
    const { run } = await engine.sendMessage({ sessionId: f.session.id, content, agentId: "claude", mode: "chat" });
    await vi.waitFor(() => expect(engine.getRun(run.id)?.status).toBe("completed"));
    return run.id;
  };
  const notices = (runId: string) => f.state.engine.listRunEvents(runId).filter((event) => event.type === "notice").map((event) => event.message);
  const first = await send("Build it");
  await vi.waitFor(() => expect(f.state.engine.hasBackgroundTasks()).toBe(true));
  expect(notices(first)).toEqual([]);
  // Nothing is left running by the answers that follow.
  useScriptedAgent("claude", "normal");
  if (how === "Capsule closes") await f.reopen(); else await f.state.engine.closeHarness(f.session.id);
  await vi.waitFor(() => expect(notices(first)).toEqual([`Work still running in the background stopped when ${how === "Capsule closes" ? "Capsule" : "the agent"} closed: Watch the build`]));
  const sent = vi.spyOn(DirectClaudeSession.prototype, "prompt");
  await send("Is it done?");
  await send("Thanks");
  const texts = sent.mock.calls.map(([prompt]) => typeof prompt === "string" ? prompt : prompt.map((block) => block.type === "text" ? block.text : "").join(""));
  sent.mockRestore();
  expect(texts[0]).toMatch(/will not report back: Watch the build\..*\n\n.*Is it done\?/su);
  expect(texts[1]).not.toContain("Watch the build");
});

it("records a compaction between turns, and the smaller reading, on the last turn", async () => {
  const f = await claudeFixture("idle-compact");
  const { engine } = f.state;
  const { run } = await engine.sendMessage({ sessionId: f.session.id, content: "Work", agentId: "claude", mode: "chat" });
  await vi.waitFor(() => expect(engine.getRun(run.id)?.status).toBe("completed"));
  await vi.waitFor(() => expect(engine.listRunEvents(run.id).filter((event) => event.type === "compaction")).toEqual([expect.objectContaining({ data: expect.objectContaining({ trigger: "auto", tokensBefore: 1235 }) })]));
  expect(engine.listRunEvents(run.id).filter((event) => event.type === "usage.context").at(-1)?.data).toMatchObject({ context: { used: 300 }, harnessId: "claude" });
  expect(engine.getRun(run.id)?.status).toBe("completed");
});

it("does not say a session was lost when the first message was stopped before Claude had it", async () => {
  const f = await claudeFixture("normal");
  await f.reopen();
  const { engine } = f.state;
  let release!: () => void;
  const { direct } = engine as unknown as { direct: { whenIdle(key: string): Promise<void>; isRunning(key: string): boolean } };
  const starting = vi.spyOn(direct, "whenIdle").mockImplementationOnce(() => new Promise<void>((resolve) => { release = resolve; }));
  const send = (content: string) => engine.sendMessage({ sessionId: f.session.id, content, agentId: "claude", mode: "chat" });
  const first = send("First");
  await vi.waitFor(() => expect(release).toBeTypeOf("function"));
  const stopped = engine.listActiveRuns()[0]!.id;
  const stopping = engine.stopRun(stopped);
  release();
  await Promise.all([first, stopping]);
  starting.mockRestore();
  expect(engine.getRun(stopped)).toMatchObject({ status: "cancelled" });
  expect(engine.getRun(stopped)?.contractId).toBeFalsy();
  await engine.closeHarness(f.session.id);
  const { run } = await send("Second");
  await vi.waitFor(() => expect(engine.getRun(run.id)?.status).toBe("completed"));
  expect(engine.listRunEvents(run.id).filter((event) => event.data?.resumeFailed)).toEqual([]);
});
