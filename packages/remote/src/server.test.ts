import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import WebSocket from "ws";

import { lanAddresses, localNetworkName, resolveStaticFile, startRemoteServer } from "./server.js";

const serveDir = path.resolve("apps/desktop/out/renderer");

describe("resolveStaticFile", () => {
  it("refuses to escape the served folder", () => {
    // The classic: a request that walks up out of the directory.
    expect(resolveStaticFile(serveDir, "/../../../../etc/passwd")).toBeUndefined();
    expect(resolveStaticFile(serveDir, "/..%2f..%2fetc/passwd")).toBeUndefined();
  });

  it("falls back to the app shell for a client-side route", () => {
    const folder = mkdtempSync(path.join(tmpdir(), "capsule-shell-"));
    try {
      const shell = path.join(folder, "index.html");
      writeFileSync(shell, "<!doctype html>");
      expect(resolveStaticFile(folder, "/some/deep/route")).toBe(shell);
    } finally { rmSync(folder, { recursive: true, force: true }); }
  });
});

it("puts an address other devices can reach before tunnels, and leaves out ones they never can", () => {
  const entry = (address: string, internal = false) => [{ address, internal, family: "IPv4", netmask: "", mac: "", cidr: null } as const];
  expect(lanAddresses({
    lo0: entry("127.0.0.1", true), utun4: entry("100.64.0.9"), bridge100: entry("192.168.64.1"), en5: entry("169.254.10.2"), en0: entry("192.0.2.10"),
  })).toEqual(["192.0.2.10", "100.64.0.9", "192.168.64.1"]);
});

it("lets go of a device that stopped answering, and keeps one that answers", async () => {
  const folder = mkdtempSync(path.join(tmpdir(), "capsule-heartbeat-"));
  writeFileSync(path.join(folder, "index.html"), "<!doctype html>");
  const server = await startRemoteServer({ serveDir: folder, reach: "loopback", heartbeatMs: 60, invoke: async () => null, subscribe: () => () => {} });
  const connect = async (autoPong: boolean) => {
    const paired = await fetch(`${server.url}/pair`, { method: "POST", headers: { "content-type": "application/json", origin: server.url },
      body: JSON.stringify({ token: new URL(server.pair(["read"])).hash.replace("#pair=", ""), label: "Test" }) });
    const { token } = await paired.json() as { token: string };
    const socket = new WebSocket(`${server.url.replace("http", "ws")}/rpc`, { autoPong, origin: server.url });
    await new Promise<void>((resolve, reject) => { socket.once("message", () => resolve()); socket.once("error", reject); socket.once("open", () => socket.send(JSON.stringify({ token }))); });
    return socket;
  };
  try {
    const [quiet, live] = [await connect(false), await connect(true)];
    await vi.waitFor(() => expect(quiet.readyState).toBe(WebSocket.CLOSED), { timeout: 3_000 });
    expect(live.readyState).toBe(WebSocket.OPEN);
    expect(server.viewers()).toHaveLength(1);
    live.close();
  } finally { await server.stop(); rmSync(folder, { recursive: true, force: true }); }
});

it("answers to its own name on the network, and shows any other name where to go", async () => {
  expect(["My-Mac", "my-mac.local", "192", "bad_name", "a.example.com", "localhost"].map(localNetworkName)).toEqual(["my-mac.local", "my-mac.local", "192.local", undefined, undefined, undefined]);
  const folder = mkdtempSync(path.join(tmpdir(), "capsule-name-"));
  writeFileSync(path.join(folder, "index.html"), "<!doctype html>workspace");
  const server = await startRemoteServer({ serveDir: folder, reach: "network", localName: "My-Mac", addresses: () => ["192.0.2.10"], invoke: async () => null, subscribe: () => () => {} });
  const open = (host: string, headers: Record<string, string> = {}) => new Promise<{ status?: number; body: string }>((resolve, reject) => {
    request({ host: "127.0.0.1", port: server.port, path: "/", agent: false, headers: { host, accept: "text/html", ...headers } }, (response) => {
      let body = ""; response.on("data", (chunk) => { body += String(chunk); }); response.on("end", () => resolve({ status: response.statusCode, body }));
    }).on("error", reject).end();
  });
  try {
    for (const name of ["my-mac.local", "My-Mac.local", "192.0.2.10"]) expect((await open(`${name}:${server.port}`)).body).toContain("workspace");
    const other = await open(`attacker.example:${server.port}`);
    expect(other.status).toBe(403);
    expect(other.body).toContain("Open Capsule with its own address");
    expect(other.body).not.toContain("attacker");
    expect((await open(`my-mac.local:${server.port}`, { origin: "http://attacker.example" })).body).toBe('{"error":"untrusted-origin"}');
  } finally { await server.stop(); rmSync(folder, { recursive: true, force: true }); }
});

it("says a pairing link is open only until it is used", async () => {
  const folder = mkdtempSync(path.join(tmpdir(), "capsule-link-"));
  const server = await startRemoteServer({ serveDir: folder, reach: "loopback", invoke: async () => null, subscribe: () => () => {} });
  try {
    const link = server.pair(["read"]);
    expect(server.pairingOpenUntil(link)).toBeGreaterThan(Date.now());
    expect(server.pairingOpenUntil(`${server.url}/#pair=other`)).toBeUndefined();
    const response = await fetch(`${server.url}/pair`, { method: "POST", headers: { "content-type": "application/json", origin: server.url },
      body: JSON.stringify({ token: new URL(link).hash.replace("#pair=", ""), label: "Test" }) });
    expect(response.status).toBe(200);
    expect(server.pairingOpenUntil(link)).toBeUndefined();
  } finally { await server.stop(); rmSync(folder, { recursive: true, force: true }); }
});

it("takes a long message from a browser that may send one, and says how long", async () => {
  const folder = mkdtempSync(path.join(tmpdir(), "capsule-long-"));
  const start = (reach: "loopback" | "network") => startRemoteServer({ serveDir: folder, reach, invoke: async (_channel, args) => String(args[0]).length, subscribe: () => () => {} });
  const ask = async (server: Awaited<ReturnType<typeof start>>, length: number) => {
    const token = server.pair(["read"]).split("#pair=")[1];
    const paired = await (await fetch(`${server.url}/pair`, { method: "POST", headers: { "content-type": "application/json", origin: server.url }, body: JSON.stringify({ token }) })).json() as { token: string };
    return new Promise<unknown>((resolve) => {
      const socket = new WebSocket(`${server.url.replace("http", "ws")}/rpc`, { origin: server.url });
      let limit = 0;
      socket.on("open", () => socket.send(JSON.stringify({ token: paired.token })));
      socket.on("message", (raw) => {
        const frame = JSON.parse(String(raw)) as { type: string; maxRequest?: number; result?: unknown };
        if (frame.type === "ready") { limit = frame.maxRequest!; socket.send(JSON.stringify({ id: 1, channel: "listSessions", args: ["x".repeat(length)] })); }
        else { resolve({ limit, result: frame.result }); socket.close(); }
      });
      socket.on("error", () => {});
      socket.on("close", (code) => resolve({ limit, closed: code }));
    });
  };
  const local = await start("loopback"), network = await start("network");
  try {
    expect(await ask(local, 200_000)).toEqual({ limit: 1024 * 1024, result: 200_000 });
    expect(await ask(network, 200_000)).toMatchObject({ limit: 64 * 1024, closed: 1009 });
  } finally { await Promise.all([local.stop(), network.stop()]); rmSync(folder, { recursive: true, force: true }); }
});
