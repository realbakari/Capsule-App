import { afterEach, describe, expect, it, vi } from "vitest";
import { DirectAcpSession } from "./session.js";
import { AgentAuthRequiredError } from "./errors.js";
import { PRESET_HARNESSES, readAgentCapabilities, type DirectSessionIdentity } from "@capsule/shared";
import path from "node:path";

import {
  DirectAcpHost,
  directSessionKey,
  isDirectSessionKey,
  supportsDirectMode,
} from "./host.js";

afterEach(() => vi.restoreAllMocks());

const MODEL_OPTION = { id: "provider-model", category: "model", name: "Model", type: "select", currentValue: "default", options: [{ value: "default" }, { value: "reported-model" }] };

/** An ACP session that starts and closes at once and reports `options`. */
function stubSession(options: unknown[] = [], setConfig: DirectAcpSession["setConfig"] = async () => {}) {
  vi.spyOn(DirectAcpSession.prototype, "reportedCapabilities", "get").mockReturnValue(readAgentCapabilities({}, options));
  return {
    start: vi.spyOn(DirectAcpSession.prototype, "start").mockResolvedValue("fixture"),
    configure: vi.spyOn(DirectAcpSession.prototype, "setConfig").mockImplementation(setConfig),
    close: vi.spyOn(DirectAcpSession.prototype, "close").mockResolvedValue(),
  };
}

describe("which harnesses direct mode can drive", () => {
  it("is the ones that speak ACP on their own", () => {
    // The preset's own ACP command is the fact; a list written here would
    // drift the moment a harness gains or loses one.
    expect(supportsDirectMode("grok")).toBe(true);
    expect(supportsDirectMode("gemini-flash")).toBe(true);
  });

  it("includes user-installed local adapters without changing Gateway commands", () => {
    for (const id of ["claude", "codex"] as const) {
      expect(supportsDirectMode(id)).toBe(true);
      const preset = PRESET_HARNESSES.find((item) => item.id === id)!;
      expect(preset.directCommand).toBeDefined();
      expect(preset.acpxCommand).toBeUndefined();
    }
  });
});

describe("session keys", () => {
  it("rejects resume identities for another folder, harness, launch command or invalid native ID before spawning", async () => {
    const host = new DirectAcpHost();
    const cwd = path.resolve(".");
    const identity: DirectSessionIdentity = { sessionId: "saved", cwd, harnessId: "grok", launchSignature: JSON.stringify(PRESET_HARNESSES.find((item) => item.id === "grok")!.acpxCommand) };
    const start = vi.spyOn(DirectAcpSession.prototype, "start");
    const offer = vi.fn(() => ({ servers: [], dispose: () => {} }));
    host.offerMcpServers(offer);
    try {
      for (const patch of [{ cwd: path.join(cwd, "another") }, { harnessId: "gemini-flash" }, { launchSignature: "different" }, { sessionId: "" }]) {
        await expect(host.spawnAcpSession({ harnessId: "grok", cwd, resume: { ...identity, ...patch } })).rejects.toThrow(/saved agent session/i);
      }
      expect(start).not.toHaveBeenCalled(); expect(offer).not.toHaveBeenCalled();
    } finally { start.mockRestore(); }
  });
  it("cannot be mistaken for a Gateway session", () => {
    // A thread keeps the route it started on, and the key is what says which.
    const key = directSessionKey("grok", "abc");
    expect(isDirectSessionKey(key)).toBe(true);
    expect(isDirectSessionKey("agent:main:acp:grok:1")).toBe(false);
    expect(isDirectSessionKey(undefined)).toBe(false);
  });
});

it.each(PRESET_HARNESSES.filter((preset) => !preset.nativeCommand && (preset.directCommand || preset.acpxCommand)).map((preset) => preset.id))(
  "discovers %s through its reported options without a prompt or MCP access", async (harnessId) => {
    const { start, configure, close } = stubSession([MODEL_OPTION]);
    const prompt = vi.spyOn(DirectAcpSession.prototype, "prompt");
    const offer = vi.fn(() => ({ servers: [], dispose: () => {} }));
    const host = new DirectAcpHost(); host.offerMcpServers(offer);
    try {
      const result = await host.discover(harnessId, process.cwd(), "reported-model");
      expect(result.reported?.configOptions[0]?.id).toBe("provider-model");
      expect(configure).toHaveBeenCalledWith("provider-model", "reported-model");
      expect(start).toHaveBeenCalledOnce(); expect(close).toHaveBeenCalledOnce();
      expect(prompt).not.toHaveBeenCalled(); expect(offer).not.toHaveBeenCalled();
    } finally { await host.closeAll(); }
  },
);

