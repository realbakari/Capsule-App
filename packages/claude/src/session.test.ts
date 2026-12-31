import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, expect, it, vi } from "vitest";
import { AgentTimeoutError, type AcpMcpServer, type DirectAcpEvents, type DirectAcpOptions } from "@capsule/acp";
import { readToolStep, type ToolObservation } from "@capsule/shared";
import { DirectClaudeSession, readableInput } from "./session.js";

const fixture = fileURLToPath(new URL("./fixtures/agent.mjs", import.meta.url));
afterEach(() => { vi.unstubAllEnvs(); });
function setup(scenario = "normal", options: { mcpServers?: AcpMcpServer[]; projectConfig?: { root: string; deny: string[]; ask: string[] }; timeoutMs?: number; ruling?: DirectAcpOptions["ruling"] } = {}) {
  const cwd = mkdtempSync(path.join(tmpdir(), "capsule-claude-test-"));
  const log = path.join(cwd, "wire.jsonl");
  const session = new DirectClaudeSession({ command: process.execPath, args: [fixture, scenario], cwd,
    env: { ...process.env, ELECTRON_RUN_AS_NODE: "1", CAPSULE_CLAUDE_TEST_LOG: log }, timeoutMs: 2000, ...options });
  const output: string[] = [];
  session.on("text", (chunk) => { if (!chunk.thought) output.push(chunk.text); });
  return { session, cwd, output, wire: () => readFileSync(log, "utf8"), cleanup: async () => { await session.close(); rmSync(cwd, { recursive: true, force: true }); } };
}

it("discovers installed models without sending a prompt, saving a session, running hooks or loading MCP", async () => {
  const f = setup("probe");
  try {
    await f.session.discover();
    expect(f.session.models.availableModels.map((row) => row.modelId)).toEqual(["one", "two"]);
    // Nothing is chosen yet, but what it will start with is known.
    expect(f.session.models).toMatchObject({ currentModelId: undefined, startingModelId: "one" });
    expect(f.session.reportedCapabilities.configOptions.find((row) => row.id === "effort")?.choices.map((choice) => choice.value)).toEqual(["low", "high"]);
    expect(f.session.sessionId).toBeUndefined();
    expect(f.wire()).toContain("--no-session-persistence");
    expect(f.wire()).toContain("disableAllHooks");
    expect(f.wire()).toContain("--strict-mcp-config");
    expect(f.wire()).not.toContain('"type":"user"');
    expect(f.output).toEqual([]);
  } finally { await f.cleanup(); }
});

it("takes a project's settings from the folder it is given, and says what to do when Claude is too old to", async () => {
  const projectConfig = { root: tmpdir(), deny: ["Read(.env)"], ask: [] };
  const f = setup("normal", { projectConfig });
  try {
    await f.session.start();
    expect(f.wire()).toContain(`--project-config-root=${projectConfig.root}`);
    expect(f.wire()).toContain("Read(.env)");
  } finally { await f.cleanup(); }
  const old = setup("old", { projectConfig });
  try { await expect(old.session.start()).rejects.toThrow("Update Claude Code, then send again."); } finally { await old.cleanup(); }
});

it("applies model, model-dependent effort and permissions to actual turns and can tighten them again", async () => {
  const f = setup();
  try {
    await f.session.start();
    await f.session.setConfig("model", "one");
    await f.session.setConfig("effort", "high");
    await f.session.setConfig("permissions", "bypassPermissions");
    await f.session.prompt("First");
    expect(JSON.parse(f.output.join(""))).toEqual({ model: "one", effort: "high", permissions: "bypassPermissions" });
    f.output.length = 0;
    await f.session.setConfig("permissions", "default");
    await f.session.setConfig("model", "two");
    expect(f.session.reportedCapabilities.configOptions.some((row) => row.id === "effort")).toBe(false);
    await expect(f.session.setConfig("effort", "high")).rejects.toThrow("reported");
    await f.session.prompt("Second");
    expect(JSON.parse(f.output.join(""))).toEqual({ model: "two", permissions: "default" });
  } finally { await f.cleanup(); }
});

it("waits for explicit once-only approvals and reports turn usage", async () => {
  const f = setup("approval");
  try {
    await f.session.start();
    const permission = vi.fn(); const usage = vi.fn();
    f.session.on("permission", permission); f.session.on("usage", usage);
    const turn = f.session.prompt("Read");
    await vi.waitFor(() => expect(permission).toHaveBeenCalledOnce());
    expect(f.session.busy).toBe(true);
    expect(f.output).toEqual([]);
    permission.mock.calls[0]![0].allow();
    await turn;
    expect(usage).toHaveBeenCalledWith(expect.objectContaining({ turn: { source: "agent", inputTokens: 4, outputTokens: 5, cachedReadTokens: 0, cachedWriteTokens: 0 } }));
    expect(f.wire()).not.toContain("updatedPermissions");
  } finally { await f.cleanup(); }
});

it("reports the context window held after each turn, not the turn's summed requests", async () => {
  const f = setup();
  try {
    await f.session.start();
    expect(f.session.reportedContext).toBeUndefined();
    const usage = vi.fn(); f.session.on("usage", usage);
    await f.session.prompt("First");
    expect(f.session.reportedContext).toEqual({ source: "agent", used: 1235, size: 200000 });
    expect(usage).toHaveBeenLastCalledWith(expect.objectContaining({ context: { source: "agent", used: 1235, size: 200000 } }));
    await f.session.prompt("Second");
    expect(f.session.reportedContext).toEqual({ source: "agent", used: 2235, size: 200000 });
  } finally { await f.cleanup(); }
});

it("measures against the window Claude compacts at when that is smaller, for each model it moves to", async () => {
  const f = setup("small-window");
  try {
    await f.session.start();
    const reported: unknown[] = [];
    const measured: unknown[] = [];
    f.session.on("usage", ({ context, model }) => { if (context) { reported.push(context); measured.push([model, context.size]); } });
    await f.session.prompt("First");
    await vi.waitFor(() => expect(f.session.reportedContext).toEqual({ source: "agent", used: 1235, size: 120000 }));
    await f.session.setConfig("model", "two");
    await f.session.prompt("Second");
    await vi.waitFor(() => expect(f.session.reportedContext).toEqual({ source: "agent", used: 2235, size: 150000 }));
    // The conversation shows what was reported last.
    expect(reported.at(-1)).toEqual({ source: "agent", used: 2235, size: 150000 });
    await f.session.prompt("Third");
    expect(f.session.reportedContext).toEqual({ source: "agent", used: 3235, size: 150000 });
    // Each names the model it is about, so the limit can be known for that model again.
    expect(new Set(measured.map((item) => (item as [string])[0])).size).toBe(2);
    expect(measured.every((item) => typeof (item as [unknown])[0] === "string")).toBe(true);
  } finally { await f.cleanup(); }
  const off = setup("small-window-off");
  try {
    await off.session.start();
    await off.session.prompt("First");
    expect(off.session.reportedContext).toEqual({ source: "agent", used: 1235, size: 200000 });
  } finally { await off.cleanup(); }
});

