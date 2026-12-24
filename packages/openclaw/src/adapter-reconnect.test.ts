import { afterEach, describe, expect, it, vi } from "vitest";
import type { EventFrame, HelloOk } from "@openclaw/gateway-protocol/frame-guards";

type ClientOptions = {
  onHelloOk?: (hello: HelloOk) => void;
  onEvent?: (event: EventFrame) => void;
  onConnectError?: (error: Error) => void;
  onClose?: (code: number, reason: string) => void;
};

const gateway = vi.hoisted(() => {
  class FakeGatewayClient {
    static instances: FakeGatewayClient[] = [];
    readonly request = vi.fn(async (method: string, _params?: unknown) => {
      if (method === "sessions.create") return { key: "agent:main:dashboard:capsule" };
      if (method === "sessions.send") return { runId: "oc-run-1" };
      return {};
    });
    constructor(readonly options: ClientOptions) {
      FakeGatewayClient.instances.push(this);
    }
    start(): void {}
    stopped = false;
    stop(): void { this.stopped = true; }
    async stopAndWait(): Promise<void> { this.stopped = true; }
    subscribeCalls(): string[] {
      return this.request.mock.calls
        .filter(([method]) => method === "sessions.messages.subscribe")
        .map(([, params]) => (params as { key: string }).key);
    }
  }
  return { FakeGatewayClient, reachable: vi.fn(() => true) };
});

vi.mock("@openclaw/gateway-client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@openclaw/gateway-client")>()),
  GatewayClient: gateway.FakeGatewayClient,
}));
vi.mock("./discovery.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./discovery.js")>()),
  probeTcp: async () => gateway.reachable(),
}));
vi.mock("./device-identity.js", () => ({ createGatewayHostDeps: () => ({}) }));

const { OpenClawAdapter } = await import("./adapter.js");
const { GatewayClientRequestError } = await import("@openclaw/gateway-client");
const { FakeGatewayClient } = gateway;
const hello = { type: "hello-ok", protocol: 4 } as unknown as HelloOk;

async function connect(adapter: InstanceType<typeof OpenClawAdapter>) {
  const before = FakeGatewayClient.instances.length;
  const connecting = adapter.connect();
  await vi.waitFor(() => expect(FakeGatewayClient.instances.length).toBe(before + 1));
  const client = FakeGatewayClient.instances.at(-1)!;
  client.options.onHelloOk?.(hello);
  await connecting;
  return client;
}

afterEach(() => {
  FakeGatewayClient.instances.length = 0;
});

