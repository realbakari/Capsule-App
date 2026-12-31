import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createRemoteBridge, exchangePairing, PairingRefusedError, PairingUnreachableError, readPairingToken, readShareToken, resolveRemoteToken } from "./remote-bridge";

describe("readPairingToken", () => {
  it("reads the token a pairing link carries", () => {
    expect(readPairingToken("#pair=AbC123")).toBe("AbC123");
  });

  it("ignores anything that is not one", () => {
    expect(readPairingToken("")).toBeUndefined();
    expect(readPairingToken("#pair=")).toBeUndefined();
    expect(readPairingToken("#/settings")).toBeUndefined();
    expect(readPairingToken("?pair=AbC123")).toBeUndefined();
  });
});

class TestSocket {
  static OPEN = 1;
  static connections: TestSocket[] = [];
  readyState = 0;
  sent: Array<Record<string, unknown>> = [];
  handlers = new Map<string, Array<(event: { data?: string }) => void>>();
  constructor() { TestSocket.connections.push(this); }
  addEventListener(type: string, handler: (event: { data?: string }) => void) {
    this.handlers.set(type, [...(this.handlers.get(type) ?? []), handler]);
  }
  send(message: string) { this.sent.push(JSON.parse(message) as Record<string, unknown>); }
  emit(type: string, data?: string) { this.handlers.get(type)?.forEach((handler) => handler({ data })); }
  open() { this.readyState = TestSocket.OPEN; this.emit("open"); }
  frame(frame: unknown) { this.emit("message", JSON.stringify(frame)); }
  close() { this.readyState = 3; this.emit("close"); }
}