it("never holds up the first message, or the first after a model change, to ask what the context holds", async () => {
  for (const model of [undefined, "two"]) {
    const f = setup("slow-window");
    try {
      await f.session.start();
      if (model) await f.session.setConfig("model", model);
      const answered = f.session.prompt("First").then(() => "answered");
      expect(await Promise.race([answered, new Promise((resolve) => setTimeout(resolve, 3000, "held up"))])).toBe("answered");
      expect(f.session.reportedContext).toEqual({ source: "agent", used: 1235, size: 200000 });
    } finally { await f.cleanup(); }
  }
});

it("keeps the turn going when Claude does not say what fills the context", async () => {
  const f = setup("silent-window");
  try {
    await f.session.start();
    await expect(f.session.contextBreakdown()).rejects.toThrow("in time");
    await f.session.prompt("Still here");
  } finally { await f.cleanup(); }
});

it("takes an effort for the model it starts with, before any model is chosen", async () => {
  const f = setup("default-model");
  try {
    await f.session.start();
    await f.session.setConfig("effort", "high");
    expect(f.session.reportedCapabilities.configOptions.find((row) => row.id === "effort")).toMatchObject({ currentValue: "high" });
    await f.session.prompt("Report configuration");
    expect(JSON.parse(f.output.join(""))).toMatchObject({ effort: "high" });
    // Claude does not repeat it when a turn begins. That is not a change.
    expect(f.session.reportedCapabilities.configOptions.find((row) => row.id === "effort")).toMatchObject({ currentValue: "high" });
  } finally { await f.cleanup(); }
});

it("names the model behind Claude's default", async () => {
  const f = setup("default-model");
  try {
    await f.session.start();
    expect(f.session.models.availableModels.map((row) => row.name)).toEqual(["Big (default)", "Big", "Small"]);
    expect(f.session.models.startingModelId).toBe("default");
    await f.session.setConfig("model", "small");
    expect(f.session.models).toMatchObject({ currentModelId: "small", startingModelId: undefined });
  } finally { await f.cleanup(); }
});

it("keeps rejected model changes out of accepted state", async () => {
  const f = setup("reject");
  try {
    await f.session.start();
    await expect(f.session.setConfig("model", "two")).rejects.toThrow("Model denied");
    expect(f.session.models.currentModelId).toBeUndefined();
  } finally { await f.cleanup(); }
});

it("does not accept settings during a turn, and waits for cancellation before another turn", async () => {
  const f = setup("wait");
  try {
    await f.session.start();
    const turn = f.session.prompt("Wait");
    await expect(f.session.setConfig("model", "one")).rejects.toThrow("current operation");
    await vi.waitFor(() => expect(f.wire()).toContain('"type":"user"'));
    await f.session.cancel();
    expect(await turn).toEqual({ stopReason: "cancelled" });
    expect(f.session.busy).toBe(false);
    await f.session.setConfig("model", "two");
  } finally { await f.cleanup(); }
});

it.each(["fail", "exit", "wrong-id"])("fails visibly on %s rather than treating it as a successful reply", async (scenario) => {
  const f = setup(scenario);
  try { await f.session.start(); await expect(f.session.prompt("Hello")).rejects.toThrow(); }
  finally { await f.cleanup(); }
});

it("closes its owned child when initialization times out", async () => {
  const f = setup("hang");
  try {
    const failure = await f.session.discover().catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(AgentTimeoutError);
    expect((failure as Error).message).toContain("in time"); expect(f.session.running).toBe(false);
  }
  finally { await f.cleanup(); }
});

it("runs a plan turn in Claude's plan mode, shows the plan as the reply, and restores the Act permission", async () => {
  const f = setup();
  try {
    await f.session.start();
    await f.session.setConfig("permissions", "acceptEdits");
    await f.session.setConfig("mode", "plan");
    const tool = vi.fn(); f.session.on("tool", tool);
    expect(await f.session.prompt("Plan it")).toEqual({ stopReason: "end_turn" });
    expect(f.output.join("")).toBe("1. Read the code\n2. Change it");
    expect(tool).not.toHaveBeenCalled();
    expect(f.wire()).toContain('"planAnswer":{"behavior":"deny"');
    await f.session.setConfig("permissions", "bypassPermissions");
    expect(f.session.reportedCapabilities.configOptions.find((row) => row.id === "mode")?.currentValue).toBe("plan");
    await f.session.setConfig("mode", "default");
    f.output.length = 0;
    await f.session.prompt("Do it");
    expect(JSON.parse(f.output.join(""))).toMatchObject({ permissions: "bypassPermissions" });
  } finally { await f.cleanup(); }
});

it("adds offered MCP servers to a real session, beside the agent's own", async () => {
  const f = setup("normal", { mcpServers: [{ name: "docs", command: "docs-mcp", args: [], env: [{ name: "TOKEN", value: "t" }] }] });
  try {
    await f.session.start();
    const wire = f.wire();
    expect(wire).toContain("--mcp-config");
    expect(wire).toContain("docs-mcp");
    expect(wire).not.toContain("--strict-mcp-config");
  } finally { await f.cleanup(); }
});

it("says it takes the browser tools it was offered over HTTP", async () => {
  const f = setup("normal", { mcpServers: [{ type: "http", name: "browser", url: "http://127.0.0.1:4100/mcp", headers: [] }] });
  try {
    await f.session.start();
    expect(f.wire()).toContain("http://127.0.0.1:4100/mcp");
    expect(f.session.reportedCapabilities.httpMcp).toBe(true);
  } finally { await f.cleanup(); }
});

it("reports a failed command's exit code apart from its output, and an automatic compaction", async () => {
  const f = setup("work");
  try {
    await f.session.start();
    const tool = vi.fn(); const compaction = vi.fn();
    f.session.on("tool", tool); f.session.on("compaction", compaction);
    await f.session.prompt("Build it");
    expect(tool).toHaveBeenLastCalledWith(expect.objectContaining({ toolCallId: "bash", status: "failed", details: { output: "error: build failed", exitCode: 2 } }));
    expect(compaction).toHaveBeenCalledExactlyOnceWith({ trigger: "auto", tokensBefore: 180000 });
  } finally { await f.cleanup(); }
});

