import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { PassThrough, Readable } from "node:stream";
import type { ApprovalRequest, ChatMessage, Project, Run, Session } from "@capsule/shared";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Client } from "./client.js";
import { agentChoices, findAgent, findSession, passedOver, shortId, usualAgent } from "./folder.js";
import { EXIT, fullPrompt, pipedIn, runOnce } from "./run.js";
import { projectFor } from "./worktree.js";

const session = { id: "sess_ab12cd34-0000", projectId: "p", agentId: "claude", title: "T", state: "active", updatedAt: "2026-01-01T00:00:00Z" } as unknown as Session;
const started = { id: "run_1", sessionId: session.id, prompt: "hi", status: "running", createdAt: "2026-01-01T00:00:00Z", updatedAt: "2026-01-01T00:00:00Z" } as unknown as Run;
const answer = { id: "m2", sessionId: session.id, runId: "run_1", role: "assistant", content: "Done.\u001b[2J" } as unknown as ChatMessage;
const approval = { id: "a1", runId: "run_1", sessionId: session.id, agentName: "Claude", action: "Bash", target: "rm -rf build", status: "pending", details: { command: "rm -rf build" } } as unknown as ApprovalRequest;

function app(over: Record<string, (...args: unknown[]) => unknown> = {}) {
  const calls: Array<[string, ...unknown[]]> = [];
  const replies: Record<string, (...args: unknown[]) => unknown> = { createSession: () => session, sendMessage: () => ({ run: started, userMessage: {} }), listApprovals: () => [], getRun: () => undefined, listMessages: () => [answer], listSessions: () => [session], ...over };
  const client = { onEvent: () => {}, onClose: () => {}, call: async (channel: string, ...args: unknown[]) => { calls.push([channel, ...args]); return replies[channel]?.(...args); } } as unknown as Client;
  return { client, calls, say: (event: string, payload: unknown) => client.onEvent(`capsule:event:${event}`, payload) };
}
async function run(host: ReturnType<typeof app>, options: { json?: boolean; wait?: boolean; model?: string } = {}) {
  let out = ""; let err = ""; let stop = () => {};
  const over = runOnce({ client: host.client, project: { id: "p" } as Project, agent: { id: "claude", name: "Claude", ready: true }, model: options.model, worktree: false, prompt: "hi", json: options.json ?? false, wait: options.wait ?? true },
    { answer: (text) => { out += text; }, note: (text) => { err += text; } }, (next) => { stop = next; });
  await new Promise((resolve) => { setTimeout(resolve, 5); });
  return { over, stop: () => stop(), out: () => out, err: () => err };
}

