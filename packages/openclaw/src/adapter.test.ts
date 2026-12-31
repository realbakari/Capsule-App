import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { OpenClawAdapter } from "./adapter.js";

// Never discover or modify the developer's live Gateway during ordinary tests.
// This opt-in check requires a disposable Gateway with acpx configured.
describe.skipIf(!process.env.CAPSULE_TEST_GATEWAY_URL)("OpenClawAdapter live connect", () => {
  it("presents a device identity to the explicit test Gateway", { timeout: 30_000 }, async () => {
    const identityDir = mkdtempSync(path.join(tmpdir(), "capsule-gw-"));
    const adapter = new OpenClawAdapter({
      gatewayUrl: process.env.CAPSULE_TEST_GATEWAY_URL,
      token: process.env.CAPSULE_TEST_GATEWAY_TOKEN ?? "",
      identityDir,
      clientVersion: "0.1.0-test",
    });
    let deadline: ReturnType<typeof setTimeout> | undefined;
    try {
      const check = async () => {
        await adapter.connect();
        const status = await adapter.getStatus();
        expect(status.state).toBe("connected");
        expect(status.error).toBeUndefined();
        expect(await adapter.hasAcpxPlugin()).toBe(true);
        const key = await adapter.ensureOperatorSession({
          requestedAgentId: "general",
          label: `capsule-agent-map-${Date.now()}`,
        });
        expect(key.startsWith("agent:main:") || key === "main").toBe(true);
      };
      await Promise.race([check(), new Promise<never>((_resolve, reject) => {
        deadline = setTimeout(() => reject(new Error("Test Gateway did not respond within 20 seconds")), 20_000);
      })]);
    } finally {
      clearTimeout(deadline);
      await adapter.disconnect();
      rmSync(identityDir, { recursive: true, force: true });
    }
  });
});