describe("paired commands across disconnects", () => {
  it("shows server-issued control only while the authenticated socket is ready", () => {
    const bridge = createRemoteBridge("token");
    expect(bridge.remoteMode).toBe("connecting");
    const socket = TestSocket.connections[0]!; socket.open(); socket.frame({ type: "ready", scopes: ["read", "control"] });
    // Said by the computer: an older one, which refuses messages in a channel, does not.
    expect([bridge.remoteMode, bridge.channelPosts]).toEqual(["control", false]);
    socket.frame({ type: "ready", scopes: ["read", "control"], channelPosts: true });
    expect(bridge.channelPosts).toBe(true);
    socket.close(); expect(bridge.remoteMode).toBe("connecting");
  });
  it("announces readiness again after a disconnect so the workspace can resnapshot", async () => {
    const bridge = createRemoteBridge("pairing-token");
    const connected = vi.fn(); bridge.on("connection", connected);
    const first = TestSocket.connections[0]!; first.open(); first.frame({ type: "ready" });
    first.close(); await vi.advanceTimersByTimeAsync(1_500);
    const next = TestSocket.connections[1]!; next.open(); next.frame({ type: "ready" });
    expect(connected.mock.calls.map(([value]) => value.state)).toEqual(["connected", "disconnected", "connected"]);
  });
  beforeEach(() => {
    vi.useFakeTimers(); TestSocket.connections = [];
    vi.stubGlobal("WebSocket", TestSocket);
    vi.stubGlobal("window", { location: { protocol: "http:", host: "localhost:3000" }, addEventListener: vi.fn() });
    vi.stubGlobal("document", { addEventListener: vi.fn() });
  });
  afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); vi.unstubAllGlobals(); });

  it("refuses a message the computer would hang up on, and keeps the connection", async () => {
    const bridge = createRemoteBridge("token");
    const queued = expect(bridge.sendMessage({ sessionId: "s", content: "é".repeat(40_000) })).rejects.toThrow("too long to send from a browser");
    const socket = TestSocket.connections[0]!; socket.open(); socket.frame({ type: "ready" });
    await queued;
    socket.frame({ type: "ready", maxRequest: 100_000 });
    void bridge.sendMessage({ sessionId: "s", content: "é".repeat(40_000) });
    await expect(bridge.sendMessage({ sessionId: "s", content: "é".repeat(60_000) })).rejects.toThrow("Shorten it");
    expect(socket.sent.map((frame) => frame.channel)).toEqual([undefined, "sendMessage"]);
    expect(bridge.remoteMode).toBe("read");
  });

  it("waits for pairing confirmation even when the socket is open", async () => {
    const bridge = createRemoteBridge("pairing-token");
    const socket = TestSocket.connections[0]!;
    socket.open();
    const request = bridge.listProjects();
    expect(socket.sent).toEqual([{ token: "pairing-token" }]);
    socket.frame({ type: "ready" });
    expect(socket.sent[1]?.channel).toBe("listProjects");
    socket.frame({ type: "result", id: socket.sent[1]?.id, result: [] });
    await expect(request).resolves.toEqual([]);
  });

  it("carries quota snapshots and invalidations without granting desktop writes", async () => {
    const bridge = createRemoteBridge("pairing-token");
    const socket = TestSocket.connections[0]!;
    socket.open(); socket.frame({ type: "ready" });
    const request = bridge.providerUsage();
    expect(socket.sent[1]?.channel).toBe("providerUsage");
    const report = { reports: [], latest: [] };
    socket.frame({ type: "result", id: socket.sent[1]?.id, result: report });
    await expect(request).resolves.toEqual(report);
    const changed = vi.fn();
    const off = bridge.on("state", changed);
    socket.frame({ type: "event", event: "state", payload: { command: "provider-usage" } });
    expect(changed).toHaveBeenCalledWith({ command: "provider-usage" });
    off();
    expect(bridge.isDesktop).toBe(false);
  });

  it("delivers an event the host forwards under its channel to listeners of its key", () => {
    const bridge = createRemoteBridge("pairing-token");
    const socket = TestSocket.connections[0]!;
    socket.open(); socket.frame({ type: "ready" });
    const changed = vi.fn();
    bridge.on("state", changed);
    socket.frame({ type: "event", event: "capsule:event:state", payload: { command: "config-updated" } });
    expect(changed).toHaveBeenCalledWith({ command: "config-updated" });
  });

  it("never replays a rejected queued write after reconnecting", async () => {
    const bridge = createRemoteBridge("pairing-token");
    const socket = TestSocket.connections[0]!;
    const rejected = expect(bridge.updateProject("p", { name: "Rejected edit" })).rejects.toThrow("Disconnected");
    socket.close(); await rejected;
    const fresh = bridge.listProjects();
    await vi.advanceTimersByTimeAsync(1500);
    const next = TestSocket.connections[1]!;
    next.open(); next.frame({ type: "ready" });
    expect(next.sent.map((frame) => frame.channel).filter(Boolean)).toEqual(["listProjects"]);
    next.frame({ type: "result", id: next.sent[1]?.id, result: [] });
    await fresh;
  });

  it("also drops an in-flight write and ignores old-socket replies", async () => {
    const bridge = createRemoteBridge("pairing-token");
    const old = TestSocket.connections[0]!;
    old.open(); old.frame({ type: "ready" });
    const rejected = expect(bridge.updateProject("p", { name: "Maybe saved" })).rejects.toThrow("Check the result");
    old.close(); await rejected;
    await vi.advanceTimersByTimeAsync(1500);
    const next = TestSocket.connections[1]!; next.open(); next.frame({ type: "ready" });
    const request = bridge.listProjects();
    const id = next.sent[1]?.id;
    old.frame({ type: "result", id, result: ["wrong"] });
    old.close();
    next.frame({ type: "result", id, result: [] });
    await expect(request).resolves.toEqual([]);
    expect(next.sent.filter((frame) => frame.channel === "updateProject")).toEqual([]);
  });

  it("reports malformed JSON as a connection failure instead of leaving requests pending", async () => {
    const bridge = createRemoteBridge("pairing-token");
    const socket = TestSocket.connections[0]!; socket.open(); socket.frame({ type: "ready" });
    const rejected = expect(bridge.listProjects()).rejects.toThrow("unreadable response");
    expect(() => socket.emit("message", '{"type":')).not.toThrow();
    await rejected;
    await vi.advanceTimersByTimeAsync(1500);
    expect(TestSocket.connections).toHaveLength(2);
  });

  it("times out an incomplete handshake and backs off repeated failed connections", async () => {
    const bridge = createRemoteBridge("token");
    const failed = expect(bridge.listProjects()).rejects.toThrow("did not finish connecting");
    await vi.advanceTimersByTimeAsync(10_000); await failed;
    await vi.advanceTimersByTimeAsync(1_500);
    expect(TestSocket.connections).toHaveLength(2);
    TestSocket.connections[1]!.close();
    await vi.advanceTimersByTimeAsync(1_500); expect(TestSocket.connections).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(1_500); expect(TestSocket.connections).toHaveLength(3);
    const socket = TestSocket.connections[2]!; socket.open(); socket.frame({ type: "ready", scopes: ["read"] });
    expect(bridge.remoteMode).toBe("read");
  });
  it("opens a share link read-only, delivers host events by key, and stops for good when revoked", async () => {
    expect(readShareToken("#share=Secret1")).toBe("Secret1");
    expect(readShareToken("#pair=Secret1")).toBeUndefined();
    const bridge = createRemoteBridge("Secret1", { share: true });
    const socket = TestSocket.connections[0]!;
    socket.open();
    expect(socket.sent).toEqual([{ share: "Secret1" }]);
    socket.frame({ type: "ready", scopes: ["read"], share: { sessionId: "s1" } });
    expect(bridge.remoteMode).toBe("share");
    const message = vi.fn();
    bridge.on("message", message);
    socket.frame({ type: "event", event: "capsule:event:message", payload: { id: "m1" } });
    expect(message).toHaveBeenCalledWith({ id: "m1" });
    socket.handlers.get("close")?.forEach((handler) => handler({ code: 4401 } as never));
    expect(bridge.remoteError).toContain("share link expired or was revoked");
    await vi.advanceTimersByTimeAsync(60_000);
    expect(TestSocket.connections).toHaveLength(1);
    await expect(bridge.listSessions()).rejects.toThrow("share link");
  });
});

