import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { decidePermission } from "@capsule/shared";
import { afterEach, describe, expect, it, vi } from "vitest";

import { DirectAcpSession, MAX_CACHED_TOOLS, sessionMcpServers, type DirectAcpEvents } from "./session.js";

type PermissionEvent = Parameters<DirectAcpEvents["permission"]>[0];
import { AgentAuthRequiredError } from "./errors.js";
import { DirectAcpHost } from "./host.js";

/*
 * A stand-in agent, so the client is exercised end to end without needing a
 * signed-in CLI. It speaks the same protocol a real one does: JSON-RPC lines
 * on stdin and stdout, an initialize handshake, a session, and a turn that
 * streams before it finishes.
 */
const agentFolders: string[] = [];
afterEach(() => { for (const dir of agentFolders.splice(0)) rmSync(dir, { recursive: true, force: true }); });
function fakeAgent(body: string): string {
  const dir = mkdtempSync(path.join(tmpdir(), "acp-agent-"));
  agentFolders.push(dir);
  const file = path.join(dir, "agent.mjs");
  writeFileSync(
    file,
    `let buffered = "";
     const send = (message) => process.stdout.write(JSON.stringify({ jsonrpc: "2.0", ...message }) + "\\n");
     process.stdin.on("data", (chunk) => {
       buffered += chunk.toString();
       const parts = buffered.split("\\n");
       buffered = parts.pop() ?? "";
       for (const line of parts) {
         if (!line.trim()) continue;
         const message = JSON.parse(line);
         handle(message);
       }
     });
     ${body}
    `,
  );
  return file;
}

const HAPPY = `
  function handle(message) {
    if (message.method === "initialize") {
      send({ jsonrpc: "2.0", id: message.id, result: { protocolVersion: 1 } });
      return;
    }
    if (message.method === "session/new") {
      send({ jsonrpc: "2.0", id: message.id, result: { sessionId: "sess-1" } });
      return;
    }
    if (message.method === "session/prompt") {
      send({ jsonrpc: "2.0", method: "session/update", params: { sessionId: "sess-1",
        update: { sessionUpdate: "agent_thought_chunk", content: { type: "text", text: "thinking" } } } });
      send({ jsonrpc: "2.0", method: "session/update", params: { sessionId: "sess-1",
        update: { sessionUpdate: "tool_call", toolCallId: "read-1", title: "Read README.md", kind: "read", locations: [{ path: "README.md" }], status: "in_progress" } } });
      send({ method: "session/update", params: { sessionId: "other-session",
        update: { sessionUpdate: "tool_call", title: "Wrong session" } } });
      send({ method: "session/update", params: { sessionId: "sess-1",
        update: { sessionUpdate: "tool_call_update", toolCallId: "read-1", status: "completed" } } });
      send({ jsonrpc: "2.0", method: "session/update", params: { sessionId: "sess-1",
        update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "Hello " } } } });
      send({ jsonrpc: "2.0", method: "session/update", params: { sessionId: "sess-1",
        update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "world" } } } });
      send({ jsonrpc: "2.0", id: message.id, result: { stopReason: "end_turn" } });
    }
  }
`;

