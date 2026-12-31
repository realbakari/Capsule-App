import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, expect, it, vi } from "vitest";
import { AgentElsewhereError, AgentTimeoutError, type DirectAcpEvents } from "@capsule/acp";
import { DirectCodexSession } from "./session.js";

const fixture = fileURLToPath(new URL("./fixtures/agent.mjs", import.meta.url));
const sessions: DirectCodexSession[] = [];
function create(scenario = "normal", model?: string, cwd = process.cwd()) {
  const session = new DirectCodexSession({ command: process.execPath, args: [fixture, scenario], cwd, model, goalStepMs: 200, commandLookMs: 100,
    timeoutMs: ["hang", "missing-interrupt"].includes(scenario) ? 1000 : 3000, env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" } });
  sessions.push(session); return session;
}
afterEach(async () => { await Promise.all(sessions.splice(0).map((session) => session.close())); });

const names = (session: DirectCodexSession) => session.backgroundList.map((task) => task.name);

it("discovers model-specific controls without creating a thread or sending a prompt", async () => {
  const session = create("discovery");
  const output: string[] = []; session.on("text", (event) => output.push(event.text));
  await session.discover();
  expect(session.sessionId).toBeUndefined();
  expect(session.models.currentModelId).toBe("model-one");
  expect(session.models.availableModels.map((row) => row.modelId)).toEqual(["model-one", "model-two"]);
  expect(session.reportedCapabilities.configOptions.find((row) => row.id === "reasoning_effort")?.currentValue).toBe("medium");
  const other = create("discovery", "model-two"); await other.discover();
  expect(other.reportedCapabilities.configOptions.find((row) => row.id === "reasoning_effort")?.choices.map((row) => row.value)).toEqual(["low"]);
  expect(output).toEqual([]);
  await session.close(); expect(session.running).toBe(false);
});

it("carries model, effort and reversible permissions to actual turn requests", async () => {
  const session = create("settings");
  const output: string[] = [];
  session.on("text", (event) => output.push(event.text));
  await session.start();
  await session.setConfig("reasoning_effort", "high");
  await session.setConfig("permissions", "full-access");
  await session.prompt("Work");
  expect(JSON.parse(output[0]!)).toEqual({ model: "model-one", effort: "high", approvalPolicy: "never", sandboxPolicy: { type: "dangerFullAccess" } });
  await session.setConfig("model", "model-two");
  await expect(session.setConfig("reasoning_effort", "high")).rejects.toThrow("not reported");
  await session.setConfig("permissions", "supervised");
  await session.prompt("Continue");
  expect(JSON.parse(output[1]!)).toEqual({ model: "model-two", effort: "low", approvalPolicy: "untrusted", sandboxPolicy: { type: "readOnly", networkAccess: false } });
  // Auto keeps the network closed and the person, not Codex's reviewer, answering for anything past the folder.
  await session.setConfig("permissions", "auto");
  await session.prompt("Go on");
  expect(JSON.parse(output[2]!)).toEqual({ model: "model-two", effort: "low", approvalPolicy: "on-request", sandboxPolicy: { type: "workspaceWrite", networkAccess: false } });
});

it("offers a faster speed only for a model that reports one, never turns it on by itself, and turns it off again", async () => {
  const speed = (session: DirectCodexSession) => session.reportedCapabilities.configOptions.find((row) => row.id === "speed");
  const plain = create("settings"); await plain.start();
  expect(speed(plain)).toBeUndefined();
  await expect(plain.setConfig("speed", "priority")).rejects.toThrow("not reported");

  // It can be chosen before there is a conversation.
  const found = create("speeds"); await found.discover();
  expect(speed(found)?.currentValue).toBe("default");

  const session = create("speeds"); const sent: Array<{ serviceTier?: string }> = [];
  session.on("text", (event) => sent.push(JSON.parse(event.text)));
  await session.start();
  expect(speed(session)).toMatchObject({ currentValue: "default", choices: [{ value: "default", name: "Standard" }, { value: "priority", name: "Fast", description: "2x speed, increased usage" }] });
  await session.prompt("Work");
  await session.setConfig("speed", "priority"); await session.prompt("Work");
  await expect(session.setConfig("speed", "turbo")).rejects.toThrow("not reported");
  // The next model has no faster speed, so the conversation goes back to standard and stays there.
  await session.setConfig("model", "model-two"); await session.prompt("Work");
  expect(speed(session)).toBeUndefined();
  await session.setConfig("model", "model-one");
  expect(speed(session)?.currentValue).toBe("default");
  expect(sent.map((turn) => turn.serviceTier)).toEqual(["default", "priority", "default"]);
});

it("shows the speed the person set in Codex, and leaves one it cannot name alone", async () => {
  const start = async (scenario: string) => {
    const session = create(scenario); const sent: Array<{ serviceTier?: string }> = [];
    session.on("text", (event) => sent.push(JSON.parse(event.text)));
    await session.start(); await session.prompt("Work");
    return [session.reportedCapabilities.configOptions.find((row) => row.id === "speed")?.currentValue, sent[0]?.serviceTier];
  };
  expect(await start("speeds-on")).toEqual(["priority", "priority"]);
  expect(await start("speeds-other")).toEqual([undefined, undefined]);
});

it("does not change permissions or effort during an active turn", async () => {
  const session = create("wait"); await session.start();
  const turn = session.prompt("Work");
  await expect(session.setConfig("permissions", "full-access")).rejects.toThrow("Wait");
  await expect(session.setConfig("reasoning_effort", "high")).rejects.toThrow("Wait");
  await session.cancel();
  expect(await turn).toEqual({ stopReason: "cancelled" });
  expect(session.reportedCapabilities.configOptions.find((option) => option.id === "permissions")?.currentValue).toBe("supervised");
});

it("preserves the CLI's configured model unless the user explicitly selects one", async () => {
  const session = create("configured"); await session.start();
  expect(session.models.currentModelId).toBe("model-two");
  expect(session.reportedCapabilities.configOptions.find((row) => row.id === "reasoning_effort")?.currentValue).toBe("low");
});

it.each(["normal", "early"])("streams consecutive %s turns once, with model selection, tools, plans and usage", async (scenario) => {
  const session = create(scenario);
  const output: string[] = []; const tools: unknown[] = []; const plans: unknown[] = []; const usage: unknown[] = [];
  session.on("text", (event) => output.push(event.text)); session.on("tool", (event) => tools.push(event));
  session.on("plan", (event) => plans.push(event)); session.on("usage", (event) => usage.push(event));
  expect(await session.start()).toBe("native-thread");
  await expect(session.prompt("First")).resolves.toEqual({ stopReason: "end_turn" });
  await session.setConfig("model", "model-two");
  await expect(session.prompt("Next")).resolves.toEqual({ stopReason: "end_turn" });
  expect(output).toEqual(["Hello model-one", "Hello model-two"]);
  expect(tools[1]).toMatchObject({ status: "completed", title: "pwd", details: { output: "/fixture" } });
  expect(plans[0]).toEqual({ entries: [{ id: "0", content: "Inspect", status: "completed" }] });
  expect(usage[0]).toMatchObject({ context: { used: 20, size: 1000 }, turn: { inputTokens: 8, cachedReadTokens: 3 } });
  expect(session.models.currentModelId).toBe("model-two");
});

it("rejects unreported models and carries images", async () => {
  await expect(create("normal", "invented").start()).rejects.toThrow("not reported");
  const session = create("image"); await session.start();
  await expect(session.setConfig("model", "invented")).rejects.toThrow("not reported");
  expect(await session.prompt([{ type: "image", mimeType: "image/png", data: "aW1hZ2U=" }])).toEqual({ stopReason: "end_turn" });
});

it("keeps a failed command distinct from a completed agent turn", async () => {
  const session = create("command-failed");
  const tools: unknown[] = [];
  session.on("tool", (tool) => tools.push(tool));
  await session.start();
  expect(await session.prompt("Inspect")).toEqual({ stopReason: "end_turn" });
  expect(tools[1]).toMatchObject({ status: "failed", details: { input: "pwd", output: "/fixture" } });
});

it("resumes only the exact saved thread and working folder without replaying history", async () => {
  const session = create(); const output: string[] = []; session.on("text", (event) => output.push(event.text));
  expect(await session.start("native-thread")).toBe("native-thread");
  await session.prompt("Continue"); expect(output).toEqual(["Hello model-one"]);
  await expect(create("wrong-id").start("native-thread")).rejects.toThrow("requested conversation");
  await expect(create("wrong-folder").start()).rejects.toThrow("different working folder");
  await expect(create().start("missing")).rejects.toThrow("Session not found");
});

it("recovers an archived native thread without replacing its identity or replaying history", async () => {
  const session = create("archived"); const output: string[] = [];
  session.on("text", (event) => output.push(event.text));
  expect(await session.start("native-thread")).toBe("native-thread");
  await session.prompt("Continue");
  expect(output).toEqual(["Hello model-one"]);
  await expect(create("archived-denied").start("native-thread")).rejects.toThrow("Unarchive denied");
  await expect(create("archived-still").start("native-thread")).rejects.toThrow("is archived");
  await expect(create("archived").start("missing")).rejects.toThrow("Session not found");
});

it.each(["approval", "file-approval"])("surfaces %s and accepts only one action", async (scenario) => {
  const session = create(scenario); await session.start();
  let request: Parameters<DirectAcpEvents["permission"]>[0] | undefined;
  session.on("permission", (event) => { request = event; event.allow(); event.allow(); });
  expect(await session.prompt("Work")).toEqual({ stopReason: "end_turn" });
  expect(request?.details).toMatchObject({ preview: "pwd", reason: "Inspect the working folder", canApproveOnce: true });
  await request?.settled;
});

it("names the exact command, or every file a change touches, for the person or preset that answers", async () => {
  const ask = async (scenario: string) => {
    const session = create(scenario); await session.start();
    let details: Parameters<DirectAcpEvents["permission"]>[0]["details"];
    session.on("permission", (event) => { details = event.details; event.allow(); });
    await session.prompt("Work");
    return details;
  };
  expect(await ask("approval")).toMatchObject({ kind: "execute", command: "pwd", insists: false, subject: { kind: "execute", command: "pwd" } });
  expect(await ask("beyond-approval")).toMatchObject({ kind: "execute", insists: true, preview: "pwd\n{\"host\":\"example.com\"}\nWrite /tmp/cache" });
  const unnamed = await ask("file-approval");
  expect([unnamed?.kind, unnamed?.locations, unnamed?.command, unnamed?.insists]).toEqual(["edit", [], undefined, true]);
  expect(await ask("file-change-approval")).toMatchObject({ kind: "delete", locations: ["src/a.ts", "src/b.ts", "src/old.ts"],
    parts: [{ kind: "delete", paths: ["src/old.ts"] }, { kind: "edit", paths: ["src/a.ts", "src/b.ts"] }] });
});

it("declines approvals and fails closed when no UI handles them", async () => {
  const session = create("approval"); await session.start();
  session.on("permission", (event) => event.deny());
  expect(await session.prompt("Work")).toEqual({ stopReason: "cancelled" });
  const unattended = create("approval"); await unattended.start();
  expect(await unattended.prompt("Work")).toEqual({ stopReason: "cancelled" });
});

it("interrupts a turn, refuses overlap, and allows the next turn", async () => {
  const session = create("wait"); await session.start();
  const turn = session.prompt("Work");
  await expect(session.prompt("Too soon")).rejects.toThrow("already running");
  await session.cancel(); expect(await turn).toEqual({ stopReason: "cancelled" });
  const next = session.prompt("Next"); await session.cancel(); expect(await next).toEqual({ stopReason: "cancelled" });
});

it.each([["fail", "Model unavailable"], ["exit", "stopped"]])("settles %s rather than leaving the turn spinning", async (scenario, error) => {
  const session = create(scenario); await session.start();
  await expect(session.prompt("Work")).rejects.toThrow(error); expect(session.busy).toBe(false);
});

it.each([["hang", "did not answer"], ["malformed", "invalid"]])("cleans up %s initialization", async (scenario, error) => {
  const session = create(scenario); await expect(session.start()).rejects.toThrow(error); expect(session.running).toBe(false);
});

it.each(["active", "ephemeral"])("refuses a saved %s thread", async (scenario) => {
  await expect(create(scenario).start("native-thread")).rejects.toThrow("not idle and durable");
});

it("waits for interruption completion, not merely its acknowledgement", async () => {
  const session = create("slow-interrupt"); await session.start();
  const turn = session.prompt("Work");
  const stopped = session.cancel();
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(session.busy).toBe(true);
  await expect(session.prompt("Overlap")).rejects.toThrow("already running");
  await stopped; await expect(turn).resolves.toEqual({ stopReason: "cancelled" });
});

it("closes a connection whose interrupted turn never finishes", async () => {
  const session = create("missing-interrupt"); await session.start();
  const turn = expect(session.prompt("Work")).rejects.toThrow("closed");
  await expect(session.cancel()).rejects.toThrow("did not confirm");
  await turn; expect(session.running).toBe(false);
});

it("runs a plan turn read-only without approval prompts and returns to the conversation's permissions for Act", async () => {
  const session = create("settings");
  const output: string[] = [];
  session.on("text", (event) => output.push(event.text));
  await session.start();
  await session.setConfig("permissions", "full-access");
  await session.setConfig("mode", "plan");
  await session.prompt("Plan");
  expect(JSON.parse(output[0]!)).toMatchObject({ approvalPolicy: "never", sandboxPolicy: { type: "readOnly", networkAccess: false } });
  await session.setConfig("mode", "default");
  await session.prompt("Act");
  expect(JSON.parse(output[1]!)).toMatchObject({ approvalPolicy: "never", sandboxPolicy: { type: "dangerFullAccess" } });
});

it("puts the agent's questions to the person and returns the answers by id", async () => {
  const session = create("question"); await session.start();
  const text: string[] = [];
  session.on("text", ({ text: chunk }) => text.push(chunk));
  session.on("permission", (event) => {
    expect(event.details?.questions?.map((question) => [question.id, question.allowOther, question.secret])).toEqual([["db", false, false], ["token", true, true]]);
    event.answer?.({ db: ["Postgres"], token: ["secret-value"] });
  });
  expect(await session.prompt("Set up storage")).toEqual({ stopReason: "end_turn" });
  expect(text.join("")).toBe("Using Postgres with 1 token");
});

it("names a missing working folder instead of blaming the installation", async () => {
  const missing = path.join(tmpdir(), "capsule-codex-missing-folder", "gone");
  const start = (command: string, cwd: string) => {
    const session = new DirectCodexSession({ command, args: [fixture, "normal"], cwd, timeoutMs: 3000, env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" } });
    sessions.push(session); return session.start();
  };
  await expect(start(process.execPath, missing)).rejects.toThrow("folder is missing");
  await expect(start(path.join(missing, "codex"), process.cwd())).rejects.toThrow("Could not start Codex");
});

it("resumes a long conversation without asking for its whole history", async () => {
  const session = create("long-history");
  await expect(session.start("native-thread")).resolves.toBe("native-thread");
});

it("resumes on a Codex that does not know the option to leave history out", async () => {
  const session = create("strict-params");
  await expect(session.start("native-thread")).resolves.toBe("native-thread");
});

it.each(["long-output", "oversized-output"])("finishes a turn whose tool printed %s", async (scenario) => {
  const session = create(scenario);
  const output: string[] = [];
  const tools: Array<Parameters<DirectAcpEvents["tool"]>[0]> = [];
  session.on("text", (event) => output.push(event.text));
  session.on("tool", (event) => tools.push(event));
  await session.start();
  expect(await session.prompt("Work")).toEqual({ stopReason: "end_turn" });
  expect(output.join("")).toBe("Hello model-one");
  // Kept short once read; one too large to read is left out, not fatal.
  expect(tools.some((tool) => tool.toolCallId === "long")).toBe(scenario === "long-output");
  expect(JSON.stringify(tools).length).toBeLessThan(64 * 1024);
});

it.each(["normal", "early"])("keeps the agent when something that listens to %s activity fails", async (scenario) => {
  const session = create(scenario);
  session.on("text", () => { throw new Error("database or disk is full"); });
  await session.start();
  expect(await session.prompt("Work")).toEqual({ stopReason: "end_turn" });
  expect(session.running).toBe(true);
});

it("says a timeout is a timeout", async () => {
  await expect(create("hang").start("native-thread")).rejects.toBeInstanceOf(AgentTimeoutError);
});

const goalEvents = (session: DirectCodexSession) => {
  const goals: string[] = []; const output: string[] = [];
  session.on("goal", (goal) => goals.push(goal.status)); session.on("text", (event) => output.push(event.text));
  return { goals, output };
};

it("keeps one turn open across every step Codex takes toward a goal", async () => {
  const session = create("goal"); await session.start();
  const { goals, output } = goalEvents(session);
  expect(await session.prompt("Work toward it", { objective: "The tests pass" })).toEqual({ stopReason: "end_turn" });
  expect(output.join("")).toBe("Step 1. Step 2. Step 3. ");
  expect(goals).toEqual(["active", "complete"]);
  // An ordinary message afterwards is an ordinary turn.
  expect(session.busy).toBe(false);
});

it("reports a goal Codex could not reach as blocked", async () => {
  const session = create("goal-blocked"); await session.start();
  const { goals } = goalEvents(session);
  await session.prompt("Work toward it", { objective: "The tests pass" });
  expect(goals).toEqual(["active", "blocked"]);
});

it("pauses the goal before stopping its step, so none follows", async () => {
  const session = create("goal-wait"); await session.start();
  const { goals } = goalEvents(session);
  const turn = session.prompt("Work toward it", { objective: "The tests pass" });
  await vi.waitFor(() => expect(goals).toEqual(["active"]));
  await session.cancel();
  expect(await turn).toEqual({ stopReason: "cancelled" });
  expect(goals).toEqual(["active", "paused"]);
  expect(session.running).toBe(true);
});

it("ends the turn, and pauses the goal, when Codex starts nothing more", async () => {
  const session = create("goal-idle"); await session.start();
  const { goals, output } = goalEvents(session);
  expect(await session.prompt("Work toward it", { objective: "The tests pass" })).toEqual({ stopReason: "end_turn" });
  expect(output.join("")).toBe("Step 1. ");
  expect(goals).toEqual(["active", "paused"]);
});

it("stops a goal turn Codex starts on its own when a conversation is loaded", async () => {
  const session = create("goal-active"); await session.start("native-thread");
  await new Promise((resolve) => setTimeout(resolve, 100));
  const { output } = goalEvents(session);
  await session.prompt("Something else");
  expect(output.join("")).toBe("Hello model-one");
});

it("says so when this Codex keeps no goals, and still takes ordinary messages", async () => {
  const session = create("no-goals"); await session.start("native-thread");
  await expect(session.prompt("Work toward it", { objective: "The tests pass" })).rejects.toThrow("Update Codex");
  await session.clearGoal();
  expect(await session.prompt("Hello")).toEqual({ stopReason: "end_turn" });
});

it("puts a message into the turn under way, and refuses one when none is running", async () => {
  const session = create("wait"); await session.start();
  const said: string[] = []; session.on("text", (chunk) => { if (!chunk.thought) said.push(chunk.text); });
  await expect(session.steer("Too early")).rejects.toThrow("during its turn");
  const turn = session.prompt("Work");
  await session.steer("Also the tests");
  expect(await turn).toEqual({ stopReason: "end_turn" });
  expect(said.join("")).toBe("Read: Also the tests");
});

type Asked = Parameters<DirectAcpEvents["permission"]>[0];
/** One turn in which the agent asks something: what was asked, what the turn said, and what the agent heard back. */
async function asked(scenario: string, answer: (request: Asked) => void = (request) => request.allow()) {
  const session = create(scenario); await session.start();
  const requests: Asked[] = []; const notices: string[] = []; let said = "";
  session.on("permission", (request) => { requests.push(request); answer(request); });
  session.on("notice", (notice) => notices.push(notice.text));
  session.on("text", (event) => { said += event.text; });
  expect(await session.prompt("Work")).toEqual({ stopReason: "end_turn" });
  expect(session.running).toBe(true);
  return { request: requests[0], notices, heard: said ? JSON.parse(said) as Record<string, unknown> : undefined };
}

it("asks before a tool of an MCP server runs, and carries the answer once", async () => {
  const allowed = await asked("mcp-tool");
  expect(allowed.request).toMatchObject({ title: "Allow create_issue from tracker?", details: { kind: "mcp", insists: false, subject: { kind: "mcp", mcp: { server: "tracker", tool: "create_issue" } } } });
  expect(allowed.request?.details?.preview).toContain("Broken link");
  // Nothing about remembering it: the next call asks again.
  expect(allowed.heard).toEqual({ action: "accept", content: {} });
  expect((await asked("mcp-tool", (request) => request.deny())).heard).toEqual({ action: "decline" });
});

it("puts an MCP server's form to the person as questions", async () => {
  const { request, heard } = await asked("mcp-form", (item) => item.answer?.({ board: ["Phone"], notify: ["Yes"], size: ["Leave blank"] }));
  expect(request?.details?.questions?.map((question) => [question.id, question.header, question.options.map((option) => option.label)])).toEqual([
    ["board", "tracker", ["Web", "Phone"]], ["notify", "tracker", ["Yes", "No", "Leave blank"]], ["size", "tracker", ["Leave blank"]]]);
  expect(heard).toEqual({ action: "accept", content: { board: "b2", notify: true } });
});

it("asks for more access by naming all of it, and grants only that, for this turn", async () => {
  const { request, heard } = await asked("permissions");
  expect(request).toMatchObject({ title: "Allow more access?", details: { insists: true, locations: ["/tmp/cache"], preview: "Write /tmp/cache\nUse the network", reason: "Write the cache" } });
  expect(request?.details?.parts?.map((part) => [part.kind, part.paths])).toEqual([["edit", ["/tmp/cache"]], ["other", []]]);
  expect(heard).toEqual({ permissions: { fileSystem: { write: ["/tmp/cache"], read: null }, network: { enabled: true } }, scope: "turn" });
  expect((await asked("permissions", (item) => item.deny())).heard).toEqual({ permissions: {}, scope: "turn" });
});

it.each([
  ["mcp-url", { action: "cancel" }, "tracker asked you to open a page (example.com). Capsule can't do that yet, so it was declined."],
  ["permissions-empty", { permissions: {}, scope: "turn" }, "Codex asked for more access without saying what for, so it was declined."],
  ["permissions-unknown", { permissions: {}, scope: "turn" }, "Codex asked for more access without saying what for, so it was declined."],
  ["unreadable", { answers: {} }, "Codex asked a question Capsule couldn't read, so it was declined."],
  ["unknown-ask", { code: -32601 }, "Codex asked for something Capsule can't show, so it was declined."],
])("declines %s, says so, and lets the turn go on", async (scenario, answer, notice) => {
  const { request, heard, notices } = await asked(scenario);
  expect(request).toBeUndefined();
  expect(heard).toMatchObject(answer);
  expect(notices).toEqual([notice]);
});

it("puts a subagent's request to the person by name, and never answers it by itself", async () => {
  const child = await asked("child-approval");
  expect(child.request).toMatchObject({ title: "Allow this command for the subagent Euler?", details: { command: "ls", subject: { kind: "execute", command: "ls", title: "Allow this command?" } } });
  expect(child.heard).toEqual({ decision: "accept" });
  // Refusing it refuses that command, not the turn.
  expect((await asked("child-approval", (request) => request.cancel())).heard).toEqual({ decision: "decline" });
  expect((await asked("grandchild-approval")).request?.title).toContain("subagent Noether");
  expect((await asked("called-child-approval")).request?.title).toBe("Allow proposed file changes for a subagent?");
  // Asked before Codex acknowledged the turn, while what says whose request it is was still held.
  const early = await asked("early-child-approval");
  expect([early.request?.title, early.heard, early.notices]).toEqual(["Allow proposed file changes for a subagent?", { decision: "accept" }, []]);
  expect((await asked("early-grandchild-approval")).request?.title).toContain("subagent Noether");
  const stranger = await asked("stranger-approval");
  expect([stranger.request, stranger.heard, stranger.notices]).toEqual([undefined, { decision: "decline" }, ["Something outside this conversation asked Codex for approval, so it was declined."]]);
});

it("still knows a new subagent after hundreds have finished", async () => {
  const late = await asked("crowded-child-approval");
  expect([late.request?.title, late.heard, late.notices]).toEqual(["Allow this command for the subagent Euler?", { decision: "accept" }, []]);
});

it("names the files of a change asked about after hundreds of others in the turn", async () => {
  const { request } = await asked("many-changes-approval");
  expect(request?.details).toMatchObject({ kind: "delete", locations: ["src/old.ts"], insists: false });
  expect(request?.details?.preview).toContain("src/old.ts");
});

it("ends the answer a message cut off before the next one starts", async () => {
  const session = create("steer-mid-answer"); await session.start();
  const said: string[] = [""];
  session.on("text", (event) => { said[said.length - 1] += event.text; }); session.on("message-end", () => said.push(""));
  const turn = session.prompt("Work");
  await vi.waitFor(() => expect(said[0]).toBe("Without te"));
  await session.steer("Also the tests");
  await turn;
  expect(said.filter(Boolean)).toEqual(["Without te", "With tests."]);
});

it("drops what a lost connection cut off once Codex writes the reply again, and keeps it when nothing follows", async () => {
  const replies = async (scenario: string) => {
    const session = create(scenario); await session.start();
    const said: string[] = [""];
    session.on("text", (event) => { said[said.length - 1] += event.text; }); session.on("message-end", () => said.push(""));
    session.on("text-withdrawn", () => { said[said.length - 1] = ""; });
    await session.prompt("Work").catch(() => undefined);
    return said.filter(Boolean);
  };
  expect(await replies("reply-again")).toEqual(["Hello model-one"]);
  expect(await replies("reply-lost")).toEqual(["Hel"]);
});

it("names what a web search looked for, once it is known", async () => {
  const session = create("searches"); await session.start();
  const steps = new Map<string, unknown>();
  session.on("tool", ({ toolCallId, title, status, details }) => steps.set(toolCallId!, { title, status, input: details?.input }));
  await session.prompt("Work");
  expect(steps.get("search")).toEqual({ title: "WebSearch", status: "completed", input: "sqlite vacuum\nsqlite wal" });
  expect(steps.get("page")).toEqual({ title: "WebFetch", status: "completed", input: "https://example.com/docs\nVACUUM" });
});

it("hands back a message Codex had not read when its turn was stopped", async () => {
  for (const [scenario, expected] of [["steer-unread", [["Also the tests"]]], ["steer-read", []]] as const) {
    const session = create(scenario); await session.start();
    const unread: Array<readonly string[]> = []; session.on("unread", ({ texts }) => unread.push(texts));
    let waiting: readonly string[] | undefined; session.on("steers", (event) => { waiting = event.unread; });
    const turn = session.prompt("Work");
    await session.steer("Also the tests");
    if (scenario === "steer-unread") expect(waiting).toEqual(["Also the tests"]);
    else await vi.waitFor(() => expect(waiting ?? []).toEqual([]));
    await session.cancel(); await turn;
    expect(unread).toEqual(expected);
    expect(waiting ?? []).toEqual([]);
  }
});

it("compacts when asked, as a turn that can be stopped", async () => {
  const session = create("normal"); await session.start();
  expect(session.reportedCommands?.map((command) => command.name)).toEqual(["compact"]);
  const said: string[] = []; const compactions: unknown[] = [];
  session.on("text", (event) => said.push(event.text)); session.on("compaction", (event) => compactions.push(event));
  await expect(session.prompt([{ type: "text", text: " /compact " }])).resolves.toEqual({ stopReason: "end_turn" });
  expect(compactions).toEqual([{ trigger: "manual" }]);
  expect(said).toEqual([]);
  // Words about it are a message like any other.
  await session.prompt("/compact the docs");
  expect(said).toEqual(["Hello model-one"]);
  const waiting = create("wait"); await waiting.start();
  const turn = waiting.prompt("/compact");
  await waiting.cancel();
  await expect(turn).resolves.toEqual({ stopReason: "cancelled" });
  expect(waiting.running).toBe(true);
});

it("says so when Codex cannot compact, and does not wait for a compaction that never starts", async () => {
  const older = create("no-compact"); await older.start();
  await expect(older.prompt("/compact")).rejects.toThrow("This version of Codex can't compact a conversation when asked. Update Codex to use this.");
  await expect(older.prompt("Hello")).resolves.toEqual({ stopReason: "end_turn" });
  const silent = create("compact-silent"); await silent.start();
  await expect(silent.prompt("/compact")).rejects.toThrow("Codex did not start compacting.");
});

it("says that it compacted its context, not that it ran a tool", async () => {
  const session = create("compaction"); await session.start();
  const tools: string[] = []; const compactions: unknown[] = [];
  session.on("tool", (tool) => tools.push(tool.title)); session.on("compaction", (event) => compactions.push(event));
  await session.prompt("Work");
  expect(compactions).toEqual([{ trigger: "auto" }]);
  expect(tools).not.toContain("contextCompaction");
});

it.each([
  ["retry", [{ text: "Codex lost its connection. Trying again (attempt 2 of 5).", waiting: true }]],
  ["hooks", [{ text: "This branch is protected" }, { text: "A hook stopped this turn: Prompts may not name customers" }]],
  ["retry-plain", [{ text: "Codex lost its connection. Trying again.", waiting: true }]],
  ["rerouted", [{ text: "Codex moved this turn from One to Two on its own." }]],
])("says what holds a turn up or changes it on its own (%s)", async (scenario, expected) => {
  const session = create(scenario); const notices: unknown[] = [];
  session.on("notice", (notice) => notices.push(notice));
  await session.start();
  expect(await session.prompt("Work")).toEqual({ stopReason: "end_turn" });
  expect(notices).toEqual(expected);
});

it("leaves out a server the person's own configuration has under the same name but starts another way", async () => {
  const session = new DirectCodexSession({ command: process.execPath, args: [fixture, "own-servers"], cwd: process.cwd(), env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" }, mcpServers: [
    { type: "http", name: "tracker", url: "https://example.com/mcp" }, { name: "docs", command: "other-docs", args: [], env: [] }, { type: "http", name: "maps", url: "https://example.com/maps" },
  ] });
  sessions.push(session);
  const output: string[] = []; const notices: string[] = [];
  session.on("text", ({ text }) => output.push(text)); session.on("notice", ({ text }) => notices.push(text));
  await session.start(); await session.prompt("Work"); await session.prompt("Again");
  expect(JSON.parse(output[0]!)).toEqual(["mcp_servers.docs", "mcp_servers.maps"]);
  // It carried a server over HTTP, so it must not say it cannot.
  expect(session.reportedCapabilities.httpMcp).toBe(true);
  expect(notices).toEqual(["Codex already has its own MCP server named tracker, set up differently, so it uses that one. Rename one of them to use both."]);
});

it("reports the account's limits as Codex sends them, a part at a time", async () => {
  const session = create("limits"); const changed = vi.fn();
  session.on("subscription-usage", changed);
  await session.start();
  expect(session.reportedSubscriptionUsage).toBeUndefined();
  await session.prompt("Work");
  expect(session.reportedSubscriptionUsage).toMatchObject({ providerId: "codex", tier: "plus",
    window: { usedPercent: 41, windowDurationMins: 300, resetsAtMs: 1893495600000 }, weekly: { usedPercent: 12, resetsAtMs: 1893900000000 } });
  expect(changed).toHaveBeenCalledTimes(2);
  await session.close();
  expect(session.reportedSubscriptionUsage).toBeUndefined();
});

it("names the subagents still working after the reply, and stops them", async () => {
  const session = create("helpers-stay"); const changed = vi.fn();
  session.on("configuration", changed);
  await session.start(); await session.prompt("Look into it");
  expect([session.busy, session.backgroundTasks, session.subagentsAtWork, names(session)]).toEqual([false, 1, 1, ["Euler"]]);
  changed.mockClear();
  await session.cancel();
  await vi.waitFor(() => expect(session.backgroundTasks).toBe(0));
  expect(changed).toHaveBeenCalled();
  expect(session.running).toBe(true);
  await session.prompt("Again");
  await session.close();
  expect(session.backgroundTasks).toBe(0);
});

it("says when a subagent's request came after the reply and was declined", async () => {
  const session = create("helpers-ask-late"); const notices: string[] = []; const asked = vi.fn();
  session.on("notice", ({ text }) => notices.push(text)); session.on("permission", asked);
  await session.start(); await session.prompt("Look into it");
  await vi.waitFor(() => expect(notices).toEqual(["The subagent Euler asked for approval after the reply had ended, so it was declined."]));
  expect(asked).not.toHaveBeenCalled();
});

it("says why a subagent failed", async () => {
  const session = create("helpers-fail");
  const tools: Array<Parameters<DirectAcpEvents["tool"]>[0]> = [];
  session.on("tool", (tool) => { if (tool.delegation) tools.push(tool); });
  await session.start(); await session.prompt("Look into it");
  await vi.waitFor(() => expect(tools.at(-1)).toMatchObject({ status: "failed", delegation: { role: "Euler", error: "The model is overloaded." } }));
});

it("names a subagent's row after what it was asked, and shows no row for the call that started it", async () => {
  const session = create("called-child-approval");
  const tools: Array<Parameters<DirectAcpEvents["tool"]>[0]> = [];
  session.on("tool", (tool) => tools.push(tool)); session.on("permission", (request) => request.allow());
  await session.start(); await session.prompt("Look into it");
  expect(tools).toEqual([{ toolCallId: "agent:child-thread", title: "Subagent", kind: "other", status: "in_progress", delegation: { role: "Subagent", title: "Look around" } }]);
});

it("shows a subagent once, by its name, and no row for Codex's own note about it", async () => {
  const session = create("helper-activity"); const titles: unknown[] = [];
  session.on("tool", (tool) => titles.push(tool.delegation?.title ?? tool.delegation?.role ?? tool.title));
  await session.start(); await session.prompt("Look into it");
  expect(titles).not.toContain("subAgentActivity");
  expect(titles).toHaveLength(1);
});

it("shows each subagent's step on a row of its own, and its end after the reply", async () => {
  const session = create("helpers");
  const tools: Array<Parameters<DirectAcpEvents["tool"]>[0]> = []; const output: string[] = [];
  session.on("tool", (tool) => { if (tool.delegation) tools.push(tool); }); session.on("text", ({ text }) => output.push(text));
  await session.start(); await session.prompt("Look into it");
  expect(output.join("")).toBe("Hello model-one");
  expect(tools).toEqual([
    { toolCallId: "agent:child-thread", title: "Subagent", kind: "other", status: "in_progress", delegation: { role: "Euler" } },
    { toolCallId: "agent:child-thread", title: "Subagent", kind: "other", status: "in_progress", delegation: { role: "Euler", step: "rg TODO" } },
  ]);
  await vi.waitFor(() => expect(tools.at(-1)).toMatchObject({ toolCallId: "agent:child-thread", status: "completed" }));
});

it("names the commands left running after a reply, stops only a stopped turn's own, and then the rest", async () => {
  const session = create("commands"); const changed = vi.fn();
  await session.start(); session.on("configuration", changed);
  await session.prompt("Start the server");
  await vi.waitFor(() => expect(names(session)).toEqual(["pnpm dev --port 1", "pnpm watch"]));
  expect(changed).toHaveBeenCalled();
  const second = session.prompt("Start another");
  await session.cancel();
  expect(await second).toEqual({ stopReason: "cancelled" });
  expect(names(session)).toEqual(["pnpm dev --port 1", "pnpm watch"]);
  await session.cancel();
  expect([session.backgroundTasks, session.running]).toEqual([0, true]);
});

it("stops one thing left running and leaves the rest", async () => {
  const session = create("commands");
  await session.start(); await session.prompt("Start the server");
  await vi.waitFor(() => expect(session.backgroundTasks).toBe(2));
  await session.stopBackground(session.backgroundList[0]!.id);
  expect(names(session)).toEqual(["pnpm watch"]);
  await session.stopBackground("gone");
  expect(names(session)).toEqual(["pnpm watch"]);
});

it("says when a command left running would not stop", async () => {
  const session = create("commands-stuck");
  await session.start(); await session.prompt("Start the server");
  await vi.waitFor(() => expect(session.backgroundTasks).toBe(1));
  await expect(session.cancel()).rejects.toThrow("couldn't stop a command");
  expect(session.running).toBe(true);
});

it("notices a command that ends by itself, and expects none of a Codex that cannot say", async () => {
  const session = create("commands-end");
  await session.start(); await session.prompt("Build");
  await vi.waitFor(() => expect(session.backgroundTasks).toBe(1));
  await vi.waitFor(() => expect(session.backgroundTasks).toBe(0), { timeout: 2000 });
  const older = create();
  await older.start(); await older.prompt("Build"); await older.cancel();
  expect([older.backgroundTasks, older.running]).toEqual([0, true]);
});

it("says a saved conversation is open somewhere else instead of losing it", async () => {
  const cwd = mkdtempSync(path.join(tmpdir(), "capsule-codex-held-"));
  try {
    writeFileSync(path.join(cwd, "held-elsewhere"), "");
    await expect(create("normal", undefined, cwd).start("native-thread")).rejects.toBeInstanceOf(AgentElsewhereError);
  } finally { rmSync(cwd, { recursive: true, force: true }); }
});

it("puts the automations Codex set up into the reply, in place of the code its own app draws", async () => {
  const said = async (scenario: string) => {
    const session = create(scenario); const texts: string[] = []; const outputs: unknown[] = [];
    session.on("text", ({ text }) => texts.push(text)); session.on("tool", (tool) => { if (tool.status === "completed") outputs.push(tool.details?.output); });
    await session.start(); await session.prompt("Work");
    for (const text of texts) expect(text).not.toMatch(/[\ue200-\ue202]|genui|Automation_/u);
    return { reply: texts.join(""), outputs };
  };
  const made = await said("automation");
  expect(made.reply).toMatch(/^It is set up\.\n\n> \*\*Benchmark watch\*\*\n>\n> Runs every hour\. Next run: [^\n]+\n>\n> Managed by Codex, not Capsule\.[^\n]+\n\nThat is all\.$/u);
  expect(made.reply).not.toContain("Private brief");
  expect(made.outputs).toEqual(["Automation created."]);
  const listed = await said("automation-list");
  expect(listed.reply).toContain("**Morning news report**");
  // The list is as it stands after the change that followed it.
  expect(listed.reply).toMatch(/\*\*Weekly tidy up\*\*\n>\n> Paused\./u);
  expect((await said("automation-unknown")).reply).toMatch(/It is set up\.[^]*did not send its details[^]*That is all\./u);
});
