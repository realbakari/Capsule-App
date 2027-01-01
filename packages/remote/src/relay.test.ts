import { createHash } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { connect as connectTcp, createServer, type AddressInfo, type Socket } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { connect as connectTls, type TLSSocket } from "node:tls";
import { afterEach, expect, it, vi } from "vitest";
import WebSocket from "ws";

import { relayLabel, startRelay } from "./relay.js";
import { startRemoteServer, type RemoteServerHandle } from "./server.js";
import { createTlsIdentity } from "./tls.js";
import { relaySecretFile, startUplink } from "./uplink.js";

/*
 * A phone on another network: a real relay, a real phone listener, and a client
 * that does what the phone app does. It asks the relay for the computer as an
 * HTTP proxy, then makes its pinned TLS connection inside that.
 */

const identity = createTlsIdentity("Test computer");
const SECRET = "s".repeat(43);
const closing: Array<() => unknown> = [];
afterEach(async () => { for (const close of closing.splice(0).reverse()) await close(); });

async function relay(options: Parameters<typeof startRelay>[0] = {}) {
  const started = await startRelay({ host: "127.0.0.1", ...options });
  closing.push(() => started.stop());
  // A name: a phone asks for one below it, and nothing can be below a number.
  return { ...started, url: `http://localhost:${started.port}` };
}

async function computer(): Promise<RemoteServerHandle> {
  const serveDir = mkdtempSync(path.join(tmpdir(), "capsule-relay-"));
  writeFileSync(path.join(serveDir, "index.html"), "<!doctype html>");
  const handle = await startRemoteServer({
    serveDir, reach: "network", tls: identity,
    invoke: async (channel) => ({ channel }), subscribe: () => () => {},
  });
  closing.push(async () => { await handle.stop(); rmSync(serveDir, { recursive: true, force: true }); });
  return handle;
}

const online = (handle: RemoteServerHandle) => vi.waitFor(() => expect(handle.relayStatus()).toEqual({ state: "online" }), { timeout: 5_000 });

/** Asks the relay for `place`, the way a phone's system does for a proxy. */
function tunnel(port: number, place: string): Promise<{ status: number; socket: Socket }> {
  return new Promise((resolve, reject) => {
    const asked = request({ host: "127.0.0.1", port, method: "CONNECT", path: place, agent: false });
    asked.on("connect", (response, socket) => { closing.push(() => socket.destroy()); resolve({ status: response.statusCode ?? 0, socket: socket as Socket }); });
    asked.on("error", reject);
    asked.end();
  });
}

/** What a phone calls the computer once it is through. The relay leads there by the label alone. */
const insideName = (place: string) => place.replace(/\..*:/u, ".local:");

async function secured(port: number, place: string): Promise<TLSSocket> {
  const { status, socket } = await tunnel(port, insideName(place));
  expect(status).toBe(200);
  const inner = connectTls({ socket, rejectUnauthorized: false });
  await new Promise<void>((resolve, reject) => { inner.once("secureConnect", resolve); inner.once("error", reject); });
  return inner;
}

async function pair(port: number, code: URL): Promise<{ token: string; certificate: string }> {
  const inner = await secured(port, code.searchParams.get("relay")!);
  const certificate = createHash("sha256").update(inner.getPeerCertificate(true).raw).digest("hex");
  const token = await new Promise<string>((resolve, reject) => {
    const asked = request({ createConnection: () => inner, method: "POST", path: "/pair", headers: { host: insideName(code.searchParams.get("relay")!), "content-type": "application/json" } }, (response) => {
      let text = "";
      response.on("data", (chunk) => { text += chunk; });
      response.on("end", () => resolve((JSON.parse(text) as { token: string }).token));
    });
    asked.on("error", reject);
    asked.end(JSON.stringify({ token: code.searchParams.get("token"), label: "Test phone" }));
  });
  return { token, certificate };
}

/** A paired phone's socket through the relay, and what it was told. */
async function open(port: number, place: string, token: string) {
  const inner = await secured(port, place);
  const socket = new WebSocket(`wss://${insideName(place)}/rpc`, { createConnection: () => inner });
  const frames: Array<Record<string, unknown>> = [];
  let closed: number | undefined;
  socket.on("open", () => socket.send(JSON.stringify({ token })));
  socket.on("message", (raw) => frames.push(JSON.parse(String(raw)) as Record<string, unknown>));
  socket.on("close", (code) => { closed = code; });
  socket.on("error", () => {});
  return { socket, frames, closed: () => closed };
}

it("pairs and answers a phone on another network, and lets the relay read nothing", async () => {
  const { port, url } = await relay();
  // What the relay is sent, taken on the way in.
  let passed = "";
  const tap = createServer((from) => {
    const to = connectTcp(port, "127.0.0.1");
    from.on("close", () => to.destroy());
    closing.push(() => from.destroy());
    for (const side of [from, to]) side.on("error", () => side.destroy());
    from.on("data", (chunk) => { passed += chunk.toString("latin1"); });
    from.pipe(to); to.pipe(from);
  });
  await new Promise<void>((resolve) => tap.listen(0, "127.0.0.1", resolve));
  closing.push(() => tap.close());
  const through = (tap.address() as AddressInfo).port;

  const handle = await computer();
  handle.setRelay({ url, secret: SECRET });
  await online(handle);
  const code = new URL(handle.pair(["read", "control"], "phone"));
  const { token, certificate } = await pair(through, code);
  expect(certificate).toBe(code.searchParams.get("fp"));

  const place = code.searchParams.get("relay")!;
  const phone = await open(through, place, token);
  await vi.waitFor(() => expect(phone.frames[0]).toMatchObject({ type: "ready", scopes: ["read", "control"], relay: place }));
  phone.socket.send(JSON.stringify({ id: 1, channel: "listSessions", args: [] }));
  await vi.waitFor(() => expect(phone.frames[1]).toMatchObject({ id: 1, result: { channel: "listSessions" } }));

  expect(passed).toContain(insideName(place));
  for (const secret of [token, code.searchParams.get("token")!, "listSessions", "Test phone"]) expect(passed).not.toContain(secret);
});

