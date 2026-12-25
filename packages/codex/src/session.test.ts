import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, expect, it, vi } from "vitest";
import { AgentTimeoutError, type DirectAcpEvents } from "@capsule/acp";
import { DirectCodexSession } from "./session.js";

const fixture = fileURLToPath(new URL("./fixtures/agent.mjs", import.meta.url));
const sessions: DirectCodexSession[] = [];
function create(scenario = "normal", model?: string) {
  const session = new DirectCodexSession({ command: process.execPath, args: [fixture, scenario], cwd: process.cwd(), model, goalStepMs: 200,
    timeoutMs: ["hang", "missing-interrupt"].includes(scenario) ? 1000 : 3000, env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" } });
  sessions.push(session); return session;
}
afterEach(async () => { await Promise.all(sessions.splice(0).map((session) => session.close())); });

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
  expect(request?.details).toMatchObject({ preview: "pwd\nInspect the working folder", canApproveOnce: true });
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
  expect(await ask("beyond-approval")).toMatchObject({ kind: "execute", insists: true });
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

it.each([["fail", "Model unavailable"], ["exit", "stopped"], ["unsupported", "unsupported interaction"]])("settles %s rather than leaving the turn spinning", async (scenario, error) => {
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