describe("capsule run", () => {
  it("prints only the answer to standard output, with no terminal controls in it", async () => {
    const host = app();
    const turn = await run(host);
    host.say("run", { ...started, status: "completed" });
    expect(await turn.over).toBe(EXIT.done);
    expect(turn.out()).toBe("Done.\n");
    expect(turn.err()).toContain(`capsule -s ${shortId(session.id)}`);
  });
  it("fails when the turn does, and says why on standard error", async () => {
    const host = app({ listMessages: () => [] });
    const turn = await run(host);
    host.say("run", { ...started, status: "failed", error: "No credit left." });
    expect(await turn.over).toBe(EXIT.failed);
    expect([turn.out(), turn.err()]).toEqual(["", "No credit left.\n"]);
  });
  it("says which conversation's agent is running it", async () => {
    const before = process.env.CAPSULE_THREAD;
    process.env.CAPSULE_THREAD = "thread-a";
    try {
      const host = app();
      const turn = await run(host);
      host.say("run", { ...started, status: "completed" });
      await turn.over;
      expect(host.calls[0]).toEqual(["createSession", expect.objectContaining({ startedFrom: "thread-a" })]);
    } finally { if (before === undefined) delete process.env.CAPSULE_THREAD; else process.env.CAPSULE_THREAD = before; }
  });
  it("never answers a request itself", async () => {
    const host = app({ listApprovals: () => [approval] });
    const turn = await run(host, { wait: false });
    expect(await turn.over).toBe(EXIT.waiting);
    expect(turn.err()).toContain("Claude asks to use Bash: rm -rf build");
    expect(host.calls.map(([channel]) => channel)).not.toContain("resolveApproval");
  });
  it("stops the turn when it is interrupted", async () => {
    const host = app({ listMessages: () => [] });
    const turn = await run(host);
    turn.stop();
    expect(host.calls).toContainEqual(["stopRun", "run_1"]);
    host.say("run", { ...started, status: "cancelled" });
    expect(await turn.over).toBe(EXIT.interrupted);
  });
  it("sends nothing when it is interrupted while the conversation is being made", async () => {
    for (const slow of ["createSession", "setSessionModel"]) {
      const host = app({ [slow]: () => new Promise(() => {}) });
      const turn = await run(host, { model: "m" });
      turn.stop();
      expect(await turn.over).toBe(EXIT.interrupted);
      expect(host.calls.map(([channel]) => channel)).not.toContain("sendMessage");
    }
  });
  it("stops the turn when it was interrupted before the app had named it", async () => {
    let name = (_sent: unknown) => {};
    const host = app({ sendMessage: () => new Promise((resolve) => { name = resolve; }), listMessages: () => [] });
    const turn = await run(host);
    turn.stop();
    expect(turn.err()).toBe("Stopping.\n");
    name({ run: started });
    await new Promise((resolve) => { setTimeout(resolve, 5); });
    expect(host.calls).toContainEqual(["stopRun", "run_1"]);
    host.say("run", { ...started, status: "cancelled" });
    expect(await turn.over).toBe(EXIT.interrupted);
  });
  it("leaves at the second interrupt, even while the message is being sent", async () => {
    const turn = await run(app({ sendMessage: () => new Promise(() => {}) }));
    turn.stop(); turn.stop();
    expect(await turn.over).toBe(EXIT.interrupted);
    expect(turn.err()).toBe("Stopping.\nThe agent may still start. Stop it in Capsule.\n");
  });
  it("writes the result as the answer when the message cannot be read back, as JSON too", async () => {
    const host = app({ listMessages: () => { throw new Error("No."); } });
    const turn = await run(host, { json: true });
    host.say("run", { ...started, status: "completed", result: "Done." });
    await turn.over;
    expect(turn.out().trim().split("\n").map((line) => JSON.parse(line) as unknown).slice(1)).toEqual([{ type: "answer", text: "Done." }, { type: "end", status: "completed", session: session.id }]);
  });
  it("writes one JSON object a line when asked", async () => {
    const host = app();
    const turn = await run(host, { json: true });
    host.say("run", { ...started, status: "completed" });
    await turn.over;
    expect(turn.out().trim().split("\n").map((line) => (JSON.parse(line) as { type: string }).type)).toEqual(["start", "answer", "end"]);
    expect(turn.err()).toBe("");
  });
  it("says a turn ended once, when it ends while its state is being read", async () => {
    const ended = { ...started, status: "completed" };
    const host = app({ getRun: () => { host.say("run", ended); return ended; } });
    const turn = await run(host, { json: true });
    await turn.over;
    await new Promise((resolve) => { setTimeout(resolve, 5); });
    expect(turn.out().match(/"type":"end"/gu)).toHaveLength(1);
  });
  it("waits for what subagents report, and ends when they say nothing more", async () => {
    let subagentsAtWork = 1;
    const report = { ...answer, id: "m3", runId: "run_2", content: "All three agree." };
    let messages = [answer];
    const host = app({ harnessStatus: () => ({ parsed: { subagentsAtWork } }), listMessages: () => messages, listSessions: () => [{ ...session, openclawSessionKey: "direct:claude:1" }] });
    const turn = await run(host);
    host.say("run", { ...started, status: "completed" });
    await vi.waitFor(() => expect(turn.err()).toContain("Subagents are still working"));
    host.say("run", { ...started, id: "run_2", prompt: "" });
    messages = [answer, report as unknown as ChatMessage];
    host.say("run", { ...started, id: "run_2", prompt: "", status: "completed" });
    await vi.waitFor(() => expect(turn.out()).toBe("Done.\n\nAll three agree.\n"));
    subagentsAtWork = 0;
    host.say("state", { command: "harness-configuration", sessionId: session.id });
    expect(await turn.over).toBe(EXIT.done);
  }, 10_000);
  it("reads what was piped in, and leaves an input nobody writes to alone", async () => {
    expect(await pipedIn(Readable.from(["a diff"]), true)).toBe("a diff");
    const silent = new PassThrough();
    const gaveUp = vi.fn();
    expect(await pipedIn(silent, true, gaveUp, 10)).toBe("");
    expect(gaveUp).toHaveBeenCalledOnce();
    const slow = new PassThrough();
    setTimeout(() => slow.end("late"), 30);
    expect(await pipedIn(slow, false, gaveUp, 10)).toBe("late");
  });
  it("sends what was piped in after the words", () => {
    expect(fullPrompt("Review this", "diff\n")).toBe("Review this\n\ndiff");
    expect(() => fullPrompt(undefined, " \n")).toThrow(/Say what to do/u);
    // Longer on the wire than as typed: every line break is two characters there.
    expect(() => fullPrompt("Read this", "\n".repeat(2 * 1024 * 1024) + "x")).toThrow(/too much text/u);
  });
});