describe("spawning an agent that has no ACP mode", () => {
  it("discovers a saved ACP conversation through its original adapter", async () => {
    const start = vi.spyOn(DirectAcpSession.prototype, "start").mockResolvedValue("probe");
    const close = vi.spyOn(DirectAcpSession.prototype, "close").mockResolvedValue();
    const native = vi.fn();
    const executable = vi.fn((command: string) => command);
    const host = new DirectAcpHost(native, executable);
    try {
      await host.discover("codex", process.cwd(), undefined, true);
      expect(executable).toHaveBeenCalledWith("codex-acp", "codex");
      expect(native).not.toHaveBeenCalled();
      expect(start).toHaveBeenCalledOnce();
      expect(close).toHaveBeenCalledOnce();
    } finally { await host.closeAll(); }
  });
  it("says so instead of starting something that cannot answer", async () => {
    const host = new DirectAcpHost();
    await expect(host.spawnAcpSession({ harnessId: "droid" })).rejects.toThrow(
      /no ACP mode of its own/,
    );
  });
});

it.each(["claude", "codex"] as const)("keeps an existing %s ACP thread on its adapter and sets its model", async (harnessId) => {
  const { start, configure } = stubSession([MODEL_OPTION]);
  const host = new DirectAcpHost();
  try {
    const result = await host.spawnAcpSession({ harnessId, sessionKey: `direct:acp:${harnessId}:old`, model: "reported-model", cwd: process.cwd() });
    expect(result.command).toBe(harnessId === "claude" ? "claude-agent-acp" : "codex-acp");
    expect(result.sessionKey).toMatch(new RegExp(`^direct:acp:${harnessId}:`));
    expect(configure).toHaveBeenCalledWith("provider-model", "reported-model");
    expect(start).toHaveBeenCalledOnce();
  } finally { await host.closeAll(); }
});

it("closes an adapter without a reported model control instead of silently ignoring a requested model", async () => {
  const { configure, close } = stubSession();
  const host = new DirectAcpHost();
  try {
    await expect(host.spawnAcpSession({ harnessId: "claude", sessionKey: "direct:acp:claude:old", model: "requested-model" })).rejects.toThrow("does not report a mutable model option");
    expect(configure).not.toHaveBeenCalled();
    expect(close).toHaveBeenCalledOnce();
  } finally { await host.closeAll(); }
});

it("closes a failed handshake without retaining the session or sending a turn", async () => {
  const start = vi.spyOn(DirectAcpSession.prototype, "start").mockRejectedValue(new Error("Unsupported ACP protocol version"));
  const close = vi.spyOn(DirectAcpSession.prototype, "close").mockResolvedValue();
  const prompt = vi.spyOn(DirectAcpSession.prototype, "prompt");
  const host = new DirectAcpHost();
  const dispose = vi.fn();
  const offer = vi.fn(() => ({ servers: [], dispose }));
  host.offerMcpServers(offer);
  try {
    await expect(host.spawnAcpSession({ harnessId: "grok", threadId: "thread-a" })).rejects.toThrow("Unsupported ACP protocol version");
    expect(offer).toHaveBeenCalledWith(expect.objectContaining({ threadId: "thread-a" }));
    expect(dispose).toHaveBeenCalledOnce();
    expect(close).toHaveBeenCalledOnce();
    expect(prompt).not.toHaveBeenCalled();
    await host.closeAll();
    expect(close).toHaveBeenCalledOnce();
  } finally { start.mockRestore(); close.mockRestore(); prompt.mockRestore(); }
});

it("owns initializing sessions during shutdown and refuses a late handshake or new spawn", async () => {
  let initialized!: (id: string) => void;
  const start = vi.spyOn(DirectAcpSession.prototype, "start").mockImplementation(() => new Promise((resolve) => { initialized = resolve; }));
  const close = vi.spyOn(DirectAcpSession.prototype, "close").mockResolvedValue();
  const prompt = vi.spyOn(DirectAcpSession.prototype, "prompt");
  const dispose = vi.fn();
  const host = new DirectAcpHost();
  host.offerMcpServers(() => ({ servers: [], dispose }));
  try {
    const spawning = host.spawnAcpSession({ harnessId: "grok" });
    const rejected = expect(spawning).rejects.toThrow("shutting down");
    const stopping = host.closeAll();
    expect(host.closeAll()).toBe(stopping);
    await stopping;
    initialized("late-session"); await rejected;
    expect(close).toHaveBeenCalledOnce();
    expect(dispose).toHaveBeenCalledOnce();
    expect(prompt).not.toHaveBeenCalled();
    await expect(host.spawnAcpSession({ harnessId: "grok" })).rejects.toThrow("shutting down");
    expect(start).toHaveBeenCalledOnce();
  } finally { start.mockRestore(); close.mockRestore(); prompt.mockRestore(); }
});