it("keeps a background task's result from ending the user's turn, and hands Claude's own report on it over as a turn", async () => {
  const f = setup("background");
  try {
    await f.session.start();
    const wakes: Array<{ finished: Promise<{ stopReason?: string }>; detail?: string }> = [];
    const permission = vi.fn();
    f.session.on("wake", (wake) => wakes.push(wake));
    f.session.on("permission", permission);
    await expect(f.session.prompt("Build it")).resolves.toEqual({ stopReason: "end_turn" });
    expect(f.output[0]).toContain("\"model\"");
    await vi.waitFor(() => expect(wakes).toHaveLength(1));
    expect(wakes[0]!.detail).toBe("Build finished");
    expect(f.session.busy).toBe(true);
    await vi.waitFor(() => expect(permission).toHaveBeenCalledOnce());
    permission.mock.calls[0]![0].allow();
    await expect(wakes[0]!.finished).resolves.toEqual({ stopReason: "end_turn" });
    expect(f.output).toContain("The build finished; checking its log.");
    expect(f.wire()).toContain("\"wakeAnswer\":{\"behavior\":\"allow\"");
    expect(f.session.busy).toBe(false);
  } finally { await f.cleanup(); }
});

it("resets the context reading on /clear and /compact, and drops it when the compacted size is unknown", async () => {
  const f = setup();
  try {
    await f.session.start();
    const usage = vi.fn(); f.session.on("usage", usage);
    await f.session.prompt("First");
    expect(f.session.reportedContext).toEqual({ source: "agent", used: 1235, size: 200000 });
    await f.session.prompt("/compact");
    expect(f.session.reportedContext).toEqual({ source: "agent", used: 300, size: 200000 });
    expect(usage).toHaveBeenCalledWith({ context: { source: "agent", used: 300, size: 200000 } });
    await f.session.prompt("/clear");
    expect(f.session.reportedContext).toEqual({ source: "agent", used: 0, size: 200000 });
    await f.session.prompt("/compact quietly");
    expect(f.session.reportedContext).toBeUndefined();
  } finally { await f.cleanup(); }
});

it("fails a turn whose sign-in expired as a sign-in, not as Claude's raw text", async () => {
  const f = setup("signed-out");
  try {
    await f.session.start();
    await expect(f.session.prompt("Hello")).rejects.toMatchObject({ name: "AgentAuthRequiredError" });
  } finally { await f.cleanup(); }
});

it.each(["normal", "clear-init-first"])("keeps working after /clear and answers from the session Claude moved to (%s)", async (scenario) => {
  const f = setup(scenario);
  try {
    const first = await f.session.start();
    const configuration = vi.fn();
    await f.session.prompt("First");
    f.session.on("configuration", () => configuration(f.session.sessionId));
    await expect(f.session.prompt("/clear")).resolves.toEqual({ stopReason: "end_turn" });
    const cleared = f.session.sessionId;
    expect(cleared).not.toBe(first);
    expect(configuration).toHaveBeenLastCalledWith(cleared);
    f.output.length = 0;
    await expect(f.session.prompt("Second")).resolves.toEqual({ stopReason: "end_turn" });
    expect(f.output).toHaveLength(1);
    expect(f.session.sessionId).toBe(cleared);
    expect(f.wire()).toContain(`"session_id":"${cleared}"`);
  } finally { await f.cleanup(); }
});

it("sends a PDF as a document and refuses other binary files before anything is sent", async () => {
  const f = setup();
  try {
    await f.session.start();
    const file = (name: string, mimeType: string) => ({ type: "resource" as const, resource: { uri: `file:///tmp/${name}`, mimeType, blob: "JVBERi0xLjQ=" } });
    await expect(f.session.prompt([{ type: "text", text: "Open" }, file("a.zip", "application/zip")])).rejects.toThrow("PDF");
    expect(f.session.busy).toBe(false);
    expect(f.wire()).not.toContain('"type":"user"');
    await expect(f.session.prompt([{ type: "text", text: "Summarize" }, file("Q1%20report.pdf", "application/pdf")])).resolves.toEqual({ stopReason: "end_turn" });
    expect(f.wire()).toContain(JSON.stringify({ type: "document", title: "Q1 report.pdf", source: { type: "base64", media_type: "application/pdf", data: "JVBERi0xLjQ=" } }));
  } finally { await f.cleanup(); }
});

it("resumes a conversation kept in the config folder its own environment names, only in its own working folder", async () => {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), "capsule-claude-account-")));
  const cwd = path.join(root, "work"); const other = path.join(root, "other");
  mkdirSync(cwd); mkdirSync(other);
  // Capsule's own process points elsewhere, as it does for a second account.
  vi.stubEnv("CLAUDE_CONFIG_DIR", path.join(root, "first"));
  const create = (folder: string, account: string) => new DirectClaudeSession({ command: process.execPath, args: [fixture, "normal"], cwd: folder, timeoutMs: 2000,
    env: { ...process.env, ELECTRON_RUN_AS_NODE: "1", CLAUDE_CONFIG_DIR: path.join(root, account) } });
  const sessions: DirectClaudeSession[] = [];
  const open = (folder: string, account = "second") => { const session = create(folder, account); sessions.push(session); return session; };
  try {
    const first = open(cwd);
    const id = await first.start();
    await first.prompt("Hello");
    await first.close();
    await expect(open(cwd).start(id)).resolves.toBe(id);
    await expect(open(other).start(id)).rejects.toThrow("not found in this folder");
    await expect(open(cwd, "third").start(id)).rejects.toThrow("not found in this folder");
  } finally { await Promise.all(sessions.map((session) => session.close())); rmSync(root, { recursive: true, force: true }); }
});