describe("where a command runs", () => {
  const made: string[] = [];
  afterEach(() => { for (const folder of made.splice(0)) rmSync(folder, { recursive: true, force: true }); });
  it("picks the innermost project and does not mix up folders with alike names", () => {
    const root = mkdtempSync(path.join(realpathSync(tmpdir()), "capsule-cli-")); made.push(root);
    for (const folder of ["app/inner/src", "app-two"]) mkdirSync(path.join(root, folder), { recursive: true });
    const projects = [{ id: "outer", workingDirectory: path.join(root, "app") }, { id: "inner", workingDirectory: path.join(root, "app/inner") }] as Project[];
    expect(projectFor(projects, path.join(root, "app/inner/src"))?.id).toBe("inner");
    expect(projectFor(projects, path.join(root, "app"))?.id).toBe("outer");
    expect(projectFor(projects, path.join(root, "app-two"))).toBeUndefined();
  });
  it("finds a conversation by the start of its id, and refuses one that could be two", () => {
    const other = { ...session, id: "sess_ab12ffff-0000" } as Session;
    expect(findSession([session, other], "ab12cd")).toBe(session);
    expect(() => findSession([session, other], "ab12")).toThrow(/More than one/u);
    expect(() => findSession([session], "ab")).toThrow(/no conversation/u);
  });
  it("offers coding agents first and never starts with one that is not ready", () => {
    const agents = agentChoices([{ id: "claude", name: "Claude Code", readiness: "needs_login" }, { id: "codex", name: "Codex", readiness: "ready" }] as unknown as Parameters<typeof agentChoices>[0], [{ id: "general", name: "General" }]);
    expect(agents.map((agent) => agent.id)).toEqual(["claude", "codex", "general"]);
    expect(usualAgent(agents, { defaultAgentId: "claude" } as Project, [])?.id).toBe("codex");
    expect(usualAgent(agents, {} as Project, [], "general")?.id).toBe("general");
    expect(findAgent(agents, "Codex").id).toBe("codex");
    expect(() => findAgent(agents, "claude")).toThrow(/sign in first/u);
  });
  it("starts with the agent chosen for a project, which the app reports as dedicated", () => {
    const agents = agentChoices(["gemini-flash:ready", "grok:dedicated", "claude:running"].map((item) => { const [id, readiness] = item.split(":"); return { id, name: id, readiness }; }) as unknown as Parameters<typeof agentChoices>[0], []);
    expect(agents.every((agent) => agent.ready)).toBe(true);
    expect(usualAgent(agents, { defaultAgentId: "grok" } as Project, [])?.id).toBe("grok");
    expect(findAgent(agents, "grok").id).toBe("grok");
  });
  it("does not start with an agent turned off in Settings, and says which agent it uses instead", () => {
    const agents = agentChoices([{ id: "grok", name: "Grok", readiness: "dedicated" }, { id: "codex", name: "Codex", readiness: "ready" }] as unknown as Parameters<typeof agentChoices>[0], [], { grok: { enabled: false } });
    const project = { defaultAgentId: "grok" } as Project;
    const used = usualAgent(agents, project, [])!;
    expect(used.id).toBe("codex");
    expect(passedOver(agents, project, used)).toBe("Grok is not ready: turned off in settings. Using Codex");
    expect(passedOver(agents, { defaultAgentId: "codex" } as Project, used)).toBeUndefined();
    expect(passedOver(agents, {} as Project, used)).toBeUndefined();
  });
});