describe("options in direct mode", () => {
  it("refuses options for a process that is no longer running", async () => {
    // Accepting the change and doing nothing is the failure mode worth avoiding:
    // the picker would move and the agent would keep the old value.
    const host = new DirectAcpHost();
    await expect(host.setAcpOption("direct:acp:grok:1", "model", "x")).rejects.toThrow(
      /start it again/i,
    );
    await expect(host.setAcpOption("direct:acp:grok:1", "permissions", "y")).rejects.toThrow(
      /no longer running/,
    );
  });
});

describe("status for a session that is not running", () => {
  it("reports closed rather than inventing a live one", async () => {
    const host = new DirectAcpHost();
    const status = await host.statusAcp("direct:acp:grok:missing");
    expect(status.parsed.state).toBe("closed");
  });
});

describe("the models a direct session offers", () => {
  it("hands over what the agent named when the session opened", async () => {
    /*
     * `session/new` answers with them — grok replies with grok-4.6 and
     * grok-4.5 and says which is current — and this used to read the session
     * id out of that reply and drop the rest, leaving the composer's picker
     * with nothing while the answer sat in the response.
     */
    const host = new DirectAcpHost();
    const sessions = (host as unknown as { sessions: Map<string, unknown> }).sessions;
    sessions.set("direct:acp:grok:1", {
      running: true,
      models: {
        currentModelId: "grok-4.6",
        availableModels: [
          { modelId: "grok-4.6", name: "Grok 4.6" },
          { modelId: "grok-4.5", name: "Grok 4.5" },
        ],
      },
    });

    const status = await host.statusAcp("direct:acp:grok:1");
    expect(status.parsed.models?.availableModels.map((m) => m.modelId)).toEqual([
      "grok-4.6",
      "grok-4.5",
    ]);
    expect(status.parsed.model).toBe("grok-4.6");
  });

  it("says nothing about models when the agent named none", async () => {
    const host = new DirectAcpHost();
    const status = await host.statusAcp("direct:acp:grok:missing");
    expect(status.parsed.models).toBeUndefined();
  });
});

it("resumes past a saved setting the agent no longer accepts and forgets it", async () => {
  // A CLI upgrade that drops a saved model used to fail every resume of the thread.
  const { configure, close } = stubSession([], async (id) => {
    if (id === "model") throw new Error("Choose a value reported by this agent.");
  });
  const host = new DirectAcpHost();
  const cwd = path.resolve(".");
  const resume: DirectSessionIdentity = {
    sessionId: "saved", cwd, harnessId: "grok",
    launchSignature: JSON.stringify(PRESET_HARNESSES.find((item) => item.id === "grok")!.acpxCommand),
    configuration: { model: "removed-model", effort: "high" },
  };
  try {
    const result = await host.spawnAcpSession({ harnessId: "grok", cwd, resume });
    expect(configure).toHaveBeenCalledWith("model", "removed-model");
    expect(configure).toHaveBeenCalledWith("effort", "high");
    expect(close).not.toHaveBeenCalled();
    expect(result.directSession?.configuration).toEqual({ effort: "high" });
  } finally { await host.closeAll(); }
});

it("reports a sign-in that is needed to restore a saved model, instead of dropping the model", async () => {
  const { close } = stubSession([MODEL_OPTION], async () => { throw new AgentAuthRequiredError("Grok Build"); });
  const host = new DirectAcpHost();
  const cwd = path.resolve(".");
  const resume: DirectSessionIdentity = {
    sessionId: "saved", cwd, harnessId: "grok",
    launchSignature: JSON.stringify(PRESET_HARNESSES.find((item) => item.id === "grok")!.acpxCommand),
    configuration: { "provider-model": "reported-model" },
  };
  try {
    await expect(host.spawnAcpSession({ harnessId: "grok", cwd, resume })).rejects.toBeInstanceOf(AgentAuthRequiredError);
    expect(close).toHaveBeenCalledOnce();
  } finally { await host.closeAll(); }
});

