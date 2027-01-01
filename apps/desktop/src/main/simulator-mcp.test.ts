import { describe, expect, it, vi } from "vitest";

vi.mock("electron", () => ({ app: { getPath: () => "/tmp" }, nativeImage: { createFromBuffer: () => ({ getSize: () => ({ width: 0, height: 0 }) }) } }));

const command = vi.hoisted(() => vi.fn(async (_udid: string, _command: { type: string }): Promise<Record<string, unknown>> => ({})));
const PHONE = vi.hoisted(() => "1F0BAB41-6C6A-48F4-8D60-A0FA315A06B7");
vi.mock("@capsule/simulator", async (original) => ({
  ...await original<typeof import("@capsule/simulator")>(),
  listDevices: async () => [{ udid: PHONE, name: "Phone", state: "Booted" }],
  SimulatorBridge: class { status = () => ({ state: "ready", width: 440, height: 956 }); command = command; },
  listApps: async () => [{ bundleId: "dev.example.app", type: "User" }, { bundleId: "com.apple.Maps", type: "System" }],
}));
vi.mock("./simulator", async (original) => ({
  ...await original<typeof import("./simulator")>(),
  attachedSimulator: (thread: string) => thread === "thread-attached" ? PHONE : undefined,
  touchReady: async () => {},
  touchBridge: () => ({ command }),
}));

import { localTimings } from "@capsule/shared";
import { handleLocalMcpRequest, toolSchema, type LocalMcpOptions, type LocalMcpTurns } from "./local-mcp";
import { SIMULATOR_TOOLS, callSimulatorTool, startSimulatorMcpServer, type SimulatorTarget } from "./simulator-mcp";

const options: LocalMcpOptions<{ id: string }> = {
  name: "test", version: "1",
  tools: [{ name: "echo", description: "Echo.", inputSchema: toolSchema({ text: { type: "string" } }, ["text"]) }],
  call: async (_target, name, args) => ({ ok: true, detail: `${name}:${String(args.text)}` }),
};
const target = { id: "t" };
const request = (method: string, params?: unknown, id: string | number | undefined = 1) => handleLocalMcpRequest(options, target, new Map(), { jsonrpc: "2.0", id, method, params });

describe("local MCP transport", () => {
  it("answers initialize and lists its tools", async () => {
    expect((await request("initialize"))?.result).toMatchObject({ serverInfo: { name: "test" } });
    expect((await request("tools/list"))?.result).toEqual({ tools: options.tools });
  });

  it("never executes a notification, even one naming a tool", async () => {
    expect(await handleLocalMcpRequest(options, target, new Map(), { jsonrpc: "2.0", method: "tools/call", params: { name: "echo", arguments: { text: "x" } } })).toBeUndefined();
  });

  it("rejects unknown tools and unexpected arguments before calling anything", async () => {
    const unknown = (await request("tools/call", { name: "nope", arguments: {} }))?.result as { isError: boolean; content: Array<{ text: string }> };
    expect(unknown.isError).toBe(true);
    const extra = (await request("tools/call", { name: "echo", arguments: { text: "x", other: 1 } }))?.result as { isError: boolean; content: Array<{ text: string }> };
    expect(extra.isError).toBe(true);
    expect(extra.content[0]?.text).toMatch(/Unexpected tool arguments: other\. echo takes text\./);
  });

  it("runs a valid call and reports the tool's detail", async () => {
    const result = (await request("tools/call", { name: "echo", arguments: { text: "hi" } }))?.result as { isError: boolean; content: Array<{ text: string }> };
    expect(result.isError).toBe(false);
    expect(result.content[0]?.text).toBe("echo:hi");
  });

  it("runs calls sent together one after another, and refuses more than it can hold", async () => {
    const order: string[] = [], turns: LocalMcpTurns<{ id: string }> = new Map();
    let release!: () => void;
    const held = new Promise<void>((resolve) => { release = resolve; });
    const slow: typeof options = { ...options, call: async (_target, _name, args) => { order.push(`start ${String(args.text)}`); await held; order.push(`end ${String(args.text)}`); if (args.text === "0") throw new Error("broke"); return { ok: true, detail: "done" }; } };
    const call = (text: string) => handleLocalMcpRequest(slow, target, turns, { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "echo", arguments: { text } } }).then((answer) => (answer?.result as { isError: boolean }).isError);
    const sent = Array.from({ length: 9 }, (_, index) => call(String(index)));
    expect(await sent[8]).toBe(true);
    expect(order).toEqual(["start 0"]);
    release();
    // One that failed does not take the next with it.
    expect(await Promise.all(sent.slice(0, 8))).toEqual([true, ...Array.from({ length: 7 }, () => false)]);
    expect(order).toEqual(Array.from({ length: 8 }, (_, index) => [`start ${index}`, `end ${index}`]).flat());
    expect(turns.size).toBe(0);
  });

  it("does not start a call that waited until its agent was gone", async () => {
    const call = vi.fn(async () => ({ ok: true, detail: "done" }));
    const answer = await handleLocalMcpRequest({ ...options, call }, target, new Map(), { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "echo", arguments: { text: "x" } } }, () => { throw new Error("expired"); });
    expect(answer?.result).toMatchObject({ isError: true });
    expect(call).not.toHaveBeenCalled();
  });
});