it("names a missing working folder instead of blaming the installation", async () => {
  const root = mkdtempSync(path.join(tmpdir(), "capsule-claude-test-"));
  rmSync(root, { recursive: true, force: true });
  const session = new DirectClaudeSession({ command: process.execPath, args: [fixture, "normal"], cwd: root, timeoutMs: 2000, env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" } });
  await expect(session.start()).rejects.toThrow("folder is missing");
  await session.close();
});

it("counts the background tasks Claude lists between turns", async () => {
  const f = setup();
  try {
    const receive = (message: object) => (f.session as unknown as { receive(message: object): void }).receive(message);
    const list = (...ids: string[]) => receive({ type: "system", subtype: "background_tasks_changed", tasks: ids.map((task_id) => ({ task_id, task_type: task_id.startsWith("agent") ? "local_agent" : "shell", description: "Build" })) });
    expect(f.session.backgroundTasks).toBe(0);
    list("a", "b");
    expect(f.session.backgroundTasks).toBe(2);
    list("b", "agent-1");
    expect([f.session.backgroundTasks, f.session.subagentsAtWork]).toEqual([2, 1]);
    list("b");
    expect([f.session.backgroundTasks, f.session.subagentsAtWork]).toEqual([1, 0]);
    list();
    expect(f.session.backgroundTasks).toBe(0);
  } finally { await f.cleanup(); }
});

it("reads a file attached to an answer without asking again, and only that file", async () => {
  const f = setup("question");
  try {
    await f.session.start();
    const permission = vi.fn();
    f.session.on("permission", permission);
    const turn = f.session.prompt("Choose");
    await vi.waitFor(() => expect(permission).toHaveBeenCalledTimes(1));
    permission.mock.calls[0]![0].answer({ q0: ["Grid", 'Attached image "shot.png": "/shots/shot.png"'] }, ["/shots/shot.png"]);
    // The read went through on its own; writing it, and reading its neighbour, still ask.
    for (const [at, title] of [[1, "Allow Write?"], [2, "Allow Read?"]] as const) {
      await vi.waitFor(() => expect(permission).toHaveBeenCalledTimes(at + 1));
      expect(permission.mock.calls[at]![0].title).toBe(title);
      permission.mock.calls[at]![0].deny();
    }
    await turn.catch(() => undefined);
    expect(f.wire()).toContain('Grid, Attached image');
  } finally { await f.cleanup(); }
});

/** A goal's judgement is only in the saved conversation, so these agents save theirs in the test's own folder. */
async function goalSetup(scenario: string) {
  const root = mkdtempSync(path.join(tmpdir(), "capsule-claude-goal-"));
  vi.stubEnv("CLAUDE_CONFIG_DIR", path.join(root, "config"));
  const f = setup(scenario);
  const goals: Array<{ status: string; checks?: number; lastCheck?: string }> = [];
  f.session.on("goal", ({ objective, ...goal }) => { expect(objective).toBe("the tests pass"); goals.push(goal); });
  await f.session.start();
  const sent = () => f.wire().split("\n").filter(Boolean).map((line) => JSON.parse(line)).filter((row) => row.type === "user").map((row) => row.message.content);
  return { ...f, goals, sent, cleanup: async () => { await f.cleanup(); rmSync(root, { recursive: true, force: true }); } };
}

it("follows a goal through its checks to how Claude judged it", async () => {
  const f = await goalSetup("goal-met");
  try {
    expect(await f.session.prompt("ignored: Claude takes the goal alone", { objective: "the tests pass" })).toEqual({ stopReason: "end_turn" });
    expect(f.goals).toEqual([{ status: "active" }, { status: "active", checks: 1, lastCheck: "2 tests still fail" }, { status: "complete", checks: 1, lastCheck: "All tests pass." }]);
    // Claude Code's own replies about the goal are not part of its answer.
    expect(f.output).toEqual(["Working on it.", "Fixed them."]);
    expect(f.sent()).toEqual(["/goal the tests pass", "/goal clear"]);
  } finally { await f.cleanup(); }
});

it.each([
  ["goal-failed", { status: "blocked", checks: 1, lastCheck: "The server is gone." }],
  ["goal-waits", { status: "paused", checks: 1, lastCheck: "2 tests still fail" }],
  // Nothing says how it was judged, so nothing here claims it was met.
  ["goal-unsaid", { status: "ended", checks: 1, lastCheck: "2 tests still fail" }],
])("never calls a goal met unless Claude judged it so: %s", async (scenario, last) => {
  const f = await goalSetup(scenario);
  try {
    await f.session.prompt("", { objective: "the tests pass" });
    expect(f.goals.at(-1)).toEqual(last);
  } finally { await f.cleanup(); }
});

it("says why Claude dropped a goal over an error, and fails the turn with that error", async () => {
  const f = await goalSetup("goal-dropped");
  try {
    await expect(f.session.prompt("", { objective: "the tests pass" })).rejects.toThrow("Credit balance is too low");
    expect(f.goals.at(-1)).toMatchObject({ status: "blocked", lastCheck: expect.stringContaining("credit balance too low") });
  } finally { await f.cleanup(); }
});

it("takes a stopped goal back before the turn ends, so the next message is an ordinary one", async () => {
  const f = await goalSetup("goal-wait");
  try {
    const turn = f.session.prompt("", { objective: "the tests pass" });
    await vi.waitFor(() => expect(f.goals).toEqual([{ status: "active" }]));
    await f.session.cancel();
    expect(await turn).toEqual({ stopReason: "cancelled" });
    expect(f.goals.at(-1)).toEqual({ status: "paused" });
    expect(f.sent()).toEqual(["/goal the tests pass", "/goal clear"]);
    expect(f.session.busy).toBe(false);
    f.output.length = 0;
    await f.session.clearGoal();
    expect(f.output).toEqual([]);
  } finally { await f.cleanup(); }
});

it("keeps the agent when something that listens to it fails", async () => {
  const f = setup("normal");
  try {
    f.session.on("text", () => { throw new Error("database or disk is full"); });
    await f.session.start();
    expect(await f.session.prompt("Work")).toEqual({ stopReason: "end_turn" });
    expect(f.session.running).toBe(true);
    expect(await f.session.prompt("Again")).toEqual({ stopReason: "end_turn" });
  } finally { await f.cleanup(); }
});

it.each([["approval", "Bash"], ["approval-powershell", "PowerShell"]])("shows the command a request would run, and anything that changes what it may do (%s)", async (scenario, title) => {
  const f = setup(scenario);
  try {
    const asked: Array<{ details?: { preview?: string; toolCallId?: string } }> = [];
    f.session.on("permission", (request) => { asked.push(request); request.allow(); });
    await f.session.start();
    await f.session.prompt("Work");
    expect(asked[0]?.details).toMatchObject({ toolCallId: "tool", preview: "pwd", kind: "execute", command: "pwd", insists: false, subject: { kind: "execute", title, command: "pwd", paths: [] } });
  } finally { await f.cleanup(); }
  expect(readableInput({ command: "rm -rf build", description: "Clean up", run_in_background: false, dangerouslyDisableSandbox: true })).toBe("rm -rf build\ndangerouslyDisableSandbox: true");
  expect(readableInput({ url: "https://example.com", prompt: "Summarize" })).toBe("https://example.com\nprompt: Summarize");
  expect(readableInput({ title: "Broken link", description: "On the home page", public: false })).toBe("title: Broken link\ndescription: On the home page\npublic: false");
});

it("shows a change to a file as its lines, with whatever else was asked", () => {
  expect(readableInput({ file_path: "a.ts", content: "x\ny\n" })).toBe("+x\n+y");
  expect(readableInput({ file_path: "a.ts", old_string: "a\nb\nc", new_string: "a\nB\nc", replace_all: false })).toBe(" a\n-b\n+B\n c");
  expect(readableInput({ file_path: "a.ts", old_string: "a", new_string: "b", replace_all: true })).toBe("-a\n+b\nreplace_all: true");
  // Nothing to compare still says what was asked.
  expect(readableInput({ file_path: "a.ts", old_string: "a", new_string: "a\n" })).toBe("file_path: a.ts\nold_string: a\nnew_string: a\n");
});

it("puts a message into the turn under way, and ends the turn once Claude has read both", async () => {
  const f = setup("steer");
  try {
    await expect(f.session.steer("Too early")).rejects.toThrow("during its turn");
    await f.session.start();
    const turn = f.session.prompt("Work");
    await vi.waitFor(() => expect(f.wire()).toContain('"content":"Work"'));
    await expect(f.session.steer("/compact")).rejects.toThrow("during its turn");
    await f.session.steer("/work/a.ts needs tests too");
    expect(await turn).toEqual({ stopReason: "end_turn" });
    expect(f.wire()).toContain('"priority":"next"');
    await expect(f.session.steer("Too late")).rejects.toThrow("during its turn");
  } finally { await f.cleanup(); }
});

it("keeps the turn open for a message that arrived as it was ending", async () => {
  const f = setup("steer-late");
  try {
    await f.session.start();
    const turn = f.session.prompt("Work");
    await vi.waitFor(() => expect(f.wire()).toContain('"content":"Work"'));
    await f.session.steer("One more thing");
    expect(await turn).toEqual({ stopReason: "end_turn" });
    expect(f.output.join("")).toBe("Late answer");
  } finally { await f.cleanup(); }
});

it.each([["steer-stop", true], ["steer-stuck", false]] as const)("hands back what Claude had not read when the turn is stopped (%s)", async (scenario, running) => {
  const f = setup(scenario);
  try {
    const unread: string[] = [];
    const waiting: string[][] = [];
    f.session.on("unread", ({ texts }) => unread.push(...texts));
    f.session.on("steers", (event) => waiting.push([...event.unread]));
    await f.session.start();
    const turn = f.session.prompt("Work");
    await vi.waitFor(() => expect(f.wire()).toContain('"content":"Work"'));
    await f.session.steer("Also the tests");
    await vi.waitFor(() => expect(f.wire()).toContain("Also the tests"));
    await f.session.cancel();
    expect(await turn).toEqual({ stopReason: "cancelled" });
    expect(unread).toEqual(["Also the tests"]);
    // Said while it waits, so a restart can hand it back too, and withdrawn once the turn is over.
    expect(waiting).toEqual([["Also the tests"], []]);
    expect(f.wire()).toContain('"cancel_queued":true');
    // Claude that would still run it is closed, so it never does.
    expect(f.session.running).toBe(running);
  } finally { await f.cleanup(); }
});

it("keeps what an edit changed, in place of the sentence that says it worked", async () => {
  const f = setup("edit");
  try {
    const seen: Array<{ status?: string; details?: unknown }> = [];
    f.session.on("tool", (tool) => seen.push(tool));
    await f.session.start();
    await f.session.prompt("Work");
    expect(seen.at(-1)).toMatchObject({ toolCallId: "edit", status: "completed" });
    expect(seen.at(-1)?.details).toEqual({ changes: [{ path: "/work/a.ts", added: 1, removed: 1, patch: ["@@ -3,2 +3,2 @@\n same\n-one\n+two"] }] });
  } finally { await f.cleanup(); }
});

it.each([["steer-fail", ["Also the tests"]], ["steer-crash", ["Also the tests"]], ["steer-fail-on", []]] as const)("hands back what Claude had not read when its turn fails (%s)", async (scenario, expected) => {
  const f = setup(scenario);
  try {
    const unread: string[] = [];
    f.session.on("unread", ({ texts }) => unread.push(...texts));
    await f.session.start();
    const turn = f.session.prompt("Work").catch((error: unknown) => error);
    await vi.waitFor(() => expect(f.wire()).toContain('"content":"Work"'));
    await f.session.steer("Also the tests");
    expect(await turn).toBeInstanceOf(Error);
    // Claude that goes straight on to it reads it, so it is not sent twice.
    expect(unread).toEqual(expected);
  } finally { await f.cleanup(); }
});

it("does not hand back a message Claude's own transcript shows it read, when Claude crashes before saying so", async () => {
  const config = mkdtempSync(path.join(tmpdir(), "capsule-claude-config-"));
  vi.stubEnv("CLAUDE_CONFIG_DIR", config);
  const f = setup("steer-saved-crash");
  try {
    const unread: string[] = [];
    f.session.on("unread", ({ texts }) => unread.push(...texts));
    await f.session.start();
    const turn = f.session.prompt("Work").catch((error: unknown) => error);
    await vi.waitFor(() => expect(f.wire()).toContain('"content":"Work"'));
    await f.session.steer("Also the tests (read)");
    await f.session.steer("Leave the migrations alone");
    expect(await turn).toBeInstanceOf(Error);
    expect(unread).toEqual(["Leave the migrations alone"]);
  } finally { await f.cleanup(); rmSync(config, { recursive: true, force: true }); }
});

type Asked = Parameters<DirectAcpEvents["permission"]>[0];

it("keeps a background subagent's request open when the reply ends, and asks it again as a turn of its own", async () => {
  const f = setup("helper-asks");
  try {
    const asked: Asked[] = []; const wakes: Array<Promise<unknown>> = [];
    f.session.on("permission", (request) => asked.push(request)); f.session.on("wake", ({ finished }) => wakes.push(finished));
    await f.session.start();
    expect(await f.session.prompt("Review it")).toEqual({ stopReason: "end_turn" });
    expect(asked.map((request) => request.title)).toEqual(["Allow Bash for the subagent reviewer?"]);
    expect(f.wire()).not.toContain('"heard"');
    // The turn that showed it is over, so whoever recorded that turn asks for it again.
    asked[0]!.carry!();
    await asked[0]!.settled;
    expect([asked.length, wakes.length, f.session.busy]).toEqual([2, 1, true]);
    asked[1]!.allow(); asked[1]!.allow();
    expect(await wakes[0]).toEqual({ stopReason: "end_turn" });
    expect(f.session.busy).toBe(false);
    await vi.waitFor(() => expect(f.wire()).toContain('"heard":{"behavior":"allow"'));
  } finally { await f.cleanup(); }
});

it("refuses a background subagent's request when its turn is stopped", async () => {
  const f = setup("helper-asks-wait");
  try {
    const asked: Asked[] = []; f.session.on("permission", (request) => asked.push(request));
    await f.session.start();
    const turn = f.session.prompt("Review it");
    await vi.waitFor(() => expect(asked).toHaveLength(1));
    await f.session.cancel(); await turn;
    await vi.waitFor(() => expect(f.wire()).toContain('"heard":{"behavior":"deny"'));
    asked[0]!.carry!();
    expect(asked).toHaveLength(1);
  } finally { await f.cleanup(); }
});

it("shows what a subagent is doing on its own row, never as the reply, and counts its tokens", async () => {
  const f = setup("helpers");
  try {
    const tools: Array<Parameters<DirectAcpEvents["tool"]>[0]> = []; const usage = vi.fn();
    f.session.on("tool", (tool) => tools.push(tool)); f.session.on("usage", usage);
    await f.session.start();
    await f.session.prompt("Review it");
    expect(f.output.join("")).toBe("Done");
    expect(new Set(tools.map((tool) => tool.toolCallId))).toEqual(new Set(["spawn"]));
    expect(tools[0]).toMatchObject({ title: "Agent", status: "in_progress", delegation: { role: "reviewer", title: "Review the diff" } });
    expect(tools.find((tool) => tool.delegation?.step)).toMatchObject({ title: "Agent", delegation: { step: "Read /work/a.ts" } });
    expect(tools.some((tool) => tool.delegation?.totalTokens === 700)).toBe(true);
    expect(tools.at(-1)).toMatchObject({ status: "completed" });
    expect(usage.mock.lastCall![0].turn).toMatchObject({ inputTokens: 1200, outputTokens: 11 });
    // Claude counts up over the whole session; a turn is what was added.
    await f.session.prompt("Again");
    expect(usage.mock.lastCall![0].turn).toMatchObject({ inputTokens: 1200, outputTokens: 11 });
  } finally { await f.cleanup(); }
});

it("says why a subagent failed", async () => {
  const f = setup("helpers-fail");
  try {
    const tools: Array<Parameters<DirectAcpEvents["tool"]>[0]> = [];
    f.session.on("tool", (tool) => tools.push(tool));
    await f.session.start(); await f.session.prompt("Review it");
    expect(tools.at(-1)).toMatchObject({ toolCallId: "spawn", status: "failed", delegation: { totalTokens: 700, error: "Out of memory", finished: true } });
  } finally { await f.cleanup(); }
});

it("reports a subagent that finishes after the reply on the row that started it", async () => {
  const f = setup("helpers-late");
  try {
    const tools: Array<Parameters<DirectAcpEvents["tool"]>[0]> = [];
    f.session.on("tool", (tool) => tools.push(tool));
    await f.session.start(); await f.session.prompt("Review it");
    await vi.waitFor(() => expect(tools.at(-1)).toMatchObject({ toolCallId: "spawn", title: "Agent", status: "completed", delegation: { totalTokens: 900, finished: true } }));
  } finally { await f.cleanup(); }
});

it("shows both ends of output so long that Claude saved it to a file", async () => {
  const f = setup("long-output");
  try {
    const tools: Array<Parameters<DirectAcpEvents["tool"]>[0]> = [];
    f.session.on("tool", (tool) => tools.push(tool));
    await f.session.start(); await f.session.prompt("Test it");
    const details = tools.at(-1)!.details!;
    expect(details.output).toMatch(/^line 0\n/);
    expect(details.outputTail).toMatch(/\nline 4999$/);
    expect(details.omittedLines).toBeGreaterThan(4000);
  } finally { await f.cleanup(); }
});

it("says a limit once, as why the turn failed", async () => {
  const f = setup("limited");
  try {
    await f.session.start();
    await expect(f.session.prompt("Work")).rejects.toThrow("You've hit your limit");
    expect(f.output).toEqual([]);
  } finally { await f.cleanup(); }
});

it.each([
  ["retry", [{ text: "Claude is overloaded. Trying again in 20 seconds (attempt 2 of 10).", waiting: true }]],
  ["limit", [{ text: expect.stringMatching(/^Claude is at its usage limit until .+\.$/u), waiting: true }]],
  ["allowed", []],
  ["switched", [{ text: "Claude moved this conversation from One to Two on its own." }]],
  ["switched-local", []],
  ["warned", [{ text: "A hook stopped the edit." }]],
])("says what holds a turn up or changes it on its own (%s)", async (scenario, expected) => {
  const f = setup(scenario);
  try {
    const notices: unknown[] = []; f.session.on("notice", (notice) => notices.push(notice));
    await f.session.start();
    expect(await f.session.prompt("Work")).toEqual({ stopReason: "end_turn" });
    expect(notices).toEqual(expected);
    if (scenario === "switched") expect(f.session.models.currentModelId).toBe("two");
  } finally { await f.cleanup(); }
});

it("puts what an MCP server asks through Claude to the person, and says when it cannot", async () => {
  const ask = async (scenario: string, answer: (request: Asked) => void) => {
    const f = setup(scenario);
    try {
      const asked: Asked[] = []; const notices: string[] = [];
      f.session.on("permission", (request) => { asked.push(request); answer(request); }); f.session.on("notice", ({ text }) => notices.push(text));
      await f.session.start(); await f.session.prompt("Work");
      return { asked, notices, heard: JSON.parse(f.wire().split("\n").find((line) => line.includes('"heard"'))!).heard as unknown };
    } finally { await f.cleanup(); }
  };
  const form = await ask("elicit-form", (request) => request.answer!({ board: ["Phone"] }));
  expect(form.asked[0]?.details?.questions?.[0]).toMatchObject({ question: "Which board?\nboard", options: [{ label: "Web" }, { label: "Phone" }] });
  expect(form.heard).toEqual({ action: "accept", content: { board: "Phone" } });
  const confirm = await ask("elicit-confirm", (request) => request.deny());
  expect(confirm.asked[0]).toMatchObject({ title: "Allow what tracker asks?", details: { preview: "Delete 3 cards?", insists: true } });
  expect(confirm.heard).toEqual({ action: "decline" });
  const page = await ask("elicit-url", () => undefined);
  expect([page.asked, page.heard, page.notices]).toEqual([[], { action: "cancel" }, ["tracker asked you to open a page (example.com). Capsule can't do that yet, so it was declined."]]);
});

it("asks for the plan's limits once Claude runs, and not again straight after a turn", async () => {
  const f = setup("plan");
  try {
    await f.session.start();
    await vi.waitFor(() => expect(f.session.reportedSubscriptionUsage).toMatchObject({ tier: "max", window: { usedPercent: 31 }, weekly: { usedPercent: 64 } }));
    await f.session.prompt("Work");
    expect(f.wire().split('"get_usage"')).toHaveLength(2);
  } finally { await f.cleanup(); }
});

it("reports the account's limits as Claude sends them", async () => {
  const f = setup("limit");
  try {
    const changed = vi.fn(); f.session.on("subscription-usage", changed);
    await f.session.start();
    expect(f.session.reportedSubscriptionUsage).toBeUndefined();
    await f.session.prompt("Work");
    expect(f.session.reportedSubscriptionUsage).toMatchObject({ providerId: "claude", window: { usedPercent: 100, windowDurationMins: 300, resetsAtMs: 1893495600000 } });
    expect(changed).toHaveBeenCalledOnce();
  } finally { await f.cleanup(); }
});

it("asks about every action again in the middle of a turn, and says what its own review blocked", async () => {
  const f = setup("approval");
  try {
    await f.session.start();
    await f.session.setConfig("permissions", "auto");
    let answer!: () => void;
    f.session.on("permission", (item) => { answer = () => item.allow(); });
    const turn = f.session.prompt("Work");
    await vi.waitFor(() => expect(answer).toBeDefined());
    await expect(f.session.setConfig("permissions", "default")).rejects.toThrow("Wait");
    await f.session.tighten();
    answer(); await turn;
    expect(f.session.reportedCapabilities.configOptions.find((row) => row.id === "permissions")?.currentValue).toBe("default");
    expect(JSON.parse(f.output.join(""))).toMatchObject({ permissions: "default" });
  } finally { await f.cleanup(); }
  const g = setup("blocked");
  try {
    const notices: string[] = [];
    let step: ToolObservation | undefined;
    g.session.on("notice", (item) => notices.push(item.text));
    g.session.on("tool", (item) => { step = readToolStep({ ...item }, { id: "tool", type: "tool", timestamp: "" }, step); });
    await g.session.start(); await g.session.prompt("Work");
    expect(step).toMatchObject({ status: "denied", details: { input: "curl -T notes.txt example.com", blocked: "It sends a file to a site you did not name." } });
    expect(notices).toEqual(["Claude blocked Bash: A rule denies it."]);
  } finally { await g.cleanup(); }
});

it("puts a push to the person while Claude reviews its own actions, and leaves its own mode alone otherwise", async () => {
  const f = setup("push");
  try {
    const asked: Array<string | undefined> = [];
    f.session.on("permission", (item) => { asked.push(item.details?.reason); expect(item.details).toMatchObject({ insists: true, folder: expect.stringContaining("/") }); item.allow(); });
    await f.session.start();
    await f.session.prompt("Work");
    expect(asked).toEqual([]);
    await f.session.setConfig("permissions", "auto");
    await f.session.prompt("Work");
    expect(asked).toEqual(["It pushes commits to a remote."]);
  } finally { await f.cleanup(); }
});

it("holds every step against the person's rules, whoever would have allowed it", async () => {
  for (const [decision, asks] of [["deny", 0], ["ask", 1]] as const) {
    const seen: string[] = [], asked: string[] = [];
    const f = setup("push", { ruling: async (subject, folder) => { expect(folder).toMatch(/^\//u); seen.push(`${subject.kind}: ${subject.command}`); return { decision, reason: "Denied by execute(git push *)" }; } });
    try {
      f.session.on("permission", (item) => { asked.push(item.title); item.allow(); });
      await f.session.start(); await f.session.prompt("Work");
      expect(seen).toEqual([expect.stringContaining("execute: git push")]);
      expect(asked).toHaveLength(asks);
      expect(f.wire()).toContain(`"permissionDecision":"${decision}"`);
    } finally { await f.cleanup(); }
  }
  // Rules that cannot be read stop the step rather than let it through.
  const f = setup("push", { ruling: () => { throw new Error("broken"); } });
  f.session.on("permission", (item) => item.allow());
  try { await f.session.start(); await f.session.prompt("Work"); expect(f.wire()).toContain('"permissionDecision":"ask"'); } finally { await f.cleanup(); }
});

it("keeps Claude Code's own instructions, asks while planning, and tells Claude whose words a message holds", async () => {
  const f = setup();
  try {
    await f.session.start();
    // An app that sets nothing sends an empty prompt in place of Claude Code's own.
    expect(f.wire()).toContain('"subtype":"initialize"');
    expect(f.wire()).not.toContain('"systemPrompt"');
    expect(f.wire()).toContain("useAutoModeDuringPlan");
    expect(f.wire()).toMatch(/thinking-display[=", ]+summarized/u);
    await f.session.prompt("Mine");
    await f.session.prompt("Another agent's", undefined, true);
    const sent = f.wire().split("\n").filter((line) => line.includes('"type":"user"')).map((line) => JSON.parse(line) as { origin?: object; isSynthetic?: boolean; client_composed?: boolean });
    expect(sent[0]).toMatchObject({ origin: { kind: "human" } });
    expect(sent[1]).toMatchObject({ isSynthetic: true, client_composed: true });
    expect(sent[1]).not.toHaveProperty("origin");
  } finally { await f.cleanup(); }
});

it("puts what PowerShell cannot undo to the person too, and reads folders from where Claude works now", async () => {
  // Linux keeps temporary folders in /tmp, where deleting never asks.
  vi.stubEnv("TMPDIR", "/var/tmp");
  const moved = path.join(mkdtempSync(path.join(tmpdir(), "capsule-claude-moved-")), "folder");
  vi.stubEnv("CAPSULE_CLAUDE_TEST_CWD", moved);
  const asks = async (scenario: string, before?: (cwd: string) => void) => {
    const f = setup(scenario);
    try {
      const asked: Array<string | undefined> = [];
      f.session.on("permission", (item) => { asked.push(item.details?.reason); item.allow(); });
      before?.(f.cwd);
      await f.session.start(); await f.session.setConfig("permissions", "auto"); await f.session.prompt("Work");
      return asked;
    } finally { await f.cleanup(); }
  };
  const outside = ["It deletes something outside this folder."];
  try {
    expect(await asks("push-powershell")).toEqual(outside);
    expect(await asks("push-home")).toEqual([]);
    expect(await asks("push-home", (cwd) => {
      const git = (...args: string[]) => execFileSync("git", ["-c", "user.name=Test", "-c", "user.email=test@example.com", ...args], { cwd, stdio: "ignore" });
      git("init"); git("commit", "--allow-empty", "-m", "start"); git("worktree", "add", ".claude/worktrees/probe", "-b", "probe");
      writeFileSync(moved, path.join(cwd, ".claude/worktrees/probe"));
    })).toEqual(outside);
  } finally { rmSync(path.dirname(moved), { recursive: true, force: true }); }
});

it("gives Claude's own reason when the account has no access, instead of asking to sign in again", async () => {
  const f = setup("no-access");
  try {
    await f.session.start();
    const failure = await f.session.prompt("Hello").catch((error: unknown) => error as Error);
    expect(failure).toMatchObject({ name: "Error", message: expect.stringContaining("Contact your administrator") });
  } finally { await f.cleanup(); }
});

it("still names a step and its exit code after hundreds of others in the turn", async () => {
  const f = setup("many-steps");
  try {
    const tools: Array<Parameters<DirectAcpEvents["tool"]>[0]> = []; f.session.on("tool", (tool) => tools.push(tool));
    await f.session.start(); await f.session.prompt("Hello");
    expect(tools.at(-1)).toMatchObject({ toolCallId: "b299", title: "Bash", status: "failed", details: { exitCode: 3 } });
  } finally { await f.cleanup(); }
});

it("keeps the plan Claude makes one task at a time, across turns, and starts a new one after it is done", async () => {
  const f = setup("tasks");
  try {
    const plans: string[][] = []; f.session.on("plan", ({ entries }) => plans.push(entries.map((entry) => `${entry.content}: ${entry.status}`)));
    await f.session.start(); await f.session.prompt("Hello");
    expect(plans.at(-1)).toEqual(["Read the code: completed", "Change it: pending"]);
    expect(plans).toHaveLength(3);
    await f.session.prompt("Go on");
    expect(f.wire()).toContain('"planTools":"1"');
    expect(plans.slice(3)).toEqual([["Read the code: completed", "Change it: completed"], ["Ship it: pending"]]);
  } finally { await f.cleanup(); }
});

it("gives Claude a command last, after the files and history that come with it, and leaves other messages as they are", async () => {
  const f = setup();
  try {
    await f.session.start();
    const image = { type: "image" as const, mimeType: "image/png", data: "aW1hZ2U=" };
    await f.session.prompt([{ type: "text", text: "Earlier" }, { type: "text", text: "/review this" }, image]);
    await f.session.prompt([{ type: "text", text: "/usr/bin is empty" }, image]);
    const sent = f.wire().split("\n").filter((line) => line.includes('"type":"user"')).map((line) => (JSON.parse(line) as { message: { content: Array<{ type: string; text?: string }> } }).message.content.map((block) => block.text ?? block.type));
    expect(sent).toEqual([["Earlier", "image", "/review this"], ["/usr/bin is empty", "image"]]);
  } finally { await f.cleanup(); }
});

it("drops what a lost connection cut off once Claude writes the reply again, and keeps it when nothing follows", async () => {
  const replies = async (scenario: string) => {
    const f = setup(scenario);
    try {
      const said: string[] = [""];
      f.session.on("text", ({ text, thought }) => { if (!thought) said[said.length - 1] += text; }); f.session.on("message-end", () => said.push(""));
      f.session.on("text-withdrawn", () => { said[said.length - 1] = ""; });
      await f.session.start();
      await f.session.prompt("Work").catch(() => undefined);
      return said.filter(Boolean);
    } finally { await f.cleanup(); }
  };
  const [whole, ...more] = await replies("reply-again");
  expect(JSON.parse(whole!)).toMatchObject({ permissions: "default" });
  expect(more).toEqual([]);
  expect(await replies("reply-lost")).toEqual(["Half a rep"]);
});

it("goes on when Claude moves into a worktree of the same repository, after a restart too, and never into another folder", async () => {
  const moved = path.join(mkdtempSync(path.join(tmpdir(), "capsule-claude-moved-")), "folder");
  vi.stubEnv("CAPSULE_CLAUDE_TEST_CWD", moved);
  const f = setup();
  const git = (...args: string[]) => execFileSync("git", ["-c", "user.name=Test", "-c", "user.email=test@example.com", ...args], { cwd: f.cwd, stdio: "ignore" });
  try {
    git("init"); git("commit", "--allow-empty", "-m", "start");
    git("worktree", "add", ".claude/worktrees/probe", "-b", "probe");
    const notices: string[] = []; f.session.on("notice", ({ text }) => notices.push(text));
    await f.session.start();
    await f.session.prompt("First");
    writeFileSync(moved, path.join(f.cwd, ".claude/worktrees/probe"));
    for (let turn = 0; turn < 2; turn += 1) expect(await f.session.prompt("Go on")).toEqual({ stopReason: "end_turn" });
    const says = "Claude now works in a worktree of its own, .claude/worktrees/probe. Files and Review still show this conversation's folder.";
    expect(notices).toEqual([says]);
    writeFileSync(moved, f.cwd);
    await f.session.prompt("Back");
    expect(notices).toEqual([says, "Claude is back in this conversation's folder."]);
    writeFileSync(moved, realpathSync(tmpdir()));
    await expect(f.session.prompt("Elsewhere")).rejects.toThrow("different session or working folder");
  } finally { await f.cleanup(); rmSync(path.dirname(moved), { recursive: true, force: true }); }
});

it("offers fast mode only for a model that has it, off until chosen, and never carries it to another model", async () => {
  const speed = (f: ReturnType<typeof setup>) => f.session.reportedCapabilities.configOptions.find((row) => row.id === "speed");
  const asked = (f: ReturnType<typeof setup>) => f.wire().split("\n").filter((line) => line.includes("fastMode")).map((line) => JSON.parse(line).request.settings);
  const plain = setup();
  try {
    await plain.session.start(); await plain.session.setConfig("model", "one");
    expect(speed(plain)).toBeUndefined();
    await expect(plain.session.setConfig("speed", "fast")).rejects.toThrow("reported");
  } finally { await plain.cleanup(); }
  const f = setup("fast");
  try {
    await f.session.start(); await f.session.setConfig("model", "one"); await f.session.prompt("Work");
    expect(speed(f)).toMatchObject({ currentValue: "default", choices: [{ value: "default", name: "Standard" }, { value: "fast", name: "Fast" }] });
    expect(asked(f)).toEqual([]);
    await f.session.setConfig("speed", "fast");
    expect(speed(f)?.currentValue).toBe("fast");
    await f.session.setConfig("model", "two");
    expect(speed(f)).toBeUndefined();
    await f.session.setConfig("model", "one");
    expect(speed(f)?.currentValue).toBe("default");
    expect(asked(f)).toEqual([{ fastMode: true }, { fastMode: false }]);
  } finally { await f.cleanup(); }
});

it.each([
  ["fast-paused", ["Fast mode is paused after a rate limit. Claude replies at standard speed until it is back.", "Fast mode is paused after a rate limit. Claude replies at standard speed until it is back."]],
  ["fast-refused", ["Claude did not use fast mode, because usage credits are turned off for this account. It replied at standard speed."]],
  ["fast", []],
])("says once when fast mode was asked for and not used (%s)", async (scenario, expected) => {
  const f = setup(scenario);
  try {
    const notices: string[] = []; f.session.on("notice", ({ text }) => notices.push(text));
    await f.session.start(); await f.session.setConfig("model", "one"); await f.session.setConfig("speed", "fast");
    for (let turn = 0; turn < (scenario === "fast-refused" ? 2 : 4); turn += 1) await f.session.prompt("Work");
    expect(notices).toEqual(expected);
    // Nobody asked for it, so nothing is said when it is off.
    await f.session.setConfig("speed", "default"); await f.session.prompt("Work");
    expect(notices).toEqual(expected);
  } finally { await f.cleanup(); }
});