it("puts saved controls on a fresh session model first and drops what it rejects", async () => {
  const order: string[] = [];
  stubSession([MODEL_OPTION], async (id) => {
    order.push(id);
    if (id === "mode") throw new Error("no longer reported");
  });
  const host = new DirectAcpHost();
  try {
    const { sessionKey } = await host.spawnAcpSession({ harnessId: "grok", cwd: path.resolve(".") });
    order.length = 0;
    const kept = await host.reapplyConfiguration(sessionKey, { effort: "high", mode: "plan", "provider-model": "reported-model" });
    expect(order[0]).toBe("provider-model");
    expect(kept).toEqual({ "provider-model": "reported-model", effort: "high" });
  } finally { await host.closeAll(); }
});

it("offers MCP servers to a native session too, and releases them when it closes", async () => {
  const servers = [{ name: "docs", command: "docs-mcp", args: [], env: [] }];
  const dispose = vi.fn();
  const offer = vi.fn(() => ({ servers, dispose }));
  const session = { on: () => () => {}, busy: false, running: true, sessionId: "native", models: { availableModels: [] }, reportedCapabilities: undefined,
    reportedContext: undefined, reportedCommands: undefined, start: vi.fn(async () => "native"), prompt: vi.fn(), cancel: vi.fn(), close: vi.fn(async () => {}), setConfig: vi.fn() };
  const native = vi.fn(() => session);
  const host = new DirectAcpHost(native as never);
  host.offerMcpServers(offer);
  try {
    const spawned = await host.spawnAcpSession({ harnessId: "claude", threadId: "t", cwd: process.cwd() });
    expect(native).toHaveBeenCalledWith(expect.objectContaining({ protocol: "claude", mcpServers: servers }));
    await host.closeAcp(spawned.sessionKey);
    expect(dispose).toHaveBeenCalledOnce();
  } finally { await host.closeAll(); }
});

it("tells an agent which conversation it is in, and leaves the rest of its environment alone", async () => {
  const native = vi.fn((_options: { env?: NodeJS.ProcessEnv }) => ({ sessionId: "s", running: true, on: () => () => undefined, start: async () => "s", close: async () => undefined }));
  const host = new DirectAcpHost(native as never, undefined, () => ({ args: [], env: { OWN: "1" } }));
  try {
    await host.spawnAcpSession({ harnessId: "claude", threadId: "thread-a", cwd: process.cwd() });
    expect(native.mock.calls[0]![0].env).toMatchObject({ CAPSULE_THREAD: "thread-a", OWN: "1", PATH: process.env.PATH });
  } finally { await host.closeAll(); }
});

it("reports the id a session has now, not the one it started with", async () => {
  const agent = { sessionId: "before", running: true, on: () => () => undefined, start: async () => "before", close: async () => undefined };
  const host = new DirectAcpHost(() => agent as never);
  const { sessionKey } = await host.spawnAcpSession({ harnessId: "claude", cwd: process.cwd() });
  agent.sessionId = "after";
  expect(host.sessionId(sessionKey)).toBe("after");
  expect(host.sessionId("direct:claude:unknown")).toBeUndefined();
  await host.closeAll();
});