describe("OpenClawAdapter ACP lifecycle", () => {
  it("rejects oversized control replies and removes their listener", async () => {
    const adapter = new OpenClawAdapter();
    const emitter = (adapter as unknown as { emitter: import("node:events").EventEmitter }).emitter;
    const reply = adapter.waitForReply("control", 1000);
    const rejected = expect(reply).rejects.toThrow("reply limit");
    emitter.emit("acp-reply", { sessionKey: "other", text: "ignored", done: true });
    emitter.emit("acp-reply", { sessionKey: "control", text: "x".repeat(1024 * 1024 + 1) });
    await rejected;
    expect(emitter.listenerCount("acp-reply")).toBe(0);
    const retry = adapter.waitForReply("control", 1000);
    emitter.emit("acp-reply", { sessionKey: "control", text: "Ready", done: true });
    expect(await retry).toBe("Ready");
  });
  function replyToControl(adapter: OpenClawAdapter, text: string) {
    const emitter = (adapter as unknown as { emitter: { emit: (...args: unknown[]) => boolean } }).emitter;
    return vi.spyOn(adapter, "sendSlash").mockImplementation(async (sessionKey) => {
      emitter.emit("acp-reply", { sessionKey, text, done: true });
    });
  }

  it("registers Grok's native ACP command with acpx", async () => {
    const adapter = new OpenClawAdapter();
    const request = vi
      .fn()
      .mockResolvedValueOnce({
        parsed: { plugins: { entries: { acpx: { enabled: true, config: {} } } } },
      })
      .mockResolvedValueOnce({});
    (adapter as unknown as { client: { request: typeof request } }).client = { request };

    await expect(
      adapter.ensureAcpxAgentCommand("grok", { command: "grok", args: ["agent", "stdio"] }),
    ).resolves.toEqual({ already: false, applied: true });
    // The Gateway takes the patch as a JSON5 document under `raw`. Passing the
    // object itself came back as "must have required property 'raw'".
    expect(request).toHaveBeenNthCalledWith(2, "config.patch", {
      raw: JSON.stringify({
        plugins: {
          entries: {
            acpx: {
              enabled: true,
              config: { agents: { grok: { command: "grok", args: ["agent", "stdio"] } } },
            },
          },
        },
      }),
    });
  });

  it("quotes the config hash back so the Gateway accepts the write", async () => {
    // The Gateway writes optimistically: no hash, no write.
    const adapter = new OpenClawAdapter();
    const request = vi
      .fn()
      .mockResolvedValueOnce({
        hash: "sha256:abc123",
        parsed: { plugins: { entries: { acpx: { enabled: true, config: {} } } } },
      })
      .mockResolvedValueOnce({});
    (adapter as unknown as { client: { request: typeof request } }).client = { request };

    await expect(
      adapter.ensureAcpxAgentCommand("grok", { command: "grok", args: ["agent", "stdio"] }),
    ).resolves.toEqual({ already: false, applied: true });
    const [, params] = request.mock.calls[1] ?? [];
    expect((params as { baseHash?: string }).baseHash).toBe("sha256:abc123");
  });

  it("keeps an existing Grok ACP command without rewriting Gateway config", async () => {
    const adapter = new OpenClawAdapter();
    const request = vi.fn().mockResolvedValue({
      parsed: {
        plugins: {
          entries: {
            acpx: {
              enabled: true,
              config: { agents: { grok: { command: "grok", args: ["agent", "stdio"] } } },
            },
          },
        },
      },
    });
    (adapter as unknown as { client: { request: typeof request } }).client = { request };

    await expect(
      adapter.ensureAcpxAgentCommand("grok", { command: "grok", args: ["agent", "stdio"] }),
    ).resolves.toEqual({ already: true, applied: false });
    expect(request).toHaveBeenCalledTimes(1);
  });

  it("subscribes for a control reply before sending a fast slash command", async () => {
    const adapter = new OpenClawAdapter();
    const send = replyToControl(adapter, "ACP session closed");

    await expect(adapter.closeAcp("agent:main:acp:closed")).resolves.toBeUndefined();
    expect(send).toHaveBeenCalledWith("agent:main:acp:closed", "/acp close");
  });

  it("spawns an unbound ACP session and returns the acpx session key", async () => {
    const adapter = new OpenClawAdapter();
    const send = replyToControl(
      adapter,
      "✅ Spawned ACP session agent:claude:acp:abc-def (persistent, backend acpx). Session is unbound.",
    );
    (adapter as unknown as { createGatewaySession: () => Promise<string> }).createGatewaySession = async () =>
      "agent:main:dashboard:parent";
    (adapter as unknown as { subscribeSession: () => Promise<void> }).subscribeSession = async () => undefined;

    const spawned = await adapter.spawnAcpSession({ harnessId: "claude", title: "Work" });
    expect(spawned.sessionKey).toBe("agent:claude:acp:abc-def");
    expect(send).toHaveBeenCalledWith(
      "agent:main:dashboard:parent",
      "/acp spawn claude --bind off --mode persistent --label Work",
    );
    // Option commands are Gateway slash commands: they go to a plain Gateway
    // session and name the ACP session as the target. Sent *into* the ACP
    // session (untargeted) the Gateway parser never sees them.
    expect(send).toHaveBeenCalledWith(
      "agent:main:dashboard:parent",
      "/acp permissions approve-all agent:claude:acp:abc-def",
    );
  });

  it("maps Standard/Full to approve-all and Supervised to deny-all", async () => {
    const adapter = new OpenClawAdapter();
    const send = replyToControl(
      adapter,
      "✅ Spawned ACP session agent:claude:acp:abc-def (persistent, backend acpx). Session is unbound.",
    );
    (adapter as unknown as { createGatewaySession: () => Promise<string> }).createGatewaySession = async () =>
      "agent:main:dashboard:parent";
    (adapter as unknown as { subscribeSession: () => Promise<void> }).subscribeSession = async () => undefined;
    const ensure = vi
      .spyOn(adapter, "ensureAcpxPermissionMode")
      .mockResolvedValue({ already: true, applied: false });

    await adapter.spawnAcpSession({ harnessId: "claude", permissionProfile: "default" });
    expect(ensure).toHaveBeenCalledWith("approve-all");
    // Option commands are Gateway slash commands: they go to a plain Gateway
    // session and name the ACP session as the target. Sent *into* the ACP
    // session (untargeted) the Gateway parser never sees them.
    expect(send).toHaveBeenCalledWith(
      "agent:main:dashboard:parent",
      "/acp permissions approve-all agent:claude:acp:abc-def",
    );

    send.mockClear();
    ensure.mockClear();
    await adapter.spawnAcpSession({ harnessId: "claude", permissionProfile: "approve-all" });
    expect(ensure).toHaveBeenCalledWith("approve-all");

    send.mockClear();
    ensure.mockClear();
    await adapter.spawnAcpSession({ harnessId: "claude", permissionProfile: "strict" });
    expect(ensure).toHaveBeenCalledWith("deny-all");
    expect(send).toHaveBeenCalledWith(
      "agent:main:dashboard:parent",
      "/acp permissions deny-all agent:claude:acp:abc-def",
    );
  });

  it("gives a respawned thread a new carrier label", async () => {
    /*
     * The Gateway keeps the carrier from the first spawn, and its label is a
     * unique key. A thread whose ACP session has died comes back holding that
     * dead key, so labelling the new carrier from it asked for a label the
     * Gateway already had: "label already in use: hi (2f99f2)".
     */
    const adapter = new OpenClawAdapter();
    replyToControl(
      adapter,
      "✅ Spawned ACP session agent:claude:acp:abc-def (persistent, backend acpx). Session is unbound.",
    );
    const labels: string[] = [];
    (
      adapter as unknown as {
        createGatewaySession: (input: { label: string }) => Promise<string>;
      }
    ).createGatewaySession = async (input) => {
      if (labels.includes(input.label)) throw new Error(`label already in use: ${input.label}`);
      labels.push(input.label);
      return "agent:main:dashboard:parent";
    };
    (adapter as unknown as { subscribeSession: () => Promise<void> }).subscribeSession = async () => undefined;

    const dead = "agent:claude:acp:0cc8e153-ba70-4b80-afc2-0ceaf12f99f2";
    await adapter.spawnAcpSession({ harnessId: "claude", title: "hi", sessionKey: dead });
    await expect(
      adapter.spawnAcpSession({ harnessId: "claude", title: "hi", sessionKey: dead }),
    ).resolves.toMatchObject({ sessionKey: "agent:claude:acp:abc-def" });
    expect(labels[0]).not.toBe(labels[1]);
  });

  it("does not treat a bind-here failure as a successful Claude spawn", async () => {
    const adapter = new OpenClawAdapter();
    replyToControl(adapter, "⚠️ Conversation bindings are unavailable for webchat.");
    (adapter as unknown as { createGatewaySession: () => Promise<string> }).createGatewaySession = async () =>
      "agent:main:dashboard:parent";
    (adapter as unknown as { subscribeSession: () => Promise<void> }).subscribeSession = async () => undefined;

    await expect(adapter.spawnAcpSession({ harnessId: "claude" })).rejects.toThrow(/bindings are unavailable/i);
  });

  it("always cancels the ACP turn after aborting the Gateway run", async () => {
    const adapter = new OpenClawAdapter();
    const request = vi.fn().mockResolvedValue({});
    (adapter as unknown as { client: { request: typeof request } }).client = { request };
    const send = replyToControl(adapter, "ACP turn cancelled");

    await adapter.cancelAcp("agent:main:acp:cancel", "gateway-run");

    expect(request).toHaveBeenCalledWith("sessions.abort", {
      key: "agent:main:acp:cancel",
      runId: "gateway-run",
    });
    expect(send).toHaveBeenCalledWith("agent:main:acp:cancel", "/acp cancel");
  });

  it("maps session/request_permission onto Capsule approvals", () => {
    const adapter = new OpenClawAdapter();
    const seen: Array<{ type: string; data?: Record<string, unknown> }> = [];
    adapter.subscribeToRun("run-1", (event) => seen.push(event));
    (
      adapter as unknown as { sessionRuns: Map<string, string> }
    ).sessionRuns.set("agent:claude:acp:abc", "run-1");
    (
      adapter as unknown as {
        handleEvent: (event: { event: string; payload: Record<string, unknown> }) => void;
      }
    ).handleEvent({
      event: "agent",
      payload: {
        method: "session/request_permission",
        sessionKey: "agent:claude:acp:abc",
        requestId: "req-9",
        params: { toolCall: { kind: "edit", title: "src/index.ts" } },
      },
    });
    expect(seen[0]?.type).toBe("approval.requested");
    const approval = seen[0]?.data?.approval as { id: string; action: string; runId: string };
    expect(approval.id).toBe("req-9");
    expect(approval.runId).toBe("run-1");
    expect(approval.action).toMatch(/edit/i);
  });

  it.each([
    ["exec.approval.requested", { id: "e", command: "git status", cwd: "/work/app" }],
    ["exec.approval.requested", { id: "e", request: { command: "git status", cwd: "/work/app" } }],
    ["agent", { method: "session/request_permission", requestId: "e", params: { toolCall: { kind: "execute", title: "Run", rawInput: { command: "git status", cwd: "/work/app" } } } }],
  ])("keeps the folder %s says a command starts in", (event, payload) => {
    const adapter = new OpenClawAdapter();
    const folders: unknown[] = [];
    adapter.subscribeToRun("run-1", ({ data }) => folders.push((data?.approval as { details?: { folder?: string } }).details?.folder));
    (adapter as unknown as { handleEvent(event: unknown): void }).handleEvent({ event, payload: { runId: "run-1", ...payload } });
    expect(folders).toEqual(["/work/app"]);
  });

  it("reads the request in rule terms, so rules apply on the Gateway route", () => {
    const adapter = new OpenClawAdapter();
    const seen: Array<{ type: string; data?: Record<string, unknown> }> = [];
    adapter.subscribeToRun("run-1", (event) => seen.push(event));
    const handle = (adapter as unknown as { handleEvent: (event: { event: string; payload: Record<string, unknown> }) => void }).handleEvent.bind(adapter);
    handle({ event: "agent", payload: { method: "session/request_permission", runId: "run-1", requestId: "req-1",
      params: { toolCall: { kind: "execute", title: "Run tests", rawInput: { command: "pnpm test" } } } } });
    handle({ event: "exec.approval.requested", payload: { id: "exec-1", runId: "run-1", command: "git push" } });
    handle({ event: "plugin.approval.requested", payload: { id: "plugin-1", runId: "run-1", tool: "deploy" } });
    const details = seen.map((event) => (event.data?.approval as { details?: { subject?: unknown } }).details?.subject);
    expect(details[0]).toMatchObject({ kind: "execute", command: "pnpm test" });
    expect(details[1]).toMatchObject({ kind: "execute", command: "git push" });
    expect(details[2]).toBeUndefined();
  });
});