describe("OpenClawAdapter across a Gateway reconnect", () => {
  it("stops the client it replaces, and only once the new one has said hello", async () => {
    const adapter = new OpenClawAdapter({ gatewayUrl: "ws://127.0.0.1:18789", token: "test" });
    const first = await connect(adapter);
    const connecting = adapter.connect({ gatewayUrl: "ws://127.0.0.1:19000" });
    await vi.waitFor(() => expect(FakeGatewayClient.instances).toHaveLength(2));
    expect(first.stopped).toBe(false);
    expect(await adapter.getStatus()).toMatchObject({ state: "connected", gatewayPort: 18789 });
    const second = FakeGatewayClient.instances[1]!;
    second.options.onHelloOk?.(hello);
    await connecting;
    expect([first.stopped, second.stopped]).toEqual([true, false]);
    expect(await adapter.getStatus()).toMatchObject({ state: "connected", gatewayPort: 19000 });
    await adapter.disconnect();
  });

  it("keeps the earlier client when a new connection fails, and leaves none retrying unowned", async () => {
    const adapter = new OpenClawAdapter({ gatewayUrl: "ws://127.0.0.1:18789", token: "test" });
    const first = await connect(adapter);
    first.options.onClose?.(1006, "network changed");
    gateway.reachable.mockReturnValueOnce(false);
    await expect(adapter.connect()).rejects.toThrow("No OpenClaw Gateway");
    const refused = adapter.connect();
    await vi.waitFor(() => expect(FakeGatewayClient.instances).toHaveLength(2));
    FakeGatewayClient.instances[1]!.options.onConnectError?.(new Error("handshake refused"));
    await expect(refused).rejects.toThrow();
    expect(FakeGatewayClient.instances.map((client) => client.stopped)).toEqual([false, true]);
    // The earlier socket comes back by itself, and the adapter is using it.
    first.options.onHelloOk?.(hello);
    expect((await adapter.getStatus()).state).toBe("connected");
    await adapter.listAcpSessionKeys();
    expect(first.request).toHaveBeenCalledWith("sessions.list", {});
    await adapter.disconnect();
  });

  it("connects by itself once a pairing it is waiting for is approved", async () => {
    const adapter = new OpenClawAdapter({ gatewayUrl: "ws://127.0.0.1:18789", token: "test" });
    const states: string[] = [];
    adapter.onConnectionChange((state) => states.push(state));
    const refused = expect(adapter.connect()).rejects.toThrow();
    await vi.waitFor(() => expect(FakeGatewayClient.instances).toHaveLength(1));
    const waiting = FakeGatewayClient.instances[0]!;
    waiting.options.onConnectError?.(new GatewayClientRequestError({
      code: "NOT_PAIRED", message: "pairing required", details: { code: "PAIRING_REQUIRED", recommendedNextStep: "wait_then_retry" },
    }));
    await refused;
    expect(waiting.stopped).toBe(false);
    expect((await adapter.getStatus()).state).toBe("authentication_required");
    waiting.options.onHelloOk?.(hello);
    expect((await adapter.getStatus()).state).toBe("connected");
    expect(states).toEqual(["connected"]);
    await adapter.disconnect();
    expect(waiting.stopped).toBe(true);
    // The Gateway's own agents are read, as after an ordinary connect.
    await vi.waitFor(() => expect(waiting.request.mock.calls.map(([method]) => method)).toContain("agents.list"));
  });

  it("stops waiting for a pairing on a new attempt or a disconnect", async () => {
    const adapter = new OpenClawAdapter({ gatewayUrl: "ws://127.0.0.1:18789", token: "test" });
    for (const next of [() => connect(adapter), () => adapter.disconnect()]) {
      const before = FakeGatewayClient.instances.length;
      const refused = expect(adapter.connect()).rejects.toThrow();
      await vi.waitFor(() => expect(FakeGatewayClient.instances).toHaveLength(before + 1));
      const waiting = FakeGatewayClient.instances.at(-1)!;
      waiting.options.onConnectError?.(new GatewayClientRequestError({ code: "NOT_PAIRED", message: "pairing required", details: { code: "PAIRING_REQUIRED" } }));
      await refused;
      await next();
      expect(waiting.stopped).toBe(true);
      waiting.options.onHelloOk?.(hello);
    }
    expect((await adapter.getStatus()).state).toBe("disconnected");
  });

  it("settles an attempt that a newer one or a disconnect overtakes", async () => {
    const adapter = new OpenClawAdapter({ gatewayUrl: "ws://127.0.0.1:18789", token: "test" });
    const overtaken = expect(adapter.connect()).rejects.toThrow("replaced");
    const second = adapter.connect();
    await overtaken;
    await vi.waitFor(() => expect(FakeGatewayClient.instances).toHaveLength(1));
    const closed = expect(second).rejects.toThrow("closed");
    await adapter.disconnect();
    await closed;
    expect(FakeGatewayClient.instances[0]!.stopped).toBe(true);
    FakeGatewayClient.instances[0]!.options.onHelloOk?.(hello);
    expect((await adapter.getStatus()).state).toBe("disconnected");
  });

  it("subscribes again to every session it was watching after the socket comes back", async () => {
    const adapter = new OpenClawAdapter({ gatewayUrl: "ws://127.0.0.1:18789", token: "test" });
    const client = await connect(adapter);
    await adapter.sendMessage({ sessionId: "agent:main:dashboard:one", content: "hi" } as never);
    await adapter.sendMessage({ sessionId: "agent:main:dashboard:two", content: "hi" } as never);
    client.request.mockClear();

    client.options.onClose?.(1006, "network changed");
    expect((await adapter.getStatus()).state).toBe("disconnected");
    client.options.onHelloOk?.(hello);

    expect((await adapter.getStatus()).state).toBe("connected");
    await vi.waitFor(() =>
      expect(client.subscribeCalls().sort()).toEqual(["agent:main:dashboard:one", "agent:main:dashboard:two"]),
    );
    await adapter.disconnect();
  });

  it("announces a dropped socket and its return, so the window can show it", async () => {
    const adapter = new OpenClawAdapter({ gatewayUrl: "ws://127.0.0.1:18789", token: "test" });
    const states: string[] = [];
    adapter.onConnectionChange((state) => states.push(state));
    const client = await connect(adapter);
    client.options.onClose?.(1006, "network changed");
    client.options.onHelloOk?.(hello);
    expect(states).toEqual(["connected", "disconnected", "connected"]);
    await adapter.disconnect();
  });

  it("ignores a late close and late events from a client it has replaced", async () => {
    const adapter = new OpenClawAdapter({ gatewayUrl: "ws://127.0.0.1:18789", token: "test" });
    const first = await connect(adapter);
    await connect(adapter);

    const states: string[] = [];
    adapter.onConnectionChange((state) => states.push(state));
    first.options.onClose?.(1006, "stopped");
    expect((await adapter.getStatus()).state).toBe("connected");
    expect(states).toEqual([]);

    const replies: unknown[] = [];
    adapter.onAcpReply((reply) => replies.push(reply));
    first.options.onEvent?.({
      type: "event",
      event: "session.message",
      payload: { sessionKey: "agent:main:dashboard:one", message: { role: "assistant", content: "stale" } },
    } as EventFrame);
    expect(replies).toEqual([]);
    await adapter.disconnect();
  });

  it("watches the same sessions on a client created by a manual reconnect", async () => {
    const adapter = new OpenClawAdapter({ gatewayUrl: "ws://127.0.0.1:18789", token: "test" });
    await connect(adapter);
    await adapter.sendMessage({ sessionId: "agent:main:dashboard:one", content: "hi" } as never);
    const second = await connect(adapter);
    await vi.waitFor(() => expect(second.subscribeCalls()).toContain("agent:main:dashboard:one"));
    await adapter.disconnect();
  });
});