describe("signing an agent in through the host", () => {
  const report = {
    logout: true,
    methods: [
      { type: "agent" as const, id: "oauth", name: "Browser" },
      { type: "terminal" as const, id: "tui", name: "Terminal", args: ["--login"], env: { LOGIN_MODE: "tui" } },
    ],
  };
  function fakeHandshake() {
    const handshake = vi.spyOn(DirectAcpSession.prototype, "handshake").mockImplementation(async function (this: DirectAcpSession) {
      (this as unknown as { authReport: typeof report }).authReport = report;
      return report;
    });
    const close = vi.spyOn(DirectAcpSession.prototype, "close").mockResolvedValue();
    return { handshake, close };
  }

  it("relaunches the resolved agent program with the method's args for terminal sign-in", async () => {
    const { close } = fakeHandshake();
    const host = new DirectAcpHost(undefined, (command) => `/opt/agents/${command}`);
    const gemini = PRESET_HARNESSES.find((item) => item.id === "gemini")!;
    const launch = gemini.directCommand ?? gemini.acpxCommand!;
    expect(await host.signInOptions("gemini")).toEqual({
      canSignOut: true,
      methods: [
        { kind: "agent", id: "oauth", name: "Browser" },
        { kind: "terminal", id: "tui", name: "Terminal", argv: [`/opt/agents/${launch.command}`, ...(launch.args ?? []), "--login"], env: { LOGIN_MODE: "tui" } },
      ],
    });
    expect(close).toHaveBeenCalled();
  });

  it("never offers terminal sign-in through a Windows script shim", async () => {
    fakeHandshake();
    const host = new DirectAcpHost(undefined, (command) => `C:\\agents\\${command}.cmd`);
    expect((await host.signInOptions("gemini")).methods.map((method) => method.kind)).toEqual(["agent"]);
  });

  it("gives a native preset no ACP handshake, and refuses authenticate for it", async () => {
    const { handshake } = fakeHandshake();
    const host = new DirectAcpHost();
    expect(await host.signInOptions("claude")).toEqual({ methods: [], canSignOut: false });
    await expect(host.authenticate("claude", "oauth")).rejects.toThrow("its own login command");
    expect(handshake).not.toHaveBeenCalled();
  });

  it("starts nothing for a sign-in cancelled while the one before it was still ending", async () => {
    const { handshake } = fakeHandshake();
    let ended!: () => void;
    const ending = new Promise<void>((resolve) => { ended = resolve; });
    const waiting = new Map<unknown, (error: Error) => void>();
    vi.spyOn(DirectAcpSession.prototype, "authenticate").mockImplementation(function (this: DirectAcpSession) {
      return new Promise<void>((_resolve, reject) => { waiting.set(this, reject); });
    });
    vi.spyOn(DirectAcpSession.prototype, "close").mockImplementation(async function (this: DirectAcpSession) {
      const end = waiting.get(this);
      if (end) { await ending; end(new Error("closed")); }
    });
    const host = new DirectAcpHost();
    const first = expect(host.authenticate("gemini", "oauth")).rejects.toThrow("cancelled");
    await vi.waitFor(() => expect(waiting.size).toBe(1));
    const second = expect(host.authenticate("gemini", "oauth")).rejects.toThrow("cancelled");
    await host.cancelSignIn("gemini");
    let quit = false;
    const closing = host.closeAll().then(() => { quit = true; });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(quit).toBe(false);
    ended();
    await Promise.all([first, second, closing]);
    expect(handshake).toHaveBeenCalledTimes(1);
  });

  it("ends a sign-in that was cancelled or asked for again, and never counts one against quick checks", async () => {
    fakeHandshake();
    const waiting = new Map<unknown, (error: Error) => void>();
    vi.spyOn(DirectAcpSession.prototype, "authenticate").mockImplementation(function (this: DirectAcpSession) {
      return new Promise<void>((_resolve, reject) => { waiting.set(this, reject); });
    });
    const close = vi.spyOn(DirectAcpSession.prototype, "close").mockImplementation(async function (this: DirectAcpSession) { waiting.get(this)?.(new Error("closed")); });
    const host = new DirectAcpHost(undefined, (command) => `/opt/agents/${command}`);
    const first = expect(host.authenticate("gemini", "oauth")).rejects.toThrow("Sign-in was cancelled.");
    await vi.waitFor(() => expect(waiting.size).toBe(1));
    const others = PRESET_HARNESSES.filter((item) => item.id !== "gemini" && !item.nativeCommand && (item.directCommand ?? item.acpxCommand)).slice(0, 4);
    const pending = others.map((item) => expect(host.authenticate(item.id, "oauth")).rejects.toThrow("cancelled"));
    await vi.waitFor(() => expect(waiting.size).toBe(1 + others.length));
    expect((await host.signInOptions("gemini")).methods.length).toBeGreaterThan(0);

    const second = expect(host.authenticate("gemini", "oauth")).rejects.toThrow("Sign-in was cancelled.");
    await first;
    await vi.waitFor(() => expect(waiting.size).toBe(2 + others.length));
    await host.cancelSignIn("gemini");
    await second;
    await host.closeAll();
    await Promise.all(pending);
    expect(close).toHaveBeenCalled();
  });

  it("authenticates and signs out on a fresh process each time, closing it after", async () => {
    const { close } = fakeHandshake();
    const authenticate = vi.spyOn(DirectAcpSession.prototype, "authenticate").mockResolvedValue();
    const logout = vi.spyOn(DirectAcpSession.prototype, "logout").mockResolvedValue();
    const host = new DirectAcpHost();
    await host.authenticate("gemini", "oauth");
    await host.logout("gemini");
    expect(authenticate).toHaveBeenCalledWith("oauth");
    expect(logout).toHaveBeenCalledTimes(1);
    expect(close).toHaveBeenCalledTimes(2);
  });
});