describe("when the Gateway refuses", () => {
  const refusing = (answers: Record<string, string>) => {
    const adapter = new OpenClawAdapter();
    const request = vi.fn(async (method: string) => { throw new Error(answers[method] ?? `unknown method: ${method}`); });
    (adapter as unknown as { client: { request: typeof request } }).client = { request };
    return { adapter, request };
  };

  it("does not take unread acpx settings for missing ones, or write the looser mode over them", async () => {
    const { adapter, request } = refusing({ "config.get": "config.get timed out" });
    await expect(adapter.readAcpxHarnessPolicy()).rejects.toThrow("config.get timed out");
    await expect(adapter.ensureAcpxPermissionMode("approve-all")).resolves.toEqual({ already: false, applied: false, error: "config.get timed out" });
    expect(request.mock.calls.every(([method]) => method === "config.get")).toBe(true);
    // Asking is always safe to turn on.
    await adapter.ensureAcpxPermissionMode("deny-all");
    expect(request.mock.calls.some(([method]) => method === "config.patch")).toBe(true);
  });

  it("gives the Gateway's own reason an answer was refused, not that it lacks another way to answer", async () => {
    await expect(refusing({ "exec.approval.resolve": "approval expired" }).adapter.resolveApproval("apr-1", "denied")).rejects.toThrow("approval expired");
    await expect(refusing({ "approvals.resolve": "approval expired" }).adapter.resolveApproval("apr-1", "denied")).rejects.toThrow("approval expired");
    await expect(refusing({}).adapter.resolveApproval("apr-1", "denied")).rejects.toThrow("unknown method: exec.approval.resolve");
  });
});