describe("simulator tools", () => {
  const thread: SimulatorTarget = { threadId: "thread-none", allowed: () => true };

  it("offers no tool that lists, boots, shuts down, installs or configures a device", () => {
    const names = SIMULATOR_TOOLS.map((tool) => tool.name);
    for (const forbidden of ["list", "boot", "shutdown", "install", "privacy", "location", "appearance", "attach"]) {
      expect(names.some((name) => name.includes(forbidden)), forbidden).toBe(false);
    }
    expect(names).toContain("simulator_screenshot");
    expect(names).toContain("simulator_tap");
  });

  it("refuses when the setting is off, before touching any device", async () => {
    const result = await callSimulatorTool({ threadId: "thread-none", allowed: () => false }, "simulator_status", {});
    expect(result).toMatchObject({ ok: false, detail: expect.stringContaining("turned off") });
  });

  it("refuses a thread with no attached simulator and says what the user must do", async () => {
    const result = await callSimulatorTool(thread, "simulator_status", {});
    expect(result).toMatchObject({ ok: false, detail: expect.stringContaining("Attach") });
  });

  it("types into the system apps an agent can open, as well as the installed ones", async () => {
    const attached: SimulatorTarget = { threadId: "thread-attached", allowed: () => true };
    for (const [name, args] of [["simulator_type", { text: "hi" }], ["simulator_key", { key: "return" }]] as const) {
      command.mockClear();
      expect(await callSimulatorTool(attached, name, args)).toMatchObject({ ok: true });
      expect(command).toHaveBeenCalledWith(PHONE, expect.objectContaining({ candidates: expect.arrayContaining(["dev.example.app", "com.apple.mobilesafari"]) }));
    }
  });

  it("reads the screen as lines that say where to tap, and pinches the app in front", async () => {
    const attached: SimulatorTarget = { threadId: "thread-attached", allowed: () => true };
    command.mockResolvedValueOnce({ elements: [{ role: "button", label: "Save", x: 20, y: 500, width: 400, height: 52 }] });
    expect(await callSimulatorTool(attached, "simulator_read", {})).toEqual({ ok: true, detail: 'button "Save" at 220,526 (400×52)' });
    expect(command).toHaveBeenLastCalledWith(PHONE, expect.objectContaining({ type: "screen", candidates: expect.arrayContaining(["dev.example.app"]) }));
    expect(await callSimulatorTool(attached, "simulator_pinch", { scale: 2 })).toMatchObject({ ok: true });
    expect(command).toHaveBeenLastCalledWith(PHONE, expect.objectContaining({ type: "pinch", scale: 2 }));
    expect(await callSimulatorTool(attached, "simulator_pinch", { scale: 1 })).toMatchObject({ ok: false });
  });

  it("says which device each call uses, a picture included, and asks the person for one when there is none", async () => {
    const used = vi.fn(), wanted = vi.fn();
    for (const name of ["simulator_screenshot", "simulator_read", "simulator_home"]) await callSimulatorTool({ threadId: "thread-attached", allowed: () => true, used, wanted }, name, {}).catch(() => undefined);
    expect(used.mock.calls).toEqual([[PHONE], [PHONE], [PHONE]]);
    expect(wanted).not.toHaveBeenCalled();
    await callSimulatorTool({ threadId: "thread-none", allowed: () => true, used, wanted }, "simulator_read", {});
    expect(wanted).toHaveBeenCalledOnce();
    // Switched off in Settings is an answer already given.
    await callSimulatorTool({ threadId: "thread-none", allowed: () => false, used, wanted }, "simulator_read", {});
    expect(wanted).toHaveBeenCalledOnce();
    expect(used).toHaveBeenCalledTimes(3);
  });

  it("counts a refused tool as failed, and only tools", async () => {
    const totals = () => localTimings.snapshot().totals.find((item) => item.operation === "simulator.tool");
    const server = await startSimulatorMcpServer();
    try {
      const { url, headers } = server.register(thread);
      const post = (method: string, params: unknown) => fetch(url, { method: "POST", headers: { ...headers, "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
      await post("tools/list", {});
      expect(totals()).toBeUndefined();
      await post("tools/call", { name: "simulator_status", arguments: {} });
      expect(totals()).toMatchObject({ count: 1, failures: 1 });
    } finally { await server.close(); }
  });

  it("warns that a tap or a launch is not proof", () => {
    for (const name of ["simulator_tap", "simulator_launch"]) {
      expect(SIMULATOR_TOOLS.find((tool) => tool.name === name)?.description).toMatch(/not proof|screenshot/i);
    }
  });
});