it("leads only to a computer that is there", async () => {
  const { port, url } = await relay({ answerMs: 100 });
  for (const place of ["example.com:443", "127.0.0.1:22", `${"0".repeat(40)}.localhost:443`]) expect((await tunnel(port, place)).status).toBe(404);
  // Nobody can claim an address by knowing it: the name is the hash of what has to be shown.
  const lost = await new Promise<number>((resolve) => request(`${url}/computer`, { agent: false, headers: { connection: "Upgrade", upgrade: "capsule-relay", authorization: `Bearer ${relayLabel(SECRET)}` } })
    .on("response", (response) => { response.resume(); resolve(response.statusCode ?? 0); }).end());
  expect(lost).toBe(401);
  // A computer that says it is there and takes no connection.
  const silent = await new Promise<Socket>((resolve) => request(`${url}/computer`, { agent: false, headers: { connection: "Upgrade", upgrade: "capsule-relay", authorization: `Bearer ${SECRET}` } })
    .on("upgrade", (_response, socket) => resolve(socket as Socket)).end());
  closing.push(() => silent.destroy());
  expect((await tunnel(port, `${relayLabel(SECRET)}.localhost:${port}`)).status).toBe(504);
});

it("tells a connected phone when the relay is turned on, and ends its way in when it is turned off", async () => {
  const { port, url } = await relay();
  const handle = await computer();
  handle.setRelay({ url, secret: SECRET });
  await online(handle);
  const code = new URL(handle.pair(["read"], "phone"));
  const place = code.searchParams.get("relay")!;
  const { token } = await pair(port, code);
  const home = new WebSocket(`wss://127.0.0.1:${code.searchParams.get("port")}/rpc`, { rejectUnauthorized: false });
  closing.push(() => home.terminate());
  const told: unknown[] = [];
  home.on("open", () => home.send(JSON.stringify({ token })));
  home.on("message", (raw) => told.push((JSON.parse(String(raw)) as { relay?: unknown }).relay));
  await vi.waitFor(() => expect(told).toEqual([place]));
  const away = await open(port, place, token);
  await vi.waitFor(() => expect(away.frames).toHaveLength(1));

  handle.setRelay(undefined);
  await vi.waitFor(() => expect(told).toEqual([place, null]));
  await vi.waitFor(() => expect(away.closed()).toBeDefined());
  expect((await tunnel(port, place)).status).toBe(404);
  expect(handle.relayStatus()).toBeUndefined();
  expect(new URL(handle.pair(["read"], "phone")).searchParams.has("relay")).toBe(false);

  handle.setRelay({ url, secret: SECRET });
  await vi.waitFor(() => expect(told).toEqual([place, null, place]));
});

it("finds the relay again after it restarts, and after a connection that went silent", async () => {
  const first = await startRelay({ host: "127.0.0.1" });
  const changed = vi.fn();
  const uplink = startUplink({ relay: `http://localhost:${first.port}`, secret: SECRET, phonePort: 1, changed, retryMs: 20, silentMs: 150 });
  closing.push(() => uplink.stop());
  await vi.waitFor(() => expect(uplink.status().state).toBe("online"));
  // This relay asks every 25 s, so to this computer it has gone silent.
  await vi.waitFor(() => expect(uplink.status()).toMatchObject({ state: "offline", error: expect.stringContaining("the connection was lost") }), { interval: 5 });
  await vi.waitFor(() => expect(uplink.status().state).toBe("online"), { interval: 5 });
  await first.stop();
  await vi.waitFor(() => expect(uplink.status().error).toMatch(/cannot be reached: ECONNREFUSED|cannot be reached: connect ECONNREFUSED/u));
  const second = await startRelay({ host: "127.0.0.1", port: first.port, pingMs: 50 });
  closing.push(() => second.stop());
  await vi.waitFor(() => expect(uplink.status()).toEqual({ state: "online" }), { timeout: 5_000 });
  // One that asks keeps the connection.
  changed.mockClear();
  await new Promise((resolve) => setTimeout(resolve, 400));
  expect(changed).not.toHaveBeenCalled();
});

it("gives the address to the newest copy, and the other does not take it back", async () => {
  const { url } = await relay();
  const start = () => { const uplink = startUplink({ relay: url, secret: SECRET, phonePort: 1, changed: () => {}, retryMs: 10 }); closing.push(() => uplink.stop()); return uplink; };
  const older = start();
  await vi.waitFor(() => expect(older.status().state).toBe("online"));
  const newer = start();
  await vi.waitFor(() => expect(older.status().error).toContain("Another copy"));
  await new Promise((resolve) => setTimeout(resolve, 150));
  expect(newer.status()).toEqual({ state: "online" });
  older.wake();
  await vi.waitFor(() => expect(newer.status().error).toContain("Another copy"));
});

it("keeps its secret until every pairing has ended", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "capsule-relay-secret-"));
  closing.push(() => rmSync(dir, { recursive: true, force: true }));
  const file = relaySecretFile(dir);
  const secret = file.load();
  expect(secret).toMatch(/^[\w-]{43}$/u);
  expect(file.load()).toBe(secret);
  file.clear();
  expect(file.load()).not.toBe(secret);
});