describe("a page that slept", () => {
  let wake: () => void = () => undefined;
  beforeEach(() => {
    vi.useFakeTimers(); TestSocket.connections = [];
    vi.stubGlobal("WebSocket", TestSocket);
    vi.stubGlobal("window", { location: { protocol: "http:", host: "localhost:3000" }, addEventListener: (type: string, handler: () => void) => { if (type === "online") wake = handler; } });
    vi.stubGlobal("document", { visibilityState: "visible", addEventListener: () => undefined });
  });
  afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); vi.unstubAllGlobals(); });
  const connected = () => {
    const socket = TestSocket.connections.at(-1)!;
    socket.open(); socket.frame({ type: "ready", scopes: ["read"] });
    return socket;
  };

  it("replaces a connection that no longer answers, without sending anything again", async () => {
    const bridge = createRemoteBridge("token");
    const dead = connected();
    const write = expect(bridge.sendMessage({} as never)).rejects.toThrow("Check the result before retrying");
    wake(); wake();
    expect(dead.sent.filter((frame) => frame.channel === "hostState")).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(3_000);
    await write;
    expect(TestSocket.connections).toHaveLength(2);
    const fresh = connected();
    expect(fresh.sent).toEqual([{ token: "token" }]);
    expect(bridge.remoteMode).toBe("read");
    await vi.advanceTimersByTimeAsync(60_000);
    expect(TestSocket.connections).toHaveLength(2);
  });

  it("keeps a connection that answers, even with a refusal", async () => {
    createRemoteBridge("token");
    const socket = connected();
    wake();
    socket.frame({ type: "result", id: socket.sent.at(-1)?.id, error: "This device may not call hostState." });
    await vi.advanceTimersByTimeAsync(10_000);
    expect(TestSocket.connections).toHaveLength(1);
  });

  it("dials at once instead of waiting out a long retry", async () => {
    createRemoteBridge("token");
    for (let i = 0; i < 4; i++) { TestSocket.connections.at(-1)!.close(); await vi.advanceTimersByTimeAsync(1_500 * 2 ** i); }
    TestSocket.connections.at(-1)!.close();
    const before = TestSocket.connections.length;
    wake();
    expect(TestSocket.connections).toHaveLength(before + 1);
    // The retry it replaced does not open a second one.
    connected();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(TestSocket.connections).toHaveLength(before + 1);
  });

  it("stops waiting for a call nobody answers", async () => {
    const bridge = createRemoteBridge("token");
    const socket = connected();
    const read = expect(bridge.listProjects()).rejects.toThrow("did not answer in time");
    socket.frame({ type: "event", event: "state", payload: {} });
    await vi.advanceTimersByTimeAsync(120_000);
    await read;
  });
});