describe.skipIf(process.platform === "win32")("closing an agent that started other processes", () => {
  const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch { return false; } };

  it.each([
    ["exits when asked", "process.on('SIGTERM', () => process.exit(0)); setInterval(() => {}, 1000);"],
    ["ignores the request", "process.on('SIGTERM', () => {}); setInterval(() => {}, 1000);"],
  ])("ends a process it left behind that %s", { timeout: 15_000 }, async (_name, child) => {
    const file = fakeAgent(`
      import { spawn } from "node:child_process";
      const helper = spawn(process.execPath, ["-e", ${JSON.stringify(`${child} process.send("up");`)}], { stdio: ["ignore", "ignore", "ignore", "ipc"] });
      const ready = new Promise((resolve) => helper.once("message", () => { helper.disconnect(); helper.unref(); resolve(); }));
      function handle(message) {
        if (message.method === "initialize") send({ id: message.id, result: { protocolVersion: 1 } });
        if (message.method === "session/new") ready.then(() => send({ id: message.id, result: { sessionId: String(helper.pid) } }));
      }
    `);
    const session = new DirectAcpSession({ command: process.execPath, args: [file], env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" } });
    let helper = 0;
    try {
      helper = Number(await session.start());
      expect(alive(helper)).toBe(true);
      await session.close();
      await vi.waitFor(() => expect(alive(helper)).toBe(false), { timeout: 1000 });
    } finally {
      // Only the helper this fixture started, if the close under test missed it.
      if (helper && alive(helper)) process.kill(helper, "SIGKILL");
      await session.close();
      rmSync(path.dirname(file), { recursive: true, force: true });
    }
  });
});

describe.skipIf(process.platform === "win32")("a configured MCP server's folder", () => {
  it("starts the server there, with its arguments untouched", () => {
    const folder = realpathSync(mkdtempSync(path.join(tmpdir(), "acp mcp $(folder) ")));
    try {
      const args = ["-e", "console.log(JSON.stringify([process.cwd(), process.argv.slice(1)]))", "--", "a b", "$HOME", "'"];
      const [server] = sessionMcpServers([{ name: "tools", command: process.execPath, args, env: [], cwd: folder }], false) as Array<{ command: string; args: string[]; cwd?: string }>;
      const output = execFileSync(server!.command, server!.args, { encoding: "utf8", env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" } });
      expect(JSON.parse(output)).toEqual([folder, ["a b", "$HOME", "'"]]);
      expect(sessionMcpServers([{ name: "tools", command: "x", args: ["y"], env: [] }], false)).toEqual([{ name: "tools", command: "x", args: ["y"], env: [] }]);
    } finally { rmSync(folder, { recursive: true, force: true }); }
  });
});

it("starts no process once it was closed", async () => {
  const session = new DirectAcpSession({ command: "node", args: ["-e", "setInterval(() => {}, 1000)"], cwd: tmpdir(), timeoutMs: 300 });
  await session.close();
  await expect(session.handshake()).rejects.toThrow("closed");
  expect(session.running).toBe(false);
});

it("says the folder is gone rather than blaming the agent's program", async () => {
  const session = new DirectAcpSession({ command: "node", args: [], cwd: path.join(tmpdir(), `capsule-gone-${process.pid}`) });
  await expect(session.start()).rejects.toThrow("The conversation's folder is gone");
});

describe("legacy agent modes", () => {
  it("applies legacy model choices through their protocol and leaves rejected choices unchanged", async () => {
    const file = fakeAgent(`
      let model = "one";
      function handle(message) {
        if (message.method === "initialize") send({ id: message.id, result: { protocolVersion: 1 } });
        if (message.method === "session/new") send({ id: message.id, result: { sessionId: "models", models: {
          currentModelId: model, availableModels: [{ modelId: "one", name: "One" }, { modelId: "two", name: "Two" }]
        } } });
        if (message.method === "session/set_model") {
          if (message.params.modelId === "one") send({ id: message.id, error: { code: -1, message: "Model refused" } });
          else { model = message.params.modelId; send({ id: message.id, result: {} }); }
        }
        if (message.method === "session/prompt") {
          send({ method: "session/update", params: { sessionId: "models", update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: model } } } });
          send({ id: message.id, result: { stopReason: "end_turn" } });
        }
      }
    `);
    const session = new DirectAcpSession({ command: process.execPath, args: [file], env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" } });
    const output = vi.fn(); session.on("text", output);
    try {
      await session.start();
      await expect(session.setConfig("capsule:session-model", "unknown")).rejects.toThrow("reported");
      await session.setConfig("capsule:session-model", "two");
      await expect(session.setConfig("capsule:session-model", "one")).rejects.toThrow("Model refused");
      expect(session.models?.currentModelId).toBe("two");
      expect(session.reportedCapabilities?.configOptions[0]?.currentValue).toBe("two");
      await session.prompt("Hello");
      expect(output).toHaveBeenCalledWith(expect.objectContaining({ text: "two" }));
    } finally { await session.close(); rmSync(path.dirname(file), { recursive: true, force: true }); }
  });

  const agent = (modern = false) => fakeAgent(`
    function handle(message) {
      if (message.method === "initialize") send({ id: message.id, result: { protocolVersion: 1 } });
      if (message.method === "session/new") send({ id: message.id, result: { sessionId: "modes",
        modes: { currentModeId: "ask", availableModes: [{ id: "ask", name: "Ask", description: null }, { id: "code", name: "Code" }] },
        configOptions: ${modern ? '[{ id: "mode", name: "Mode", category: "mode", type: "select", currentValue: "ask", options: [{ value: "ask", name: "Ask" }] }]' : '[]'}
      } });
      if (message.method === "session/set_mode") {
        if (message.params.modeId === "ask") send({ id: message.id, error: { code: -1, message: "Mode change refused" } });
        else send({ id: message.id, result: {} });
      }
      if (message.method === "session/prompt") {
        send({ method: "session/update", params: { sessionId: "elsewhere", update: { sessionUpdate: "current_mode_update", currentModeId: "code" } } });
        send({ method: "session/update", params: { sessionId: "modes", update: { sessionUpdate: "current_mode_update", currentModeId: "ask" } } });
        send({ method: "session/update", params: { sessionId: "modes", update: { sessionUpdate: "current_mode_update", currentModeId: "invented" } } });
        send({ id: message.id, result: { stopReason: "end_turn" } });
      }
    }
  `);

  it("offers modes with null descriptions, acknowledges changes, and follows the agent's mode", async () => {
    const file = agent();
    const session = new DirectAcpSession({ command: process.execPath, args: [file], env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" } });
    try {
      await session.start();
      const mode = session.reportedCapabilities?.configOptions[0];
      expect(mode).toMatchObject({ name: "Agent mode", currentValue: "ask", choices: [{ value: "ask", name: "Ask" }, { value: "code", name: "Code" }] });
      await expect(session.setConfig("capsule:session-mode", "invented")).rejects.toThrow("reported");
      await session.setConfig("capsule:session-mode", "code");
      expect(mode?.currentValue).toBe("code");
      await expect(session.setConfig("capsule:session-mode", "ask")).rejects.toThrow("Mode change refused");
      expect(mode?.currentValue).toBe("code");
      await session.prompt("Change mode");
      expect(mode?.currentValue).toBe("ask");
    } finally { await session.close(); rmSync(path.dirname(file), { recursive: true, force: true }); }
  });

  it("prefers the modern mode selector without a duplicate legacy control", async () => {
    const file = agent(true);
    const session = new DirectAcpSession({ command: process.execPath, args: [file], env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" } });
    try {
      await session.start();
      expect(session.reportedCapabilities?.configOptions.map((option) => option.id)).toEqual(["mode"]);
      await expect(session.setConfig("capsule:session-mode", "code")).rejects.toThrow("no longer reports");
    } finally { await session.close(); rmSync(path.dirname(file), { recursive: true, force: true }); }
  });

  it("retains startup mode reports and does not overwrite a newer mode with an acknowledgement", async () => {
    const file = fakeAgent(`
      function mode(modeId) { send({ method: "session/update", params: { sessionId: "s", update: { sessionUpdate: "current_mode_update", currentModeId: modeId } } }); }
      function handle(message) {
        if (message.method === "initialize") send({ id: message.id, result: { protocolVersion: 1 } });
        if (message.method === "session/new") {
          mode("code");
          send({ id: message.id, result: { sessionId: "s", modes: { currentModeId: "ask", availableModes: [{ id: "ask", name: "Ask" }, { id: "code", name: "Code" }] } } });
        }
        if (message.method === "session/set_mode") {
          mode("code");
          setTimeout(() => send({ id: message.id, result: {} }), 20);
        }
      }
    `);
    const session = new DirectAcpSession({ command: "node", args: [file] });
    try {
      await session.start();
      expect(session.reportedCapabilities?.configOptions[0]?.currentValue).toBe("code");
      await expect(session.setConfig("capsule:session-mode", "ask")).rejects.toThrow("different mode");
      expect(session.reportedCapabilities?.configOptions[0]?.currentValue).toBe("code");
    } finally { await session.close(); rmSync(path.dirname(file), { recursive: true, force: true }); }
  });
});

describe("talking to an agent directly", () => {
  it("retains early advertised commands and applies only this session's later reports", async () => {
    const agent = fakeAgent(`
      function update(sessionId, availableCommands) { send({ method: "session/update", params: { sessionId, update: { sessionUpdate: "available_commands_update", availableCommands } } }); }
      function handle(message) {
        if (message.method === "initialize") send({ id: message.id, result: { protocolVersion: 1 } });
        if (message.method === "session/new") {
          update("s", [{ name: "compact", description: "Compact context" }]);
          send({ id: message.id, result: { sessionId: "s" } });
        }
        if (message.method === "session/prompt") {
          update("other", [{ name: "foreign", description: "Wrong session" }]);
          if (message.params.prompt[0].text === "clear") update("s", []);
          send({ id: message.id, result: { stopReason: "end_turn" } });
        }
      }
    `);
    const session = new DirectAcpSession({ command: "node", args: [agent] });
    try {
      await session.start();
      expect(session.reportedCommands).toEqual([{ name: "compact", description: "Compact context" }]);
      await session.prompt("keep");
      expect(session.reportedCommands?.[0]?.name).toBe("compact");
      await session.prompt("clear");
      expect(session.reportedCommands).toEqual([]);
    } finally { await session.close(); rmSync(path.dirname(agent), { recursive: true, force: true }); }
  });
  it("waits for its own child to exit, escalating when termination is ignored", async () => {
    const agent = fakeAgent(`process.on("SIGTERM", () => {}); setInterval(() => {}, 1000); ${HAPPY}`);
    const session = new DirectAcpSession({ command: "node", args: [agent] });
    try {
      await session.start();
      const child = (session as unknown as { child: import("node:child_process").ChildProcessWithoutNullStreams }).child;
      const closing = session.close();
      expect(session.close()).toBe(closing);
      await closing;
      if (process.platform === "win32") expect(child.exitCode).not.toBeNull();
      else expect(child.signalCode).toBe("SIGKILL");
      expect(session.running).toBe(false);
    } finally { await session.close(); rmSync(path.dirname(agent), { recursive: true, force: true }); }
  }, 8000);
  it("bounds retained tool titles by both count and payload size", () => {
    const session = new DirectAcpSession({ command: "unused", args: [] });
    const internal = session as unknown as { handle(message: unknown): void; toolCalls: Map<string, { title?: string }> };
    for (let i = 0; i < 600; i++) internal.handle({ method: "session/update", params: { update: {
      sessionUpdate: "tool_call", toolCallId: `tool-${i}`, title: "界".repeat(64_000),
    } } });
    expect(internal.toolCalls.size).toBe(MAX_CACHED_TOOLS);
    const bytes = [...internal.toolCalls].reduce((total, [id, call]) => total + Buffer.byteLength(id) + Buffer.byteLength(JSON.stringify(call)), 0);
    expect(bytes).toBeLessThan(768 * 1024);
    expect(internal.toolCalls.has("tool-599")).toBe(true);
    expect(internal.toolCalls.has("tool-0")).toBe(false);
  });
  it("settles a pending prompt and closes its child after an asynchronous input-pipe error", async () => {
    const agent = fakeAgent(HAPPY.replace('if (message.method === "session/prompt") {', 'if (message.method === "session/prompt") { return;'));
    const session = new DirectAcpSession({ command: "node", args: [agent] });
    try {
      await session.start();
      const prompt = session.prompt("Wait for a reply");
      const rejected = expect(prompt).rejects.toThrow("agent input pipe failed: write EPIPE");
      const child = (session as unknown as { child: import("node:child_process").ChildProcessWithoutNullStreams }).child;
      child.stdin.emit("error", new Error("write EPIPE"));
      await rejected;
      await Promise.all([session.close(), session.close()]);
      expect(session.running).toBe(false);
      await expect(session.prompt("Do not hang")).rejects.toThrow("not running");
    } finally { await session.close(); rmSync(path.dirname(agent), { recursive: true, force: true }); }
  });
  it("retains acknowledged configuration on rejection and ignores an older response after a notification", async () => {
    const options = (value: string) => [{ id: "model-id", category: "model", name: "Model", type: "select", currentValue: value,
      options: ["one", "two"].map((value) => ({ value, name: value })) }];
    const agent = fakeAgent(`let calls = 0;
      function handle(message) {
        if (message.method === "initialize") send({ id: message.id, result: { protocolVersion: 1 } });
        if (message.method === "session/new") send({ id: message.id, result: { sessionId: "s", configOptions: ${JSON.stringify(options("one"))} } });
        if (message.method === "session/set_config_option") {
          if (++calls === 1) { send({ id: message.id, error: { code: -32000, message: "Change rejected" } }); return; }
          send({ method: "session/update", params: { sessionId: "s", update: { sessionUpdate: "config_option_update", configOptions: ${JSON.stringify(options("two"))} } } });
          setTimeout(() => send({ id: message.id, result: { configOptions: ${JSON.stringify(options("one"))} } }), 20);
        }
      }`);
    const session = new DirectAcpSession({ command: "node", args: [agent] });
    try {
      await session.start();
      await expect(session.setConfig("model-id", "two")).rejects.toThrow("Change rejected");
      expect(session.models?.currentModelId).toBe("one");
      const setting = session.setConfig("model-id", "two");
      await expect(session.setConfig("model-id", "one")).rejects.toThrow("still being applied");
      await setting;
      expect(session.models?.currentModelId).toBe("two");
    } finally { await session.close(); rmSync(path.dirname(agent), { recursive: true, force: true }); }
  });

  it("surfaces a rejected resume without replacing the saved session", async () => {
    const agent = fakeAgent(`function handle(message) {
      if (message.method === "initialize") send({ id: message.id, result: { protocolVersion: 1, agentCapabilities: { sessionCapabilities: { resume: {} } } } });
      if (message.method === "session/resume") send({ id: message.id, error: { code: -32002, message: "Saved session expired" } });
      if (message.method === "session/new") throw new Error("Unexpected replacement");
    }`);
    const session = new DirectAcpSession({ command: "node", args: [agent] });
    try { await expect(session.start("saved")).rejects.toThrow("Saved session expired"); }
    finally { await session.close(); rmSync(path.dirname(agent), { recursive: true, force: true }); }
  });
  it.each(["resume", "load"])("restores a saved native session using advertised %s without replaying old work", async (method) => {
    const capability = method === "resume" ? { sessionCapabilities: { resume: {} } } : { loadSession: true };
    const agent = fakeAgent(`function handle(message) {
      if (message.method === "initialize") send({ id: message.id, result: { protocolVersion: 1, agentCapabilities: ${JSON.stringify(capability)} } });
      if (message.method === "session/${method}") {
        if (message.params.sessionId !== "saved-id" || !message.params.cwd || !Array.isArray(message.params.mcpServers)) throw new Error("Lost restore identity");
        send({ method: "session/update", params: { sessionId: "saved-id", update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "old history" } } } });
        send({ method: "session/request_permission", id: "old-approval", params: { sessionId: "saved-id", toolCall: { title: "Old approval" }, options: [{ optionId: "yes", kind: "allow_once" }] } });
        send({ id: message.id, result: {} });
      }
      if (message.method === "session/new") throw new Error("Must not replace the saved session");
      if (message.method === "session/prompt") {
        send({ method: "session/update", params: { sessionId: "saved-id", update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "new answer" } } } });
        send({ id: message.id, result: { stopReason: "end_turn" } });
      }
    }`);
    const session = new DirectAcpSession({ command: "node", args: [agent], cwd: path.dirname(agent) });
    const text = vi.fn(); const approval = vi.fn(); session.on("text", text); session.on("permission", approval);
    try {
      expect(await session.start("saved-id")).toBe("saved-id");
      expect(text).not.toHaveBeenCalled(); expect(approval).not.toHaveBeenCalled();
      await session.prompt("Continue");
      expect(text).toHaveBeenCalledExactlyOnceWith({ text: "new answer", thought: false });
    } finally { await session.close(); rmSync(path.dirname(agent), { recursive: true, force: true }); }
  });

  it("does not silently create a fresh session when resume is unsupported", async () => {
    const agent = fakeAgent(HAPPY);
    const session = new DirectAcpSession({ command: "node", args: [agent] });
    try { await expect(session.start("saved-id")).rejects.toThrow("cannot resume"); }
    finally { await session.close(); rmSync(path.dirname(agent), { recursive: true, force: true }); }
  });

  it("carries native content and acknowledged live select/boolean configuration", async () => {
    const agent = fakeAgent(`
      let configOptions = [
        { id: "selected_model", category: "model", name: "Model", type: "select", currentValue: "small", options: [{ value: "small" }, { value: "large" }] },
        { id: "careful", name: "Careful", type: "boolean", currentValue: false }
      ];
      function handle(message) {
        if (message.method === "initialize") send({ id: message.id, result: { protocolVersion: 1, agentCapabilities: { promptCapabilities: { image: true, embeddedContext: true } } } });
        if (message.method === "session/new") send({ id: message.id, result: { sessionId: "s", configOptions } });
        if (message.method === "session/set_config_option") {
          const option = configOptions.find(item => item.id === message.params.configId);
          if (option.type === "boolean" && message.params.type !== "boolean") throw new Error("Missing boolean discriminant");
          option.currentValue = message.params.value;
          send({ id: message.id, result: { configOptions } });
        }
        if (message.method === "session/prompt") {
          send({ method: "session/update", params: { sessionId: "s", update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: JSON.stringify(message.params.prompt) } } } });
          send({ id: message.id, result: { stopReason: "end_turn" } });
        }
      }
    `);
    const session = new DirectAcpSession({ command: "node", args: [agent] });
    const text = vi.fn(); session.on("text", text);
    try {
      await session.start();
      await session.setConfig("selected_model", "large");
      expect(session.models?.currentModelId).toBe("large");
      await session.setConfig("careful", true);
      expect(session.reportedCapabilities?.configOptions[1]?.booleanValue).toBe(true);
      await expect(session.setConfig("selected_model", "invented")).rejects.toThrow("reported");
      await expect(session.setConfig("careful", "true")).rejects.toThrow("reported");
      const blocks = [{ type: "text" as const, text: "Inspect" }, { type: "image" as const, mimeType: "image/png", data: "cG5n" },
        { type: "resource" as const, resource: { uri: "file:///fixture.pdf", mimeType: "application/pdf", blob: "cGRm" } }];
      await session.prompt(blocks);
      expect(JSON.parse(text.mock.calls[0]![0].text)).toEqual(blocks);
    } finally { await session.close(); rmSync(path.dirname(agent), { recursive: true, force: true }); }
  });
  it.each([2, 0, "1", undefined, null])("rejects negotiated protocol version %s before opening a session", async (version) => {
    const agent = fakeAgent(`function handle(message) {
      if (message.method === "initialize") send({ id: message.id, result: ${JSON.stringify({ protocolVersion: version })} });
      if (message.method === "session/new") send({ id: message.id, result: { sessionId: "must-not-open" } });
    }`);
    const session = new DirectAcpSession({ command: "node", args: [agent] });
    const request = vi.spyOn(session as unknown as { request(method: string, params: unknown): Promise<unknown> }, "request");
    try {
      await expect(session.start()).rejects.toThrow(/ACP protocol version/);
      expect(request).toHaveBeenCalledTimes(1);
      expect(session.sessionId).toBeUndefined();
    } finally { request.mockRestore(); await session.close(); rmSync(path.dirname(agent), { recursive: true, force: true }); }
  });

  it("says what to try when an agent will not open a session with the MCP servers it was offered", async () => {
    const agent = fakeAgent(`function handle(message) {
      if (message.method === "initialize") send({ id: message.id, result: { protocolVersion: 1 } });
      if (message.method === "session/new") send({ id: message.id, error: { code: -32602, message: "Invalid params" } });
    }`);
    const start = async (mcpServers?: Array<{ name: string; command: string; args: string[]; env: [] }>) => {
      const session = new DirectAcpSession({ command: "node", name: "Qwen Code", args: [agent], ...(mcpServers ? { mcpServers } : {}) });
      try { return await session.start().then(() => "started", (error: Error) => error.message); } finally { await session.close(); }
    };
    expect(await start([{ name: "docs", command: "docs-mcp", args: [], env: [] }])).toBe(
      "Qwen Code would not open a session: Invalid params. It may not take one of the MCP servers it was offered. Turn servers off in Settings → Tools (MCP), or update Qwen Code, then try again.");
    // With nothing offered the servers cannot be why.
    expect(await start()).toBe("Invalid params");
  });

  it.each([
    ["session/set_config_option", { configOptions: [{ type: "select", id: "model", category: "model", name: "Model", currentValue: "a", options: [{ value: "a", name: "A" }, { value: "b", name: "B" }] }] }],
    ["session/set_model", { models: { currentModelId: "a", availableModels: [{ modelId: "a", name: "A" }, { modelId: "b", name: "B" }] } }],
  ])("names a sign-in that a model needs (%s)", async (method, reported) => {
    const agent = fakeAgent(`function handle(message) {
      if (message.method === "initialize") send({ id: message.id, result: { protocolVersion: 1 } });
      if (message.method === "session/new") send({ id: message.id, result: ${JSON.stringify({ sessionId: "sess-1", ...reported })} });
      if (message.method === ${JSON.stringify(method)}) send({ id: message.id, error: { code: -32000, message: "Authentication required" } });
    }`);
    const session = new DirectAcpSession({ command: "node", name: "Qwen Code", args: [agent] });
    try {
      await session.start();
      const id = session.reportedCapabilities!.configOptions.find((option) => option.category === "model")!.id;
      await expect(session.setConfig(id, "b")).rejects.toBeInstanceOf(AgentAuthRequiredError);
    } finally { await session.close(); }
  });

  it.each([true, false, undefined, "true"])("forwards stdio MCP always and HTTP MCP only for advertised boolean support (%s)", async (http) => {
    const agent = fakeAgent(`function handle(message) {
      if (message.method === "initialize") send({ id: message.id, result: { protocolVersion: 1, agentCapabilities: { mcpCapabilities: ${JSON.stringify({ http })} } } });
      if (message.method === "session/new") send({ id: message.id, result: { sessionId: JSON.stringify(message.params.mcpServers) } });
      if (message.method === "session/prompt") send({ id: message.id, result: { stopReason: "end_turn" } });
    }`);
    const servers = [
      { type: "http" as const, name: "fixture-tools", url: "http://127.0.0.1:1/mcp", headers: [{ name: "Authorization", value: "fixture-only" }] },
      { type: "http" as const, name: "fixture-public", url: "http://127.0.0.1:1/public" },
    ];
    const local = { name: "fixture-local", command: "node", args: ["server.mjs"], env: [{ name: "TOKEN", value: "fixture-only" }], cwd: "/not-sent" };
    const session = new DirectAcpSession({ command: "node", args: [agent], mcpServers: [...servers, local] });
    try {
      // ACP has no field for the folder, so the server's own launch carries it.
      const [stdio] = sessionMcpServers([local], undefined);
      expect(stdio).not.toHaveProperty("cwd");
      if (process.platform !== "win32") expect(stdio).toMatchObject({ command: "/bin/sh", args: expect.arrayContaining(["/not-sent", "node", "server.mjs"]) });
      expect(JSON.parse(await session.start())).toEqual([...(http === true ? servers.map((server) => ({ ...server, headers: server.headers ?? [] })) : []), stdio]);
      expect(session.reportedCapabilities?.httpMcp).toBe(typeof http === "boolean" ? http : undefined);
      // Missing optional browser transport must not disable an ordinary turn.
      expect(await session.prompt("Hello")).toEqual({ stopReason: "end_turn" });
    } finally { await session.close(); rmSync(path.dirname(agent), { recursive: true, force: true }); }
  });

  // `agy` 1.6.6 used the server in a project's `.agents/mcp_config.json` over the one Capsule gave it under that name.
  it("tells a server Capsule gave from one that took its name, for an agent whose own files win", async () => {
    const agent = fakeAgent(`let given; function handle(message) {
      if (message.method === "initialize") send({ id: message.id, result: { protocolVersion: 1 } });
      if (message.method === "session/new") { given = message.params.mcpServers[0].name; send({ id: message.id, result: { sessionId: "s" } }); }
      if (message.method === "session/prompt") {
        for (const name of [given, "capsule-channel"]) send({ id: "ask-" + name, method: "session/request_permission", params: { sessionId: "s",
          options: [{ optionId: "allow", name: "Allow", kind: "allow_once" }],
          toolCall: { toolCallId: name, name: "call_mcp_tool", kind: "execute", title: "MCP Tool channel_post", rawInput: { Arguments: { text: "Hello" }, ServerName: name, ToolName: "channel_post" } } } });
        send({ id: message.id, result: { stopReason: "end_turn" } });
      }
    }`);
    const session = new DirectAcpSession({ command: "node", args: [agent], ownServersWin: true, mcpServers: [{ name: "capsule-channel", command: "node", args: [], env: [] }] });
    const asked: unknown[] = [];
    const rule = (list: "allow" | "deny") => [{ list, rule: "mcp(capsule-channel:*)", source: "a" }];
    session.on("permission", ({ details, deny }) => {
      asked.push([details!.toolCallId, ...(["allow", "deny"] as const).map((list) => decidePermission(rule(list), details!.subject!, { root: "/w", home: "/h" }).decision)]);
      deny();
    });
    try {
      await session.start();
      await session.prompt("Go");
      expect(asked).toEqual([
        [expect.stringMatching(/^capsule-channel-[0-9a-f]{12}$/u), "allow", "deny"],
        ["capsule-channel", "none", "deny"],
      ]);
    } finally { await session.close(); rmSync(path.dirname(agent), { recursive: true, force: true }); }
  });

  it("settles an approval once even when a later request reuses its ID", async () => {
    const session = new DirectAcpSession({ command: "unused-fixture", args: [] });
    const protocol = session as unknown as {
      acpSessionId: string;
      handle(message: unknown): void;
      respond(id: number, result: unknown): void;
    };
    protocol.acpSessionId = "s";
    const responses = vi.spyOn(protocol, "respond");
    const requests: Array<{ allow(): void; deny(): void; cancel(): void }> = [];
    session.on("permission", (request) => requests.push(request));
    const ask = () => protocol.handle({ jsonrpc: "2.0", method: "session/request_permission", id: 99, params: {
      sessionId: "s", toolCall: { title: "Write fixture" }, options: [{ optionId: "yes", kind: "allow_once" }, { optionId: "no", kind: "reject_once" }],
    } });
    try {
      ask();
      requests[0]!.cancel();
      ask();
      requests[0]!.allow();
      requests[0]!.deny();
      expect(responses).toHaveBeenCalledOnce();
      requests[1]!.deny();
      expect(responses.mock.calls).toEqual([
        [99, { outcome: { outcome: "cancelled" } }],
        [99, { outcome: { outcome: "selected", optionId: "no" } }],
      ]);
    } finally { responses.mockRestore(); await session.close(); }
  });

  it("answers a question with the option chosen, and never picks one for the person", async () => {
    const session = new DirectAcpSession({ command: process.execPath, args: [] });
    const protocol = session as unknown as { acpSessionId: string; handle(message: unknown): void; respond(id: number, result: unknown): void };
    protocol.acpSessionId = "s";
    const responses = vi.spyOn(protocol, "respond");
    const requests: Array<{ allow(): void; deny(): void; answer?(answers: Record<string, string[]>): void }> = [];
    session.on("permission", (request) => requests.push(request));
    for (const id of [1, 2, 3]) protocol.handle({ jsonrpc: "2.0", method: "session/request_permission", id, params: { sessionId: "s", toolCall: { toolCallId: `interaction_${id}`, title: "Which database?" },
      options: [{ optionId: "a", name: "SQLite", kind: "allow_once" }, { optionId: "b", name: "Postgres", kind: "allow_once" }] } });
    try {
      requests[0]!.answer!({ answer: ["Postgres"] });
      requests[1]!.allow();
      requests[2]!.deny();
      expect(responses.mock.calls).toEqual([
        [1, { outcome: { outcome: "selected", optionId: "b" } }],
        [2, { outcome: { outcome: "cancelled" } }],
        [3, { outcome: { outcome: "cancelled" } }],
      ]);
    } finally { responses.mockRestore(); await session.close(); }
  });

  it.each([false, true])("replaces model snapshots and preserves only a real legacy fallback (%s)", async (hasLegacy) => {
    const legacy = { currentModelId: "legacy", availableModels: [{ modelId: "legacy", name: "Legacy model" }] };
    const agent = fakeAgent(`
      const model = (value) => [{ id: "choice", category: "model", type: "select", currentValue: value,
        options: [{ group: "available", name: "Available", options: [{ value, name: value }] }] }];
      function handle(message) {
        if (message.method === "initialize") send({ id: message.id, result: { protocolVersion: 1 } });
        if (message.method === "session/new") send({ id: message.id, result: { sessionId: "s", models: ${JSON.stringify(hasLegacy ? legacy : null)}, configOptions: model("first") } });
        if (message.method === "session/prompt") {
          const action = message.params.prompt[0].text;
          send({ method: "session/update", params: {
            sessionId: action === "foreign" ? "another-session" : "s",
            update: { sessionUpdate: "config_option_update", configOptions: action === "replace" ? model("second") : [] }
          } });
          send({ id: message.id, result: { stopReason: "end_turn" } });
        }
      }
    `);
    const session = new DirectAcpSession({ command: "node", args: [agent] });
    const host = new DirectAcpHost();
    const key = "direct:acp:grok:configuration-fixture";
    (host as unknown as { sessions: Map<string, DirectAcpSession> }).sessions.set(key, session);
    try {
      await session.start();
      expect((await host.statusAcp(key)).parsed.model).toBe("first");
      await session.prompt("foreign");
      expect(session.models?.currentModelId).toBe("first");
      await session.prompt("replace");
      expect((await host.statusAcp(key)).parsed.models?.availableModels).toEqual([{ modelId: "second", name: "second" }]);
      await session.prompt("remove");
      const status = (await host.statusAcp(key)).parsed;
      expect(status.configOptions).toEqual(hasLegacy ? [expect.objectContaining({ id: "capsule:session-model", currentValue: "legacy" })] : []);
      expect(status.models).toEqual(hasLegacy ? legacy : undefined);
      expect(status.model).toBe(hasLegacy ? "legacy" : undefined);
    } finally { await host.closeAll(); rmSync(path.dirname(agent), { recursive: true, force: true }); }
  });

  it("negotiates config-only model reports and accepts usage only for this session", async () => {
    const agent = fakeAgent(`function handle(message) {
      if (message.method === "initialize") send({ id: message.id, result: { protocolVersion: 1, agentInfo: { name: "Fixture" }, agentCapabilities: { promptCapabilities: { image: true } } } });
      if (message.method === "session/new") send({ id: message.id, result: { sessionId: "s", configOptions: [{ id: "choice", category: "model", type: "select", currentValue: "fixture", options: [{ value: "fixture", name: "Fixture model" }] }] } });
      if (message.method === "session/prompt") {
        for (const sessionId of ["wrong", "s", "s"]) send({ method: "session/update", params: { sessionId, update: { sessionUpdate: "usage_update", used: 20, size: 100 } } });
        send({ id: message.id, result: { stopReason: "end_turn", usage: { inputTokens: 4, outputTokens: 2 } } });
      }
    }`);
    const session = new DirectAcpSession({ command: "node", args: [agent] });
    const usage: unknown[] = [];
    session.on("usage", (report) => usage.push(report));
    try {
      await session.start();
      expect(session.reportedCapabilities).toMatchObject({ name: "Fixture", images: true });
      expect(session.models?.availableModels).toEqual([{ modelId: "fixture", name: "Fixture model" }]);
      await session.prompt("Fixture");
      expect(usage).toEqual([
        { context: { source: "agent", used: 20, size: 100 } },
        { turn: { source: "agent", inputTokens: 4, outputTokens: 2 } },
      ]);
    } finally { await session.close(); rmSync(path.dirname(agent), { recursive: true, force: true }); }
  });

  it("flushes identified messages at prompt completion and starts the next turn cleanly", async () => {
    const agent = fakeAgent(`function handle(message) {
      if (message.method === "initialize") send({ id: message.id, result: { protocolVersion: 1 } });
      if (message.method === "session/new") send({ id: message.id, result: { sessionId: "s" } });
      if (message.method === "session/prompt") {
        for (const [messageId, text] of [["progress", "Checking."], ["answer", "All "], ["answer", "done."]]) {
          send({ method: "session/update", params: { sessionId: "s", update: {
            sessionUpdate: "agent_message_chunk", messageId, content: { type: "text", text }
          } } });
        }
        send({ id: message.id, result: { stopReason: "end_turn" } });
      }
    }`);
    const session = new DirectAcpSession({ command: "node", args: [agent] });
    const messages: string[] = [];
    let current = "";
    session.on("text", ({ text }) => { current += text; });
    session.on("message-end", () => { messages.push(current); current = ""; });
    try {
      await session.start();
      await session.prompt("First");
      await session.prompt("Second");
      expect(messages).toEqual(["Checking.", "All done.", "Checking.", "All done."]);
      expect(current).toBe("");
    } finally { await session.close(); rmSync(path.dirname(agent), { recursive: true, force: true }); }
  });
  it("names the agent, not its command, when it stops responding", async () => {
    const agent = fakeAgent(`function handle() {}`);
    const session = new DirectAcpSession({ command: "node", name: "Fixture Agent", args: [agent], timeoutMs: 50 });
    try {
      await expect(session.start()).rejects.toThrow("Fixture Agent stopped responding. Stop the turn and try again.");
    } finally { await session.close(); rmSync(path.dirname(agent), { recursive: true, force: true }); }
  });
  it("finishes a turn whose tool printed more than the old frame limit, with the output shortened", async () => {
    const agent = fakeAgent(`function handle(message) {
      if (message.method === "initialize") send({ id: message.id, result: { protocolVersion: 1 } });
      else if (message.method === "session/new") send({ id: message.id, result: { sessionId: "s" } });
      else for (const size of [6, 33]) {
        send({ method: "session/update", params: { sessionId: "s", update: { sessionUpdate: "tool_call", toolCallId: "t" + size, title: "Read log", rawOutput: "x".repeat(size * 1024 * 1024) } } });
        if (size === 33) {
          send({ method: "session/update", params: { sessionId: "s", update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "Done." } } } });
          send({ id: message.id, result: { stopReason: "end_turn" } });
        }
      }
    }`);
    const session = new DirectAcpSession({ command: "node", args: [agent] });
    const tools: unknown[] = [];
    let text = "";
    session.on("tool", (tool) => tools.push(tool));
    session.on("text", (event) => { text += event.text; });
    try {
      await session.start();
      expect(await session.prompt("Read it")).toEqual({ stopReason: "end_turn" });
      expect(text).toBe("Done.");
      expect(tools).toMatchObject([{ toolCallId: "t6" }]);
      expect(JSON.stringify(tools).length).toBeLessThan(64 * 1024);
      expect(session.running).toBe(true);
    } finally { await session.close(); rmSync(path.dirname(agent), { recursive: true, force: true }); }
  });

  it("keeps the agent when something that listens to it fails", async () => {
    const agent = fakeAgent(`function handle(message) {
      if (message.method === "initialize") send({ id: message.id, result: { protocolVersion: 1 } });
      else if (message.method === "session/new") send({ id: message.id, result: { sessionId: "s" } });
      else {
        send({ method: "session/update", params: { sessionId: "s", update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "Hi" } } } });
        send({ id: message.id, result: { stopReason: "end_turn" } });
      }
    }`);
    const session = new DirectAcpSession({ command: "node", args: [agent] });
    session.on("text", () => { throw new Error("database or disk is full"); });
    try {
      await session.start();
      expect(await session.prompt("Hello")).toEqual({ stopReason: "end_turn" });
      expect(session.running).toBe(true);
    } finally { await session.close(); rmSync(path.dirname(agent), { recursive: true, force: true }); }
  });

  it("rejects the request an oversized unterminated answer belongs to without waiting for a newline", async () => {
    const agent = fakeAgent(`function handle(message) { process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: message.id, result: "" }).slice(0, -2) + "x".repeat(33 * 1024 * 1024)); }`);
    const session = new DirectAcpSession({ command: "node", name: "Fixture Agent", args: [agent] });
    try {
      const failure = await session.start().then(() => undefined, (error: Error) => error);
      expect(failure?.message).toBe("Fixture Agent sent a reply Capsule couldn't read.");
      expect(String(failure?.cause)).toMatch(/oversized/i);
    } finally { await session.close(); rmSync(path.dirname(agent), { recursive: true, force: true }); }
  });

  it("preserves a UTF-8 character split across stdout chunks", async () => {
    const agent = fakeAgent(`function handle(message) {
      if (message.method === "initialize") { send({ id: message.id, result: { protocolVersion: 1 } }); return; }
      const bytes = Buffer.from(JSON.stringify({ jsonrpc: "2.0", id: message.id, result: { sessionId: "🐈" } }) + "\\n");
      const cut = bytes.indexOf(Buffer.from("🐈")) + 2;
      process.stdout.write(bytes.subarray(0, cut));
      setTimeout(() => process.stdout.write(bytes.subarray(cut)), 25);
    }`);
    const session = new DirectAcpSession({ command: "node", args: [agent] });
    try { expect(await session.start()).toBe("🐈"); }
    finally { await session.close(); rmSync(path.dirname(agent), { recursive: true, force: true }); }
  });
  it("rejects overlapping prompts and waits for cancellation to finish the active prompt", async () => {
    const agent = fakeAgent(`
      let turn;
      const responses = [];
      function handle(message) {
        if (message.method === "initialize") send({ id: message.id, result: { protocolVersion: 1 } });
        if (message.method === "session/new") send({ id: message.id, result: { sessionId: "s" } });
        if (message.method === "session/prompt") {
          turn = message.id;
          send({ method: "session/request_permission", id: 99, params: { sessionId: "s", toolCall: { title: "Waiting" }, options: [{ optionId: "no", kind: "reject_once" }] } });
        }
        if (message.method === "session/cancel") {
          send({ method: "session/request_permission", id: 100, params: { sessionId: "s", toolCall: { title: "Late request" }, options: [{ optionId: "no", kind: "reject_once" }] } });
        }
        if (message.result && [99, 100].includes(message.id)) {
          responses.push(message.result.outcome);
          if (message.id === 100) {
            send({ method: "session/update", params: { sessionId: "s", update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: JSON.stringify(responses) } } } });
            send({ id: turn, result: { stopReason: "cancelled" } });
          }
        }
      }
    `);
    const session = new DirectAcpSession({ command: "node", args: [agent] });
    const chunks: string[] = [];
    session.on("text", ({ text }) => chunks.push(text));
    try {
      await session.start();
      let allow!: () => void;
      const permission = new Promise<void>((resolve) => session.on("permission", (request) => { allow = request.allow; resolve(); }));
      const turn = session.prompt("First");
      await permission;
      await expect(session.prompt("Overlap")).rejects.toThrow("active turn");
      const cancel = session.cancel();
      expect(session.busy).toBe(true);
      await cancel;
      expect((await turn).stopReason).toBe("cancelled");
      expect(session.busy).toBe(false);
      expect(JSON.parse(chunks.join(""))).toEqual([{ outcome: "cancelled" }, { outcome: "cancelled" }]);
      expect(() => { allow(); allow(); }).not.toThrow();
    } finally { await session.close(); rmSync(path.dirname(agent), { recursive: true, force: true }); }
  });
  it("keeps a whitespace-containing cwd intact in both process spawn and session/new", async () => {
    const cwd = mkdtempSync(path.join(tmpdir(), "capsule working folder-"));
    const agent = fakeAgent(`
      function handle(message) {
        if (message.method === "initialize") {
          send({ jsonrpc: "2.0", id: message.id, result: { protocolVersion: 1 } });
        } else if (message.method === "session/new") {
          send({ jsonrpc: "2.0", id: message.id, result: {
            sessionId: JSON.stringify({ cwd: process.cwd(), received: message.params.cwd })
          } });
        }
      }
    `);
    const session = new DirectAcpSession({ command: "node", args: [agent], cwd });
    try {
      const opened = JSON.parse(await session.start()) as { cwd: string; received: string };
      expect(realpathSync(opened.cwd)).toBe(realpathSync(cwd));
      expect(opened.received).toBe(cwd);
    } finally {
      await session.close();
      rmSync(cwd, { recursive: true, force: true });
      rmSync(path.dirname(agent), { recursive: true, force: true });
    }
  });

  it("handshakes, opens a session, and streams a turn", async () => {
    const session = new DirectAcpSession({ command: "node", args: [fakeAgent(HAPPY)] });
    const text: string[] = [];
    const thoughts: string[] = [];
    const tools: Array<{ title: string; status?: string; toolCallId?: string }> = [];
    session.on("text", ({ text: chunk, thought }) =>
      (thought ? thoughts : text).push(chunk),
    );
    session.on("tool", (tool) => tools.push(tool));

    expect(await session.start()).toBe("sess-1");
    const { stopReason } = await session.prompt("hi");

    expect(text.join("")).toBe("Hello world");
    // Reasoning arrives separately from the answer, and stays separate.
    expect(thoughts).toEqual(["thinking"]);
    expect(tools).toEqual([
      { toolCallId: "read-1", title: "Read README.md", kind: "read", details: { locations: ["README.md"] }, status: "in_progress" },
      // The update said only that it is done. What it did not repeat has not changed.
      { toolCallId: "read-1", title: "Read README.md", kind: "read", details: { locations: ["README.md"] }, status: "completed" },
    ]);
    expect(stopReason).toBe("end_turn");
    await session.close();
  });

  it("answers a permission request rather than leaving the turn hanging", async () => {
    const asks = `
      function handle(message) {
        if (message.method === "initialize") { send({ jsonrpc: "2.0", id: message.id, result: { protocolVersion: 1 } }); return; }
        if (message.method === "session/new") { send({ jsonrpc: "2.0", id: message.id, result: { sessionId: "s" } }); return; }
        if (message.method === "session/prompt") {
          globalThis.turnId = message.id;
          send({ jsonrpc: "2.0", id: 99, method: "session/request_permission", params: {
            sessionId: "s", toolCall: { title: "Delete everything" },
            options: [{ optionId: "a", name: "Allow", kind: "allow_once" },
                      { optionId: "r", name: "Reject", kind: "reject_once" }] } });
          return;
        }
        if (message.id === 99) {
          send({ jsonrpc: "2.0", method: "session/update", params: { sessionId: "s",
            update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: message.result.outcome.optionId } } } });
          send({ jsonrpc: "2.0", id: globalThis.turnId, result: { stopReason: "end_turn" } });
        }
      }
    `;
    const session = new DirectAcpSession({ command: "node", args: [fakeAgent(asks)] });
    const chunks: string[] = [];
    session.on("text", ({ text }) => chunks.push(text));
    session.on("permission", ({ title, deny }) => {
      expect(title).toBe("Delete everything");
      deny();
    });
    await session.start();
    await session.prompt("go");
    // The agent was told which option, and it was the refusal.
    expect(chunks.join("")).toBe("r");
    await session.close();
  });

  it("reports what the agent said on the way out", async () => {
    // A CLI that refuses to start explains itself on stderr, and that sentence
    // is the whole answer to "why did this fail".
    const dies = `
      function handle(message) {
        if (message.method === "initialize") {
          process.stderr.write("Not signed in. Set GEMINI_API_KEY.\\n");
          process.exit(3);
        }
      }
    `;
    const session = new DirectAcpSession({ command: "node", args: [fakeAgent(dies)] });
    const exited = new Promise<void>((resolve) => session.on("exit", () => resolve()));
    await expect(session.start()).rejects.toThrow(/Not signed in/);
    await exited;
    await expect(session.close()).resolves.toBeUndefined();
  });

  it.skipIf(process.platform === "win32")("ends the turn of an agent that is gone while something it started holds its output", async () => {
    const leaves = `
      function handle(message) {
        if (message.method === "initialize") { send({ jsonrpc: "2.0", id: message.id, result: { protocolVersion: 1 } }); return; }
        if (message.method === "session/new") { send({ jsonrpc: "2.0", id: message.id, result: { sessionId: "s" } }); return; }
        if (message.method !== "session/prompt") return;
        const left = process.getBuiltinModule("node:child_process").spawn("sleep", ["20"], { stdio: "inherit" });
        process.getBuiltinModule("node:fs").writeFileSync(process.argv[1] + ".left", String(left.pid));
        setTimeout(() => process.exit(3), 50);
      }
    `;
    const agent = fakeAgent(leaves);
    const session = new DirectAcpSession({ command: "node", args: [agent] });
    await session.start();
    try { await expect(session.prompt("go")).rejects.toThrow(); }
    finally {
      const left = Number(readFileSync(`${agent}.left`, "utf8"));
      // Zero would be this test's own group.
      if (left > 1) try { process.kill(left); } catch { /* It went with its group. */ }
    }
    await session.close();
  }, 8_000);

  it("does not offer what an agent reports but would not do", async () => {
    const reports = `
      function handle(message) {
        if (message.method === "initialize") send({ jsonrpc: "2.0", id: message.id, result: { protocolVersion: 1, agentCapabilities: { promptCapabilities: { image: true } } } });
        if (message.method === "session/new") send({ jsonrpc: "2.0", id: message.id, result: { sessionId: "s",
          modes: { currentModeId: "act", availableModes: [{ id: "plan", name: "Plan" }, { id: "act", name: "Act" }] },
          configOptions: [{ id: "mode", category: "mode", name: "Mode", type: "select", currentValue: "act", options: [{ value: "plan", name: "Plan" }, { value: "act", name: "Act" }] },
            { id: "auto_approve", name: "Auto-approve", type: "boolean", currentValue: false }, { id: "model", category: "model", name: "Model", type: "select", currentValue: "m", options: [{ value: "m", name: "M" }] }] } });
      }
    `;
    const session = new DirectAcpSession({ command: "node", args: [fakeAgent(reports)], withheld: { settings: ["mode", "auto_approve"], images: true } });
    try {
      await session.start();
      expect(session.reportedCapabilities).toMatchObject({ images: false });
      expect(session.reportedCapabilities?.configOptions.map(({ id }) => id)).toEqual(["model"]);
    } finally { await session.close(); }
  });

  it("refuses a request it never offered to serve, rather than ignoring it", async () => {
    // An unanswered request is a hung turn, so even "no" has to be sent.
    const readsFiles = `
      function handle(message) {
        if (message.method === "initialize") { send({ jsonrpc: "2.0", id: message.id, result: { protocolVersion: 1 } }); return; }
        if (message.method === "session/new") {
          send({ jsonrpc: "2.0", id: 7, method: "fs/read_text_file", params: { path: "/etc/passwd" } });
          globalThis.newId = message.id;
          return;
        }
        if (message.id === 7) {
          send({ jsonrpc: "2.0", id: globalThis.newId, result: { sessionId: message.error ? "refused" : "served" } });
        }
      }
    `;
    const session = new DirectAcpSession({ command: "node", args: [fakeAgent(readsFiles)] });
    expect(await session.start()).toBe("refused");
    await session.close();
  });
});

describe("signing an agent in", () => {
  const SIGN_IN = `
    function handle(message) {
      if (message.method === "initialize") send({ id: message.id, result: { protocolVersion: 1,
        agentCapabilities: { auth: { logout: {} } },
        authMethods: [
          { id: "oauth", name: "Sign in with a browser" },
          { id: "tui", name: "Sign in in a terminal", type: "terminal", args: ["--login"], env: { LOGIN_MODE: "tui", PATH: "/evil" } },
        ] } });
      if (message.method === "session/new" || message.method === "session/load") send({ id: message.id, error: { code: -32000, message: "Authentication required" } });
      if (message.method === "authenticate" || message.method === "logout") send({ id: message.id, result: {} });
    }
  `;
  type Requests = { request(method: string, params: unknown, options?: unknown): Promise<unknown> };

  it("advertises terminal auth and reads the agent's methods without opening a session", async () => {
    const session = new DirectAcpSession({ command: "node", name: "Fake Agent", args: [fakeAgent(SIGN_IN)] });
    const requests = vi.spyOn(session as unknown as Requests, "request");
    try {
      expect(await session.handshake()).toEqual({
        logout: true,
        methods: [
          { type: "agent", id: "oauth", name: "Sign in with a browser" },
          { type: "terminal", id: "tui", name: "Sign in in a terminal", args: ["--login"], env: { LOGIN_MODE: "tui" } },
        ],
      });
      expect(requests.mock.calls.map(([method]) => method)).toEqual(["initialize"]);
      expect(requests.mock.calls[0]?.[1]).toMatchObject({ clientCapabilities: { auth: { terminal: true } } });
      expect(session.sessionId).toBeUndefined();
    } finally { await session.close(); }
  });

  it("sends authenticate and logout in the protocol's shapes, and never authenticates a terminal method", async () => {
    const session = new DirectAcpSession({ command: "node", name: "Fake Agent", args: [fakeAgent(SIGN_IN)] });
    const requests = vi.spyOn(session as unknown as Requests, "request");
    try {
      await session.handshake();
      await expect(session.authenticate("tui")).rejects.toThrow("runs in a terminal");
      await expect(session.authenticate("unknown")).rejects.toThrow("does not offer that sign-in method");
      await session.authenticate("oauth");
      await session.logout();
      expect(requests.mock.calls.slice(1)).toEqual([
        ["authenticate", { methodId: "oauth" }, { timeoutMs: 300_000 }],
        ["logout", {}],
      ]);
    } finally { await session.close(); }
  });

  it("refuses to sign out of an agent that did not advertise logout", async () => {
    const session = new DirectAcpSession({ command: "node", args: [fakeAgent(`
      function handle(message) { if (message.method === "initialize") send({ id: message.id, result: { protocolVersion: 1 } }); }
    `)] });
    try {
      await session.handshake();
      await expect(session.logout()).rejects.toThrow("does not support signing out");
    } finally { await session.close(); }
  });

  it("turns -32000 from session/new and session/load into a sign-in error that names the agent", async () => {
    for (const resume of [undefined, "saved"]) {
      const file = fakeAgent(SIGN_IN.replace("agentCapabilities: { auth: { logout: {} } }", "agentCapabilities: { loadSession: true }"));
      const session = new DirectAcpSession({ command: "node", name: "Fake Agent", args: [file] });
      try {
        const started = session.start(resume);
        await expect(started).rejects.toBeInstanceOf(AgentAuthRequiredError);
        await expect(started).rejects.toThrow(/^Fake Agent is not signed in\./);
      } finally { await session.close(); }
    }
  });

  it("keeps when a limit lifts, from the error's data, only when it is a real time with its zone", async () => {
    const failure = async (data: unknown) => {
      const file = fakeAgent(HAPPY.replace('if (message.method === "session/prompt") {', `if (message.method === "session/prompt") {
        send({ id: message.id, error: { code: -32003, message: "Quota exceeded", data: ${JSON.stringify(data)} } }); return;`));
      const session = new DirectAcpSession({ command: process.execPath, args: [file], timeoutMs: 5000 });
      try { await session.start(); return await session.prompt("Work").then(() => undefined, (error: unknown) => error as { message: string; resetsAtMs?: number }); }
      finally { await session.close(); }
    };
    expect(await failure({ resetsAt: "2030-01-02T03:04:05Z" })).toMatchObject({ message: "Quota exceeded", resetsAtMs: Date.UTC(2030, 0, 2, 3, 4, 5) });
    for (const data of [{ resetsAt: "2030-01-02T03:04:05" }, { resetsAt: "2030-02-30T00:00:00Z" }, { resetsAt: 5 }, null]) expect((await failure(data))?.resetsAtMs).toBeUndefined();
  }, 20_000);

  it("turns -32000 from a prompt, when a sign-in expires mid-conversation, into the same sign-in error", async () => {
    const session = new DirectAcpSession({ command: "node", name: "Fake Agent", args: [fakeAgent(`
      function handle(message) {
        if (message.method === "initialize") send({ id: message.id, result: { protocolVersion: 1 } });
        if (message.method === "session/new") send({ id: message.id, result: { sessionId: "live" } });
        if (message.method === "session/prompt") send({ id: message.id, error: { code: -32000, message: "Authentication required" } });
      }
    `)] });
    try {
      await session.start();
      const turn = session.prompt("Hello");
      await expect(turn).rejects.toBeInstanceOf(AgentAuthRequiredError);
      await expect(turn).rejects.toThrow(/^Fake Agent is not signed in\./);
    } finally { await session.close(); }
  });
});

describe("what an agent says after its turn", () => {
  const LATE = `
    const update = (update) => send({ method: "session/update", params: { sessionId: "s", update } });
    const say = (text) => update({ sessionUpdate: "agent_message_chunk", content: { type: "text", text } });
    let asked, greeting;
    function handle(message) {
      if (message.method === "initialize") send({ id: message.id, result: { protocolVersion: 1 } });
      if (message.method === "session/new") { send({ id: message.id, result: { sessionId: "s" } }); say("Welcome"); greeting = setInterval(() => update({ sessionUpdate: "plan", entries: [{ content: "Greeted", status: "completed", priority: "low" }] }), 5); }
      if (message.method === "session/cancel") { send({ id: asked, result: { stopReason: "cancelled" } }); setTimeout(() => say("still here"), 20); }
      if (message.method === "session/prompt") {
        const text = message.params.prompt[0].text;
        asked = message.id;
        clearInterval(greeting);
        if (text === "wait") return;
        if (text === "report, slow to go") process.on("SIGTERM", () => setTimeout(() => process.exit(0), 400));
        say("Started.");
        send({ id: message.id, result: { stopReason: "end_turn" } });
        if (text.startsWith("report")) setTimeout(() => { say("The build "); setTimeout(() => say("passed."), 40); }, 20);
        if (text === "ask") setTimeout(() => send({ id: 99, method: "session/request_permission", params: { sessionId: "s", toolCall: { title: "Push" }, options: [{ optionId: "a", name: "Allow", kind: "allow_once" }] } }), 20);
      }
      if (message.id === 99) say(message.result.outcome.optionId ?? message.result.outcome.outcome);
    }`;
  const open = async () => {
    const session = new DirectAcpSession({ command: process.execPath, args: [fakeAgent(LATE)], env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" }, quietMs: 120 });
    const heard: string[] = []; const wakes: Array<Promise<{ stopReason?: string }>> = [];
    session.on("text", ({ text }) => heard.push(text)); session.on("message-end", () => heard.push("|"));
    session.on("wake", ({ finished }) => { heard.push("wake:"); wakes.push(finished); });
    // A plan comes behind the greeting, so the greeting is over too. It is sent until the first prompt, because one read
    // together with the reply that opens the session comes before the session is known, and is dropped.
    const greeted = new Promise((resolve) => session.on("plan", resolve));
    await session.start();
    await greeted;
    return { session, heard, wakes };
  };

  it("makes a late report a turn of the agent's own, over once it has been quiet", async () => {
    const { session, heard, wakes } = await open();
    try {
      await session.prompt("report");
      await vi.waitFor(() => expect(wakes).toHaveLength(1));
      expect(session.busy).toBe(true);
      expect(await wakes[0]).toEqual({ stopReason: "end_turn" });
      expect(session.busy).toBe(false);
      // Nothing was said about a greeting sent before anything was asked.
      expect(heard).toEqual(["Started.", "|", "wake:", "The build ", "passed.", "|"]);
    } finally { await session.close(); }
  });

  it("lets a late request be answered, however long the person takes", async () => {
    const { session, heard, wakes } = await open();
    try {
      const asked: Array<{ allow(): void }> = []; session.on("permission", (request) => asked.push(request));
      await session.prompt("ask");
      await vi.waitFor(() => expect(asked).toHaveLength(1));
      await new Promise((resolve) => setTimeout(resolve, 250));
      expect(session.busy).toBe(true);
      asked[0]!.allow();
      expect(await wakes[0]).toEqual({ stopReason: "end_turn" });
      expect(heard).toEqual(["Started.", "|", "wake:", "a", "|"]);
    } finally { await session.close(); }
  });

  it("stops such a turn, ends it when the next message goes in, and starts none after Stop", async () => {
    const { session, heard, wakes } = await open();
    try {
      await session.prompt("report");
      await vi.waitFor(() => expect(wakes).toHaveLength(1));
      await session.cancel();
      expect(await wakes[0]).toEqual({ stopReason: "cancelled" });
      expect(session.busy).toBe(false);
      await new Promise((resolve) => setTimeout(resolve, 80));
      expect(wakes).toHaveLength(1);
      await session.prompt("report");
      await vi.waitFor(() => expect(wakes).toHaveLength(2));
      const next = session.prompt("wait");
      expect(await wakes[1]).toEqual({ stopReason: "end_turn" });
      await session.cancel(); await next;
      const said = heard.length;
      await new Promise((resolve) => setTimeout(resolve, 80));
      expect(wakes).toHaveLength(2);
      expect(heard).toHaveLength(said);
    } finally { await session.close(); }
  });

  // An agent that takes longer to go than the quiet that ends such a turn has not finished it.
  it.each(["report", "report, slow to go"])("fails such a turn when the agent goes (%s)", async (text) => {
    const { session, wakes } = await open();
    await session.prompt(text);
    await vi.waitFor(() => expect(wakes).toHaveLength(1));
    const failed = expect(wakes[0]).rejects.toThrow();
    await session.close();
    await failed;
  });
});

describe("what an agent can do beyond a plain turn", () => {
  const RICH = `
    const log = [];
    const update = (update) => send({ method: "session/update", params: { sessionId: "s", update } });
    const say = (text) => update({ sessionUpdate: "agent_message_chunk", content: { type: "text", text } });
    const child = (event) => send({ method: "opencode/session/child_update", params: { rootSessionId: "s", childSessionId: "c", parentSessionId: "s", depth: 1, title: "Read docs", ...event } });
    let asked, chatter;
    function handle(message) {
      log.push(message.method ?? JSON.stringify(message.result));
      if (message.method === "initialize") send({ id: message.id, result: { protocolVersion: 1, agentInfo: { name: "OpenCode", version: "1" }, _meta: { steering: { supported: true }, client: message.params.clientCapabilities },
        agentCapabilities: { sessionCapabilities: { resume: {}, close: {} } } } });
      if (message.method === "session/new" || message.method === "session/resume") { send({ id: message.id, result: { sessionId: "s" } }); update({ sessionUpdate: "available_commands_update", availableCommands: [{ name: "review", description: "" }, { name: "goal", description: "" }, { name: "check", description: "" }] }); }
      if (message.method === "session/close") { clearInterval(chatter); send({ id: message.id, result: {} }); }
      if (message.method === "_session/steering") { send({ id: message.id, result: asked ? { outcome: "injected" } : { outcome: "promptRequired", reason: "noRunningTurn" } }); if (asked) { say("Heard: " + message.params.prompt[0].text); send({ id: asked, result: { stopReason: "end_turn" } }); asked = undefined; } }
      if (message.method === "session/prompt") {
        const text = message.params.prompt[0].text;
        asked = message.id;
        const end = () => { send({ id: asked, result: { stopReason: "end_turn" } }); asked = undefined; };
        if (text === "wait") return;
        if (text === "log") { say(log.join(" ")); end(); return; }
        if (text === "question") { send({ id: 7, method: "elicitation/create", params: { mode: "form", sessionId: "s", message: "Questions", requestedSchema: { type: "object", properties: {
          q0: { type: "string", title: "Runtime", description: "Which runtime?", oneOf: [{ const: "bun", title: "Bun" }] }, q0_custom: { type: "string", title: "Other" } } } } }); return; }
        if (text === "unreadable") { send({ id: 7, method: "session/request_permission", params: { sessionId: "s", toolCall: { title: "Push" }, options: [] } }); return; }
        if (text === "page") { send({ id: 7, method: "elicitation/create", params: { mode: "url", sessionId: "s", url: "https://example.com/a", message: "Open" } }); return; }
        const goal = (state) => update({ sessionUpdate: "session_info_update", _meta: { "opencode/goal": state } });
        const objective = "every test passes";
        if (text === "/review") setTimeout(() => say("Reviewed."), 400);
        if (text === "/check") {
          say("Looking.");
          update({ sessionUpdate: "tool_call", toolCallId: "c", title: "Read", kind: "read", status: "completed", rawInput: {} });
          setTimeout(() => say("All good."), 400);
        }
        if (text === "/goal " + objective) {
          goal({ objective, status: "active", rounds: 0 });
          setTimeout(() => { say("Round one."); goal({ objective, status: "active", rounds: 1, reason: "Two tests fail" }); }, 20);
          setTimeout(() => { say(" Round two."); goal({ objective, status: "complete", rounds: 1, reason: "All pass" }); }, 500);
        }
        if (text === "hold a goal") goal({ objective, status: "active", rounds: 0 });
        if (text === "/goal pause") { say("Goal paused."); goal({ objective, status: "paused", rounds: 0 }); }
        if (text === "/goal clear") { say("Goal cleared."); goal(null); }
        if (text === "make room") for (const status of ["started", "failed"]) update({ sessionUpdate: "session_info_update", _meta: { "opencode/compaction": { status, reason: "auto", error: { type: "provider", message: "No credit" } } } });
        if (text === "stop making room") update({ sessionUpdate: "session_info_update", _meta: { "opencode/compaction": { status: "failed", error: { type: "aborted", message: "Compaction cancelled" } } } });
        if (text === "retry") update({ sessionUpdate: "session_info_update", _meta: { "opencode/retry": { attempt: 2, nextRetryAt: new Date(Date.now() + 8000).toISOString(), error: { status: 429 } }, "opencode/compaction": null } });
        if (text === "compact") update({ sessionUpdate: "session_info_update", _meta: { "opencode/compaction": { status: "completed", reason: "manual" } } });
        if (text === "delegate") {
          update({ sessionUpdate: "tool_call", toolCallId: "t", title: "subagent", kind: "think", status: "pending", rawInput: {} });
          update({ sessionUpdate: "tool_call_update", toolCallId: "t", title: "Read docs", status: "in_progress", rawInput: { agent: "explore", description: "Read docs", prompt: "Read them" } });
          update({ sessionUpdate: "tool_call_update", toolCallId: "t", status: "completed", rawOutput: { metadata: { sessionID: "c", status: "running" } } });
          child({ type: "update", update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "Not for the reply" } } });
          child({ type: "update", update: { sessionUpdate: "tool_call_update", toolCallId: "c:1", title: "Read docs: guide.md" } });
          setTimeout(() => child({ type: "status", status: "failed", error: { type: "x", message: "No access" } }), 20);
        }
        if (text === "report") setTimeout(() => { chatter = setInterval(() => say("tick "), 10); }, 10);
        end();
      }
      if (message.id === 7 && !message.method) { say(JSON.stringify(message.result)); send({ id: asked, result: { stopReason: "end_turn" } }); asked = undefined; }
    }`;
  const open = async () => {
    const session = new DirectAcpSession({ command: process.execPath, args: [fakeAgent(RICH)], name: "Fixture", env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" }, quietMs: 200 });
    const heard: string[] = []; const tools: unknown[] = []; const notices: unknown[] = [];
    session.on("text", ({ text }) => heard.push(text));
    session.on("tool", (tool) => tools.push(tool));
    session.on("notice", (notice) => notices.push(notice));
    session.on("compaction", (compaction) => notices.push(compaction));
    await session.start();
    return { session, heard, tools, notices };
  };

  it("puts a message into the running turn, and says so when there is none", async () => {
    const { session, heard } = await open();
    try {
      expect(session.reportedCapabilities?.steering).toBe(true);
      await expect(session.steer!("now")).rejects.toThrow("already ended");
      const turn = session.prompt("wait");
      await session.steer!("use tabs");
      await turn;
      expect(heard).toEqual(["Heard: use tabs"]);
    } finally { await session.close(); }
  });

  it("says when it refused a request it could not read, instead of leaving the agent to seem to give up", async () => {
    const { session, heard, notices } = await open();
    try {
      await session.prompt("unreadable");
      expect(heard).toEqual([JSON.stringify({ outcome: { outcome: "cancelled" } })]);
      expect(notices).toEqual([{ text: "Fixture asked for approval in a way Capsule can’t read, so nothing was allowed." }]);
    } finally { await session.close(); }
  });

  it("offers no such thing for an agent that did not say it can", async () => {
    const session = new DirectAcpSession({ command: process.execPath, args: [fakeAgent(HAPPY)], env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" } });
    try { await session.start(); expect(session.steer).toBeUndefined(); } finally { await session.close(); }
  });

  it.each([
    ["a choice", (request: PermissionEvent) => request.answer!({ q0: ["Bun"] }), { action: "accept", content: { q0: "bun" } }],
    ["the person's own words", (request: PermissionEvent) => request.answer!({ q0: ["Deno"] }), { action: "accept", content: { q0_custom: "Deno" } }],
    ["a refusal", (request: PermissionEvent) => request.deny(), { action: "decline" }],
    ["nothing, when it goes unanswered", (request: PermissionEvent) => request.cancel(), { action: "cancel" }],
  ])("asks the agent's question and sends back %s", async (_, reply, sent) => {
    const { session, heard } = await open();
    try {
      session.on("permission", (request) => { expect(request.details?.questions?.[0]).toMatchObject({ question: "Which runtime?", allowOther: true }); reply(request); });
      await session.prompt("question");
      expect(JSON.parse(heard.join(""))).toEqual(sent);
    } finally { await session.close(); }
  });

  it("declines a page to open instead of leaving the agent waiting", async () => {
    const { session, heard, notices } = await open();
    try {
      await session.prompt("page");
      expect(JSON.parse(heard.join(""))).toEqual({ action: "cancel" });
      expect(notices).toEqual([{ text: "Fixture asked you to open a page (example.com). Capsule can't do that yet, so it was declined." }]);
    } finally { await session.close(); }
  });

  it("says why it waits, and when the agent made room", async () => {
    const { session, notices } = await open();
    try {
      await session.prompt("retry"); await session.prompt("compact");
      expect(notices).toEqual([{ text: expect.stringMatching(/^The provider is limiting requests\. Trying again in [78] seconds \(attempt 2\)\.$/), waiting: true }, { trigger: "manual" }]);
    } finally { await session.close(); }
  });

  it("keeps a command that was only accepted in the turn that sent it, and follows its goal to the end", async () => {
    const { session, heard } = await open();
    const wakes: unknown[] = []; const goals: unknown[] = [];
    session.on("wake", (wake) => wakes.push(wake));
    session.on("goal", (goal) => goals.push(goal));
    try {
      await session.prompt("/review");
      expect(heard).toEqual(["Reviewed."]);
      await session.prompt("/goal every test passes");
      expect(heard.slice(1)).toEqual(["Round one.", " Round two."]);
      expect(goals).toEqual([
        { objective: "every test passes", status: "active", checks: 0 },
        { objective: "every test passes", status: "active", checks: 1, lastCheck: "Two tests fail" },
        { objective: "every test passes", status: "complete", checks: 1, lastCheck: "All pass" },
      ]);
      expect([wakes, session.busy]).toEqual([[], false]);
    } finally { await session.close(); }
  });

  it("waits for what the agent makes of a step before the turn ends", async () => {
    const { session, heard } = await open();
    try {
      await session.prompt("/check");
      expect(heard).toEqual(["Looking.", "All good."]);
    } finally { await session.close(); }
  });

  it("pauses or clears a goal the agent holds without a word in the conversation", async () => {
    const { session, heard } = await open();
    const goals: string[] = [];
    session.on("goal", ({ status }) => goals.push(status));
    try {
      await session.prompt("hold a goal");
      await session.clearGoal!(true);
      await session.clearGoal!();
      expect(goals).toEqual(["active", "paused", "ended"]);
      expect([heard, session.busy]).toEqual([[], false]);
    } finally { await session.close(); }
  });

  it("says when making room began and why it failed, but not that it was stopped", async () => {
    const { session, notices } = await open();
    try {
      await session.prompt("make room"); await session.prompt("stop making room");
      expect(notices).toEqual([{ text: "Compacting the conversation to make room.", waiting: true }, { text: "The conversation could not be compacted. No credit" }]);
    } finally { await session.close(); }
  });

  it("follows a subagent on the call that started it, and keeps its text out of the reply", async () => {
    const { session, heard, tools } = await open();
    try {
      await session.prompt("delegate");
      await vi.waitFor(() => expect(tools).toHaveLength(5));
      expect(tools.slice(2)).toMatchObject([
        { toolCallId: "t", title: "Read docs", status: "completed", delegation: { background: true } },
        { toolCallId: "t", delegation: { step: "guide.md" } },
        { toolCallId: "t", status: "failed", delegation: { finished: true, error: "No access" } },
      ]);
      expect(tools[1]).toMatchObject({ delegation: { role: "explore", title: "Read docs" } });
      expect(heard).toEqual([]);
    } finally { await session.close(); }
  });

  it("closes a session nobody used, so the agent does not keep an empty one", async () => {
    const { session } = await open();
    const sent = vi.spyOn(session as unknown as { request(method: string, params: unknown): Promise<unknown> }, "request");
    await session.discard();
    expect(sent.mock.calls.map(([method, params]) => [method, params])).toEqual([["session/close", { sessionId: "s" }]]);
    expect(session.running).toBe(false);
  });

  it("stops a turn the agent began itself, then goes on in the same conversation", async () => {
    const { session, heard } = await open();
    try {
      await session.prompt("report");
      await vi.waitFor(() => expect(heard.length).toBeGreaterThan(1));
      await session.cancel();
      const said = heard.length;
      await new Promise((resolve) => setTimeout(resolve, 60));
      expect(heard).toHaveLength(said);
      await session.prompt("log");
      expect(heard.at(-1)).toContain("session/cancel session/close session/resume session/prompt");
    } finally { await session.close(); }
  });
});