describe("control command replies stay out of the conversation", () => {
  it("marks the tail of a status dump, not just its first frame", async () => {
    /*
     * The regression: `/acp status` answers in several frames and the Gateway
     * can emit the rest after the one it marks done. Control was released the
     * instant that frame landed, so the remainder — the whole runtimeDetails
     * blob, every model and permission mode in it — was read as the agent
     * speaking and printed into the thread.
     */
    const adapter = new OpenClawAdapter();
    const internals = adapter as unknown as {
      beginAcpControl: (key: string) => void;
      endAcpControl: (key: string) => void;
      isAcpControl: (key: string) => boolean;
    };
    internals.beginAcpControl("agent:main:acp:claude:1");
    internals.endAcpControl("agent:main:acp:claude:1");
    expect(internals.isAcpControl("agent:main:acp:claude:1")).toBe(true);
  });

  it("lets a real turn through once the tail window has passed", () => {
    const adapter = new OpenClawAdapter();
    const internals = adapter as unknown as {
      endAcpControl: (key: string) => void;
      isAcpControl: (key: string) => boolean;
      recentAcpControls: Map<string, number>;
    };
    internals.endAcpControl("k");
    // A window that never expired would swallow the answer to the next prompt.
    internals.recentAcpControls.set("k", Date.now() - 1);
    expect(internals.isAcpControl("k")).toBe(false);
  });
});

