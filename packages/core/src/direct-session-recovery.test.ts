import { rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { expect, it, vi } from "vitest";
import * as harness from "@capsule/harness";
import { PRESET_HARNESSES } from "@capsule/shared";
import { DirectAcpSession } from "@capsule/acp";
import { OpenClawAdapter } from "@capsule/openclaw";
import { agentDirectory, cleanups, engineIn } from "./test-fixture.js";

/** Finds no CLI but the scripted one, and no Gateway. */
function localDirectory(prefix: string) {
  const directory = agentDirectory(prefix);
  vi.mocked(harness.whichBinary).mockImplementation((names) => names.includes(process.execPath) ? process.execPath : undefined);
  vi.spyOn(OpenClawAdapter.prototype, "connect").mockRejectedValue(new Error("No Gateway in this fixture"));
  return directory;
}

it.each(["grok", "claude", "codex"] as const)("resumes the local %s identity after reopening and changing the default route", async (harnessId) => {
  const directory = localDirectory("capsule direct restore-");
  const agent = path.join(directory, "agent.mjs");
  writeFileSync(agent, `import readline from 'node:readline';
    const send = message => process.stdout.write(JSON.stringify({jsonrpc:'2.0', ...message})+'\\n');
    let resumed = false;
    readline.createInterface({input:process.stdin}).on('line', line => {
      const message = JSON.parse(line);
      if(message.method === 'initialize') send({id:message.id,result:{protocolVersion:1,agentCapabilities:{sessionCapabilities:{resume:{}}}}});
      if(message.method === 'session/new') send({id:message.id,result:{sessionId:'native-fixture'}});
      if(message.method === 'session/resume') {
        if(message.params.sessionId !== 'native-fixture' || message.params.cwd !== ${JSON.stringify(directory)}) throw new Error('Wrong identity');
        resumed = true; send({id:message.id,result:{}});
      }
      if(message.method === 'session/prompt') {
        send({method:'session/update',params:{sessionId:'native-fixture',update:{sessionUpdate:'agent_message_chunk',content:{type:'text',text:resumed?'Resumed answer':'First answer'}}}});
        send({id:message.id,result:{stopReason:'end_turn'}});
      }
    });`);
  const preset = PRESET_HARNESSES.find((item) => item.id === harnessId)!;
  const commandKey = harnessId === "grok" ? "acpxCommand" : "directCommand";
  const originalCommand = preset[commandKey];
  const nativeCommand = preset.nativeCommand;
  cleanups.push(() => { preset[commandKey] = originalCommand; preset.nativeCommand = nativeCommand; });
  preset.nativeCommand = undefined; // Create a session using the previous ACP-only release.
  preset[commandKey] = { command: process.execPath, args: [agent] };
  const gateway = vi.mocked(OpenClawAdapter.prototype.connect);
  const gatewaySession = vi.spyOn(OpenClawAdapter.prototype, "createSession").mockRejectedValue(new Error("No Gateway session in this fixture"));
  const open = () => engineIn(directory, { autoConnect: true });
  let engine = open();
  await engine.start();
  const project = engine.createProject({ name: "Restore fixture", workingDirectory: directory });
  const thread = await engine.createSession({ projectId: project.id, agentId: harnessId, mode: "chat" });
  const initial = await engine.sendMessage({ sessionId: thread.id, agentId: harnessId, content: "First", mode: "chat" });
  const identity = initial.session.directSession;
  expect(identity).toMatchObject({ sessionId: "native-fixture", cwd: directory, harnessId });
  await vi.waitFor(() => expect(engine.getRun(initial.run.id)?.status).toBe("completed"));
  await engine.stop();
  preset.nativeCommand = nativeCommand; // Upgrade transport defaults before restoring the saved identity.
  engine = open();
  await engine.start();
  await engine.updateSettings({ runtimeMode: "openclaw" }); // Existing direct threads must not be rerouted.
  const recovered = engine.listSessions().find((item) => item.id === thread.id)!;
  expect(recovered.openclawSessionKey).toBeFalsy();
  expect(recovered.directSession).toEqual(identity);
  const next = await engine.sendMessage({ sessionId: recovered.id, agentId: harnessId, content: "Continue", mode: "chat" });
  await vi.waitFor(() => expect(engine.getRun(next.run.id)?.status).toBe("completed"));
  const answers = engine.listMessages(recovered.id).filter((message) => message.role === "assistant").map((message) => message.content);
  expect(answers).toEqual(["First answer", "Resumed answer"]);
  expect(engine.listSessions().find((item) => item.id === recovered.id)?.openclawSessionKey).toMatch(new RegExp(`^direct:acp:${harnessId}:`));
  expect(gateway).not.toHaveBeenCalled();
  expect(gatewaySession).not.toHaveBeenCalled();
});

it("keeps the saved agent session when resuming it is slow, and resumes the same one on the next send", async () => {
  const directory = localDirectory("capsule-slow-resume-");
  const agent = path.join(directory, "agent.mjs");
  const slow = path.join(directory, "slow");
  writeFileSync(agent, `import readline from 'node:readline'; import { existsSync } from 'node:fs';
    const send = message => process.stdout.write(JSON.stringify({jsonrpc:'2.0', ...message})+'\\n');
    let id = 'fresh-' + process.pid;
    readline.createInterface({input:process.stdin}).on('line', line => {
      const message = JSON.parse(line);
      if(message.method === 'initialize') send({id:message.id,result:{protocolVersion:1,agentCapabilities:{loadSession:true}}});
      if(message.method === 'session/new') send({id:message.id,result:{sessionId:id}});
      if(message.method === 'session/load' && !existsSync(${JSON.stringify(slow)})) { id = message.params.sessionId; send({id:message.id,result:{}}); }
      if(message.method === 'session/prompt') {
        send({method:'session/update',params:{sessionId:id,update:{sessionUpdate:'agent_message_chunk',content:{type:'text',text:'Answer'}}}});
        send({id:message.id,result:{stopReason:'end_turn'}});
      }
    });`);
  const preset = PRESET_HARNESSES.find((item) => item.id === "grok")!;
  const original = preset.acpxCommand;
  cleanups.push(() => { preset.acpxCommand = original; });
  preset.acpxCommand = { command: process.execPath, args: [agent] };
  // The real three-minute wait, shortened.
  const target = DirectAcpSession.prototype as unknown as { request(method: string, params: unknown, options?: { timeoutMs?: number }): Promise<unknown> };
  const request = target.request;
  vi.spyOn(target, "request").mockImplementation(function (this: unknown, method, params, options) {
    return request.call(this, method, params, method === "session/load" ? { timeoutMs: 300 } : options);
  });
  const open = () => engineIn(directory, { autoConnect: true });
  let engine = open();
  await engine.start();
  const project = engine.createProject({ name: "Slow resume", workingDirectory: directory });
  const thread = await engine.createSession({ projectId: project.id, agentId: "grok", mode: "chat" });
  const send = (content: string) => engine.sendMessage({ sessionId: thread.id, agentId: "grok", content, mode: "chat" });
  const first = await send("First");
  const identity = first.session.directSession!;
  await vi.waitFor(() => expect(engine.getRun(first.run.id)?.status).toBe("completed"));
  await engine.stop();
  engine = open();
  await engine.start();
  writeFileSync(slow, "");
  await expect(send("Continue")).rejects.toThrow("Your saved agent session is kept");
  const saved = () => engine.listSessions().find((item) => item.id === thread.id)?.directSession?.sessionId;
  expect(saved()).toBe(identity.sessionId);
  rmSync(slow);
  const next = await send("Continue");
  expect(next.session.directSession?.sessionId).toBe(identity.sessionId);
  await vi.waitFor(() => expect(engine.getRun(next.run.id)?.status).toBe("completed"));
});

it("refuses a file an agent on this computer cannot take before anything is on record, whoever sent it", async () => {
  const directory = localDirectory("capsule-direct-size-");
  const engine = engineIn(directory, { autoConnect: true });
  await engine.start();
  await engine.updateSettings({ runtimeMode: "direct" });
  const project = engine.createProject({ name: "Size fixture", workingDirectory: directory });
  const thread = await engine.createSession({ projectId: project.id, agentId: "grok", mode: "chat" });
  const log = path.join(directory, "server.log");
  writeFileSync(log, "x".repeat(2.5 * 1024 * 1024));
  await expect(engine.sendMessage({ sessionId: thread.id, agentId: "grok", content: "Read this", mode: "chat", attachments: [{ name: "server.log", path: log, size: 2.5 * 1024 * 1024, mimeType: "text/plain" }] }))
    .rejects.toThrow("server.log is 2.5 MB. This agent takes files up to 2 MB.");
  expect(engine.listMessages(thread.id)).toEqual([]);
  expect(engine.repos.listRuns(thread.id)).toEqual([]);
});