it("believes an agent that lists its background work over a call that never said it ended", () => {
  const host = new DirectAcpHost();
  const internal = host as unknown as {
    sessions: Map<string, { busy: boolean; backgroundTasks: number; listsBackground?: boolean }>;
    trackCall(key: string, tool: { title: string; toolCallId: string; status: string }): void;
  };
  const session: { busy: boolean; backgroundTasks: number; listsBackground?: boolean } = { busy: false, backgroundTasks: 1 };
  internal.sessions.set("key", session);
  internal.trackCall("key", { title: "pnpm dev", toolCallId: "1", status: "in_progress" });
  expect(host.working("key")).toBe(true);
  session.backgroundTasks = 0;
  expect(host.working("key")).toBe(false);
  // While its list has not been read, or cannot be, an open call still counts.
  session.listsBackground = false;
  expect(host.working("key")).toBe(true);
  internal.trackCall("key", { title: "pnpm dev", toolCallId: "1", status: "completed" });
  expect(host.working("key")).toBe(false);
});

it("counts a turn, an unfinished call and background tasks as work, and nothing else", () => {
  const host = new DirectAcpHost();
  const internal = host as unknown as {
    sessions: Map<string, { busy: boolean; backgroundTasks?: number }>;
    trackCall(key: string, tool: { title: string; toolCallId?: string; status?: string; delegation?: { background?: boolean } }): void;
  };
  const session: { busy: boolean; backgroundTasks?: number } = { busy: true };
  internal.sessions.set("key", session);
  expect(host.working("key")).toBe(true);
  session.busy = false;
  expect(host.working("key")).toBe(false);
  internal.trackCall("key", { title: "Watch", toolCallId: "1", status: "in_progress" });
  expect(host.working("key")).toBe(true);
  internal.trackCall("key", { title: "Watch", toolCallId: "1", status: "completed" });
  expect(host.working("key")).toBe(false);
  // An agent that lists its background tasks is believed when the list empties.
  session.backgroundTasks = 1;
  internal.trackCall("key", { title: "Delegate", toolCallId: "2", status: "completed", delegation: { background: true } });
  expect(host.working("key")).toBe(true);
  session.backgroundTasks = 0;
  expect(host.working("key")).toBe(false);
  // One that does not is never cut off.
  delete session.backgroundTasks;
  internal.trackCall("key", { title: "Delegate", toolCallId: "3", status: "completed", delegation: { background: true } });
  expect(host.working("key")).toBe(true);
  expect(host.working("unknown")).toBe(false);
  // Only its own report says a delegated task is over, and Stop ends whatever was open.
  const handlers = new Map<string, (payload: unknown) => void>();
  const wired = { busy: false, on: (event: string, handler: (payload: unknown) => void) => { handlers.set(event, handler); return () => undefined; }, cancel: async () => undefined };
  internal.sessions.set("key", wired);
  (host as unknown as { wire(key: string, session: unknown): void }).wire("key", wired);
  handlers.get("wake")!({ finished: Promise.resolve({}) });
  expect(host.working("key")).toBe(false);
  internal.trackCall("key", { title: "Watch", toolCallId: "4", status: "in_progress" });
  void host.cancelAcp("key");
  expect(host.working("key")).toBe(false);
});

it("never sends an agent half an emoji, which a strict one drops together with the message", async () => {
  stubSession();
  vi.spyOn(DirectAcpSession.prototype, "busy", "get").mockReturnValue(false);
  const prompt = vi.spyOn(DirectAcpSession.prototype, "prompt").mockResolvedValue({});
  const host = new DirectAcpHost();
  const { sessionKey } = await host.spawnAcpSession({ harnessId: "grok", cwd: path.resolve(".") });
  const cut = "Done \u{1F680}\u{1F680}".slice(0, -1);
  await host.send(sessionKey, cut);
  await host.send(sessionKey, [{ type: "text", text: cut }, { type: "image", mimeType: "image/png", data: "aW1n" }]);
  expect(prompt.mock.calls.map(([input]) => input)).toEqual(["Done \u{1F680}\uFFFD", [{ type: "text", text: "Done \u{1F680}\uFFFD" }, { type: "image", mimeType: "image/png", data: "aW1n" }]]);
  await host.closeAll();
});