describe("a control command's output is not the agent's answer", () => {
  it("does not close a run with the status dump as its result", () => {
    /*
     * The second door. `acp-reply` was already guarded, but a `/acp status`
     * frame also closed a Gateway run carrying the dump as `output` — the
     * engine stores that as run.result, and run.result is what becomes the
     * assistant's message. The whole blob landed in the thread that way.
     */
    const adapter = new OpenClawAdapter();
    const events: Array<{ type: string; data?: Record<string, unknown> }> = [];
    const emitter = (adapter as unknown as { emitter: { on: (name: string, fn: (payload: unknown) => void) => void } })
      .emitter;
    emitter.on("run", (payload) => events.push(payload as { type: string; data?: Record<string, unknown> }));

    const internals = adapter as unknown as {
      beginAcpControl: (key: string) => void;
      handleEvent: (event: unknown) => void;
    };
    const sessionKey = "agent:claude:acp:f3627e45";
    internals.beginAcpControl(sessionKey);
    internals.handleEvent({
      event: "agent",
      payload: {
        sessionKey,
        runId: "run_1",
        status: "ok",
        text: "ACP status: ----- session: agent:claude:acp:f3627e45 acpx record id: x",
      },
    });

    const completed = events.find((event) => event.data?.status === "completed");
    // Emptying the output is insufficient: a status check is not turn completion.
    expect(completed).toBeUndefined();
    expect(events).toEqual([]);
  });
});