describe("a pairing link opened while the computer is out of reach", () => {
  afterEach(() => { vi.unstubAllGlobals(); });
  it("keeps the link for another try, and out of the address", async () => {
    const replaceState = vi.fn();
    vi.stubGlobal("window", { location: { hash: "#pair=AbC123", pathname: "/" } });
    vi.stubGlobal("history", { replaceState });
    vi.stubGlobal("fetch", () => Promise.reject(new TypeError("Failed to fetch")));
    const failure = await resolveRemoteToken().catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(PairingUnreachableError);
    expect((failure as PairingUnreachableError).token).toBe("AbC123");
    expect((failure as PairingUnreachableError).message).not.toContain("AbC123");
    expect(replaceState).toHaveBeenCalledWith(null, "", "/");
    vi.stubGlobal("fetch", () => Promise.resolve({ ok: false }));
    await expect(resolveRemoteToken()).rejects.toThrow("expired or was already used");
  });
});

describe("a computer other than the one that served the page", () => {
  const origin = "https://capsule.example";
  beforeEach(() => {
    vi.useFakeTimers(); TestSocket.connections = [];
    vi.stubGlobal("WebSocket", class extends TestSocket { constructor(readonly url: string) { super(); } });
    vi.stubGlobal("window", { location: { protocol: "https:", host: "www.cpcl.dev" }, addEventListener: vi.fn() });
    vi.stubGlobal("document", { addEventListener: vi.fn() });
  });
  afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); vi.unstubAllGlobals(); });
  const urls = () => TestSocket.connections.map((socket) => (socket as TestSocket & { url: string }).url);

  it("is dialled at its own address, and the page's own when none is given", () => {
    createRemoteBridge("token", { origin });
    createRemoteBridge("token", { origin: "http://127.0.0.1:5000" });
    createRemoteBridge("token");
    expect(urls()).toEqual(["wss://capsule.example/rpc", "ws://127.0.0.1:5000/rpc", "wss://www.cpcl.dev/rpc"]);
  });

  it("is left alone when it speaks another protocol", async () => {
    const bridge = createRemoteBridge("token", { origin, protocol: 3 });
    const request = expect(bridge.listProjects()).rejects.toThrow("different versions");
    const socket = TestSocket.connections[0]!; socket.open(); socket.frame({ type: "ready", scopes: ["read"], protocol: 4, version: "9.9.9" });
    await request;
    expect([bridge.remoteEnding, bridge.remoteVersion, bridge.remoteMode]).toEqual(["protocol", "9.9.9", "connecting"]);
    expect(socket.sent).toEqual([{ token: "token" }]);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(TestSocket.connections).toHaveLength(1);
  });

  it("is not dialled again once the page lets go, even from inside the news of a failure", async () => {
    const controller = new AbortController();
    const bridge = createRemoteBridge("token", { origin, protocol: 3, signal: controller.signal });
    bridge.on("connection", () => controller.abort());
    TestSocket.connections[0]!.close();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(TestSocket.connections).toHaveLength(1);
    await expect(bridge.listProjects()).rejects.toThrow("Disconnected");
  });

  it("is paired with at its address, without cookies or a referrer", async () => {
    const fetch = vi.fn(async () => ({ ok: true, json: async () => ({ token: "session" }) }));
    vi.stubGlobal("fetch", fetch);
    await expect(exchangePairing("one-time", { origin })).resolves.toBe("session");
    expect(fetch).toHaveBeenCalledWith("https://capsule.example/pair", expect.objectContaining({ method: "POST", credentials: "omit", referrerPolicy: "no-referrer" }));
    vi.stubGlobal("fetch", async () => ({ ok: false }));
    await expect(exchangePairing("one-time", { origin })).rejects.toBeInstanceOf(PairingRefusedError);
  });
});
