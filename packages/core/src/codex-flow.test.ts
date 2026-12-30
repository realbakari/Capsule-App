import { rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { expect, it, vi } from "vitest";
import { DirectCodexSession } from "@capsule/codex";
import { agentDirectory, engineIn, useScriptedAgent } from "./test-fixture.js";

it("keeps what was declined after the reply on that reply's turn", async () => {
  const directory = agentDirectory("capsule-codex-late-");
  useScriptedAgent("codex", "helpers-ask-late");
  const engine = engineIn(directory, { autoConnect: true });
  await engine.start();
  const project = engine.createProject({ name: "Native protocol fixture", workingDirectory: directory });
  const { session } = await engine.spawnHarness({ projectId: project.id, harnessId: "codex" });
  const { run } = await engine.sendMessage({ sessionId: session.id, content: "First", agentId: "codex", mode: "chat" });
  await vi.waitFor(() => expect(engine.listRunEvents(run.id).filter((event) => event.type === "notice").map((event) => event.message)).toEqual([expect.stringContaining("asked for approval after the reply")]), 4000);
  expect(engine.getRun(run.id)?.status).toBe("completed");
  expect(engine.listApprovals("pending")).toEqual([]);
  expect(engine.hasBackgroundTasks()).toBe(true);
  await engine.cancelHarness(session.id);
  await vi.waitFor(() => expect(engine.hasBackgroundTasks()).toBe(false));
});

it.each(["normal", "approval", "settings"])("carries %s native turns through runs and approvals, then resumes after restart", async (scenario) => {
  const directory = agentDirectory("capsule-codex-flow-");
  useScriptedAgent("codex", scenario);
  const open = () => engineIn(directory, { autoConnect: true });
  let engine = open();
  await engine.start();
  const project = engine.createProject({ name: "Native protocol fixture", workingDirectory: directory });
  const beforeDiscovery = engine.listSessions();
  const discovered = await engine.discoverHarness(project.id, "codex");
  expect(discovered.models?.availableModels.map((row) => row.modelId)).toEqual(["model-one", "model-two"]);
  expect(engine.listSessions()).toEqual(beforeDiscovery);
  expect(await engine.discoverHarness(project.id, "codex", "model-two")).toMatchObject({ models: { currentModelId: "model-two" } });
  const { session } = await engine.spawnHarness({ projectId: project.id, harnessId: "codex" });
  expect(session.openclawSessionKey).toMatch(/^direct:codex:codex:/);
  expect(session.directSession).toMatchObject({ sessionId: "native-thread", cwd: directory });
  // Under Ask every command waits for the person; Auto runs an everyday one like this.
  if (scenario === "approval") await engine.setPermissionProfile(session.id, "strict");
  if (scenario === "settings") {
    await engine.setHarnessConfig(session.id, "reasoning_effort", "high");
    await engine.setHarnessConfig(session.id, "permissions", "full-access");
    await engine.setHarnessOption({ sessionId: session.id, key: "model", value: "model-two" });
    expect(engine.listSessions().find((item) => item.id === session.id)?.directSession?.configuration).toEqual({
      model: "model-two", reasoning_effort: "low", permissions: "full-access",
    });
    expect(engine.listMessages(session.id)).toHaveLength(0);
    expect(engine.listRuns(session.id)).toHaveLength(0);
  }
  const first = await engine.sendMessage({ sessionId: session.id, content: "First", agentId: "codex", mode: "chat" });
  if (scenario === "approval") {
    await vi.waitFor(() => expect(engine.listApprovals("pending")).toHaveLength(1));
    await engine.resolveApproval(engine.listApprovals("pending")[0]!.id, "approved_once");
  }
  await vi.waitFor(() => expect(engine.getRun(first.run.id)?.status).toBe("completed"));
  await engine.stop();
  engine = open(); await engine.start();
  const next = await engine.sendMessage({ sessionId: session.id, content: "Continue", agentId: "codex", mode: "chat" });
  if (scenario === "approval") {
    await vi.waitFor(() => expect(engine.listApprovals("pending")).toHaveLength(1));
    await engine.resolveApproval(engine.listApprovals("pending")[0]!.id, "approved_once");
  }
  await vi.waitFor(() => expect(engine.getRun(next.run.id)?.status).toBe("completed"));
  const answers = engine.listMessages(session.id).filter((message) => message.role === "assistant").map((message) => message.content);
  if (scenario === "settings") {
    expect(answers.map((answer) => JSON.parse(answer))).toEqual([0, 1].map(() => ({
      model: "model-two", effort: "low", approvalPolicy: "never", sandboxPolicy: { type: "dangerFullAccess" },
    })));
    await engine.setHarnessConfig(session.id, "permissions", "supervised");
    expect(engine.listSessions().find((item) => item.id === session.id)?.directSession?.configuration?.permissions).toBe("supervised");
  } else expect(answers).toEqual(["Hello model-one", "Hello model-one"]);
  const before = engine.listSessions().find((item) => item.id === session.id)!;
  engine.archiveSession(session.id); await engine.restoreSession(session.id); await engine.restoreSession(session.id);
  expect(engine.listSessions().find((item) => item.id === session.id)).toMatchObject({ state: "active", directSession: before.directSession, openclawSessionKey: before.openclawSessionKey });
  expect(engine.listMessages(session.id).filter((message) => message.role === "assistant")).toHaveLength(2);
});

it("runs the next turn on the model chosen for a conversation, before its agent starts, while it is live and after a restart", async () => {
  const directory = agentDirectory("capsule-codex-model-");
  useScriptedAgent("codex", "normal");
  const open = () => engineIn(directory, { autoConnect: true });
  let engine = open();
  const ask = async (sessionId: string, content: string) => {
    const { run } = await engine.sendMessage({ sessionId, content, agentId: "codex", mode: "code" });
    const during = engine.setSessionModel(sessionId, "model-one").then(() => "changed", (error: Error) => error.message);
    expect(await during).toMatch(/once this turn finishes/);
    await vi.waitFor(() => expect(engine.getRun(run.id)?.status).toBe("completed"));
    return engine.listMessages(sessionId).filter((message) => message.role === "assistant").at(-1)?.content;
  };
  await engine.start();
  const project = engine.createProject({ name: "Models", workingDirectory: directory });
  const session = await engine.createSession({ projectId: project.id, title: "Models", mode: "code", agentId: "codex" });
  expect((await engine.setSessionModel(session.id, "model-two")).modelOverride).toBe("model-two");
  await expect(engine.setSessionModel(session.id, "  ")).rejects.toThrow("Choose one of the models");
  expect(await ask(session.id, "First")).toBe("Hello model-two");
  await engine.setSessionModel(session.id, "model-one");
  expect(await ask(session.id, "Second")).toBe("Hello model-one");
  // Made for one agent, then sent to another: the model goes with the agent it belongs to.
  const other = await engine.createSession({ projectId: project.id, title: "Switched", mode: "code", agentId: "claude" });
  await engine.setSessionModel(other.id, "model-two", "codex");
  expect(await ask(other.id, "Hello")).toBe("Hello model-two");
  // A live agent says no to a model it does not have, and the choice stays as it was.
  await expect(engine.setSessionModel(session.id, "no-such-model")).rejects.toThrow();
  // Picked while a turn runs, it waits: that turn ends on its own model and the next one, here a queued one, has the new.
  const { run } = await engine.sendMessage({ sessionId: session.id, content: "Now", agentId: "codex", mode: "code" });
  engine.updateFollowUps(session.id, { type: "model", model: "model-two" });
  engine.updateFollowUps(session.id, { type: "add", prompt: { content: "Then", attachments: [] } });
  const answers = () => engine.listMessages(session.id).filter((message) => message.role === "assistant").map((message) => message.content).slice(-2);
  await vi.waitFor(() => expect(answers()).toEqual(["Hello model-one", "Hello model-two"]), { timeout: 5000 });
  expect(engine.getRun(run.id)?.status).toBe("completed");
  expect(engine.getFollowUps(session.id).model).toBeUndefined();
  expect(engine.listRuns(session.id).slice(0, 2).map((item) => item.model)).toEqual(["model-two", "model-one"]);
  await engine.stop();
  engine = open();
  await engine.start();
  await engine.setSessionModel(session.id, "model-one");
  expect(await ask(session.id, "Third")).toBe("Hello model-one");
});

it("asks a reviewer for its findings, in the read-only sandbox, and an ordinary plan turn for a plan", async () => {
  const directory = agentDirectory("capsule-codex-review-");
  useScriptedAgent("codex", "settings");
  const engine = engineIn(directory, { autoConnect: true });
  await engine.start();
  const project = engine.createProject({ name: "Review fixture", workingDirectory: directory });
  const { session } = await engine.spawnHarness({ projectId: project.id, harnessId: "codex" });
  const sent = vi.spyOn(DirectCodexSession.prototype, "prompt");
  const done = (sessionId: string) => vi.waitFor(() => expect(engine.listRuns(sessionId).every((run) => run.completedAt)).toBe(true));
  await engine.setSessionTurnMode(session.id, "plan");
  await engine.sendMessage({ sessionId: session.id, content: "Add a greeting", agentId: "codex", mode: "chat" });
  await done(session.id);
  expect(JSON.stringify(sent.mock.lastCall)).toContain("[Plan mode]");
  const review = await engine.startSecondOpinion({ sessionId: session.id, harnessId: "codex" });
  await done(review.id);
  expect(JSON.stringify(sent.mock.lastCall)).toContain("List what you find");
  expect(JSON.stringify(sent.mock.lastCall)).not.toContain("[Plan mode]");
  const answer = engine.listMessages(review.id).filter((message) => message.role === "assistant").at(-1)!.content;
  expect(JSON.parse(answer)).toMatchObject({ approvalPolicy: "never", sandboxPolicy: { type: "readOnly" } });
});

it("never replaces a conversation that is open in Codex somewhere else, however often it is tried", async () => {
  const directory = agentDirectory("capsule-codex-elsewhere-");
  useScriptedAgent("codex", "normal");
  const open = () => engineIn(directory, { autoConnect: true });
  let engine = open();
  await engine.start();
  const project = engine.createProject({ name: "Native protocol fixture", workingDirectory: directory });
  const { session } = await engine.spawnHarness({ projectId: project.id, harnessId: "codex" });
  const send = async (content: string) => {
    const outcome = await engine.sendMessage({ sessionId: session.id, content, agentId: "codex", mode: "chat" }).then(({ run }) => run.id, (error: unknown) => String(error));
    await vi.waitFor(() => expect(engine.listRuns(session.id).every((run) => run.completedAt)).toBe(true));
    const latest = engine.listRuns(session.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0]!;
    return `${outcome} ${latest.status} ${engine.listRunEvents(latest.id).map((event) => event.message).join(" ")}`;
  };
  expect(await send("First")).toContain("completed");
  await engine.stop();
  const held = path.join(directory, "held-elsewhere");
  writeFileSync(held, "");
  engine = open(); await engine.start();
  for (let index = 0; index < 3; index += 1) {
    expect(await send("Go on")).toMatch(/open in Codex somewhere else\. Quit Codex there\. Your saved agent session is kept; send again/u);
  }
  rmSync(held);
  const back = await send("Go on");
  expect(back).toContain("completed");
  expect(back).not.toContain("Started a new agent session");
});

it("reports subagents that finish after the reply, each as a turn of its own, and settles their steps where they began", async () => {
  const directory = agentDirectory("capsule-codex-report-");
  useScriptedAgent("codex", "helpers-report");
  const engine = engineIn(directory, { autoConnect: true });
  await engine.start();
  const project = engine.createProject({ name: "Native protocol fixture", workingDirectory: directory });
  const { session } = await engine.spawnHarness({ projectId: project.id, harnessId: "codex" });
  const { run } = await engine.sendMessage({ sessionId: session.id, content: "First", agentId: "codex", mode: "chat" });
  await vi.waitFor(() => expect(engine.listRuns(session.id).filter((item) => item.status === "completed")).toHaveLength(3), 4000);
  // A subagent of a subagent answers the one that started it, not the person.
  const said = engine.listMessages(session.id).filter((message) => message.role === "assistant" && message.runId !== run.id);
  expect(said.map((message) => message.content)).toEqual(["The subagent Euler finished:\n\nThe answer is 42", "The subagent Noether finished:\n\nAll tests pass"]);
  expect(new Set(said.map((message) => message.runId)).size).toBe(2);
  const steps = (runId: string) => engine.listRunEvents(runId).filter((event) => event.type === "tool" && event.data?.delegation);
  const last = new Map(steps(run.id).map((event) => [event.data!.toolCallId, event.data!.status]));
  expect([...last]).toEqual([["agent:child-thread", "completed"], ["agent:second-child", "completed"], ["agent:grandchild", "completed"]]);
  for (const message of said) expect(steps(message.runId!)).toEqual([]);
});

it("counts a command that ends during a later turn as over, and one that still runs as work, with a Codex that cannot list them", async () => {
  const directory = agentDirectory("capsule-codex-later-");
  useScriptedAgent("codex", "outlive-later");
  const engine = engineIn(directory, { autoConnect: true });
  await engine.start();
  const project = engine.createProject({ name: "Native protocol fixture", workingDirectory: directory });
  const { session } = await engine.spawnHarness({ projectId: project.id, harnessId: "codex" });
  const running: number[] = [];
  for (const content of ["Start the server", "Start another", "Thanks"]) {
    const { run } = await engine.sendMessage({ sessionId: session.id, content, agentId: "codex", mode: "chat" });
    await vi.waitFor(() => expect(engine.getRun(run.id)?.status).toBe("completed"));
    running.push(engine.backgroundAgents());
    // What ended belongs to the turn that started it.
    if (content === "Thanks") expect(JSON.stringify(engine.listRunEvents(run.id))).not.toContain("server-");
  }
  expect(running).toEqual([1, 1, 0]);
});

it.each([["a Codex that lists its commands", "commands-outlive"], ["a Codex that cannot list them", "outlive-unlisted"]])("counts a command that outlives its turn as work only until it ends, with %s", async (_name, scenario) => {
  const directory = agentDirectory("capsule-codex-outlive-");
  useScriptedAgent("codex", scenario);
  const engine = engineIn(directory, { autoConnect: true });
  await engine.start();
  const project = engine.createProject({ name: "Native protocol fixture", workingDirectory: directory });
  const { session } = await engine.spawnHarness({ projectId: project.id, harnessId: "codex" });
  const { run } = await engine.sendMessage({ sessionId: session.id, content: "Start the server", agentId: "codex", mode: "chat" });
  await vi.waitFor(() => expect(engine.getRun(run.id)?.status).toBe("completed"));
  expect(engine.backgroundAgents()).toBe(1);
  // The list is read again every 5 seconds, and at once when Codex says a command ended.
  await vi.waitFor(() => expect(engine.backgroundAgents()).toBe(0), 4000);
  const closed = vi.spyOn(DirectCodexSession.prototype, "close");
  engine.archiveSession(session.id);
  await vi.waitFor(() => expect(closed).toHaveBeenCalled());
});

it("compacts a saved conversation that is not running, whether or not anything was said in Capsule", async () => {
  const directory = agentDirectory("capsule-codex-compact-");
  useScriptedAgent("codex", "normal");
  let engine = engineIn(directory, { autoConnect: true });
  await engine.start();
  const project = engine.createProject({ name: "Native protocol fixture", workingDirectory: directory });
  const { session } = await engine.spawnHarness({ projectId: project.id, harnessId: "codex" });
  for (let pass = 0; pass < 2; pass++) {
    await engine.stop();
    engine = engineIn(directory, { autoConnect: true }); await engine.start();
    expect(engine.listSessions().find((item) => item.id === session.id)?.harnessState).toBe("closed");
    const { run } = await engine.sendMessage({ sessionId: session.id, content: "/compact", agentId: "codex", mode: "chat" });
    await vi.waitFor(() => expect(engine.getRun(run.id)?.completedAt).toBeTruthy());
    // Said as a message instead, Codex would have answered it.
    expect(engine.listRunEvents(run.id).filter((event) => event.type === "compaction")).toHaveLength(1);
    expect(engine.getRun(run.id)?.status).toBe("completed");
    const next = await engine.sendMessage({ sessionId: session.id, content: "Continue", agentId: "codex", mode: "chat" });
    await vi.waitFor(() => expect(engine.getRun(next.run.id)?.status).toBe("completed"));
  }
});
