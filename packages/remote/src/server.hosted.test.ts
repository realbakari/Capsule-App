import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { HOSTED_APP_ORIGIN, type IpcScope } from "@capsule/shared";
import { afterEach, describe, expect, it } from "vitest";
import WebSocket from "ws";

import { hostedControl, publicOrigin } from "./origin.js";
import { startRemoteServer, type RemoteServerHandle, type RemoteServerOptions } from "./server.js";

/*
 * The web app at cpcl.dev, against the real server: off, then on for exactly
 * one origin, then off again with its sessions gone.
 */

const HOSTED = HOSTED_APP_ORIGIN;
const OTHER_ORIGINS = [
  "http://www.cpcl.dev", "https://cpcl.dev", "https://www.cpcl.dev:8443", "https://preview.cpcl.dev", "https://www.cpcl.dev.example",
  "https://capsule-app-desktop-git-main.vercel.app", "https://WWW.CPCL.DEV", "https://www.cpcl.dev/", "null",
];
const cleanup: Array<() => Promise<void> | void> = [];
afterEach(async () => { for (const step of cleanup.splice(0).reverse()) await step(); });

async function start(options: Partial<RemoteServerOptions> = {}): Promise<RemoteServerHandle> {
  const serveDir = mkdtempSync(path.join(tmpdir(), "capsule-hosted-"));
  writeFileSync(path.join(serveDir, "index.html"), "<!doctype html>workspace");
  const server = await startRemoteServer({ serveDir, reach: "loopback", invoke: async (channel) => ({ channel }), subscribe: () => () => {}, ...options });
  cleanup.push(async () => { await server.stop(); rmSync(serveDir, { recursive: true, force: true }); });
  return server;
}

interface Reply { status: number; headers: Record<string, string | string[] | undefined>; body: string }
/** A bare request, so the test decides the Host and Origin a browser would send. */
function ask(server: RemoteServerHandle, input: { method?: string; path?: string; host?: string; headers?: Record<string, string>; body?: string }): Promise<Reply> {
  return new Promise((resolve, reject) => {
    request({ host: "127.0.0.1", port: server.port, method: input.method ?? "GET", path: input.path ?? "/pair", agent: false,
      headers: { host: input.host ?? `127.0.0.1:${server.port}`, ...input.headers } }, (response) => {
      let body = ""; response.on("data", (chunk) => { body += String(chunk); });
      response.on("end", () => resolve({ status: response.statusCode ?? 0, headers: response.headers, body }));
    }).on("error", reject).end(input.body);
  });
}
const tokenOf = (link: string) => /#pair=([^&]+)/u.exec(link)![1]!;
const pair = (server: RemoteServerHandle, origin: string | undefined, token: string, host?: string) =>
  ask(server, { method: "POST", host, headers: { "content-type": "application/json", ...(origin ? { origin } : {}) }, body: JSON.stringify({ token, label: "Browser" }) });
async function session(server: RemoteServerHandle, origin: string | undefined, scopes: IpcScope[] = ["read"]): Promise<string> {
  const reply = await pair(server, origin, tokenOf(server.pair(scopes)));
  expect(reply.status).toBe(200);
  return (JSON.parse(reply.body) as { token: string }).token;
}

/** Opens the socket, sends one first frame, and says what became of it. */
function dial(server: RemoteServerHandle, origin: string | undefined, first: object, host?: string): Promise<{ socket: WebSocket; ready?: Record<string, unknown>; closed?: number; refused?: number }> {
  return new Promise((resolve) => {
    const socket = new WebSocket(`ws://127.0.0.1:${server.port}/rpc`, { ...(origin ? { origin } : {}), ...(host ? { headers: { host } } : {}) });
    cleanup.push(() => socket.terminate());
    socket.on("unexpected-response", (_request, response) => { response.resume(); resolve({ socket, refused: response.statusCode }); });
    socket.on("error", () => {});
    socket.on("open", () => socket.send(JSON.stringify(first)));
    socket.on("close", (closed) => resolve({ socket, closed }));
    socket.once("message", (raw) => resolve({ socket, ready: JSON.parse(String(raw)) as Record<string, unknown> }));
  });
}
const preflight = (server: RemoteServerHandle, origin: string, extra: Record<string, string> = {}, host?: string) =>
  ask(server, { method: "OPTIONS", host, headers: { origin, "access-control-request-method": "POST", "access-control-request-headers": "content-type", ...extra } });

describe("the web app at cpcl.dev", () => {
  it("is refused everywhere while the setting is off", async () => {
    const server = await start();
    const link = server.pair(["read"]);
    for (const reply of [await preflight(server, HOSTED), await pair(server, HOSTED, tokenOf(link))]) {
      expect(reply.status).toBe(403);
      expect(reply.headers["access-control-allow-origin"]).toBeUndefined();
    }
    expect((await dial(server, HOSTED, { token: "any" })).refused).toBe(401);
    expect(server.hostedLink(link)).toBeUndefined();
    // Nothing above spent the link.
    expect(server.pairingOpenUntil(link)).toBeGreaterThan(Date.now());
  });

  it("answers exactly one origin when on", async () => {
    const server = await start({ hostedApp: true });
    const link = server.pair(["read"]);
    for (const origin of OTHER_ORIGINS) {
      for (const reply of [await preflight(server, origin), await pair(server, origin, tokenOf(link))]) {
        expect(reply.status, origin).toBe(403);
        expect(reply.headers["access-control-allow-origin"], origin).toBeUndefined();
      }
      expect((await dial(server, origin, { token: "any" })).refused, origin).toBe(401);
    }
    const reply = await pair(server, HOSTED, tokenOf(link));
    expect(reply.status).toBe(200);
    const opened = await dial(server, HOSTED, { token: (JSON.parse(reply.body) as { token: string }).token });
    expect(opened.ready).toMatchObject({ type: "ready", scopes: ["read"], protocol: 3, channelPosts: true });
    expect(server.sessions()).toMatchObject([{ hosted: true }]);
  });

  it("answers the preflight, and the private-network question only when asked", async () => {
    const server = await start({ hostedApp: true });
    const plain = await preflight(server, HOSTED);
    expect(plain.status).toBe(204);
    expect(plain.headers).toMatchObject({ "access-control-allow-origin": HOSTED, vary: "Origin", "access-control-allow-methods": "POST", "access-control-allow-headers": "content-type" });
    expect(plain.headers["access-control-allow-private-network"]).toBeUndefined();
    expect(plain.headers["access-control-allow-credentials"]).toBeUndefined();
    expect((await preflight(server, HOSTED, { "access-control-request-private-network": "true" })).headers["access-control-allow-private-network"]).toBe("true");
  });

  it("lets the page read why pairing failed", async () => {
    const server = await start({ hostedApp: true });
    const wrong = await pair(server, HOSTED, "not-a-token");
    const malformed = await ask(server, { method: "POST", headers: { origin: HOSTED }, body: "null" });
    expect([wrong.status, malformed.status]).toEqual([401, 400]);
    for (const reply of [wrong, malformed]) {
      expect(reply.headers).toMatchObject({ "access-control-allow-origin": HOSTED, vary: "Origin" });
      expect(reply.headers["access-control-allow-credentials"]).toBeUndefined();
    }
  });

  it("gets pairing and the socket, never this computer's files", async () => {
    const server = await start({ hostedApp: true });
    for (const target of ["/", "/index.html", "/pair"]) {
      const reply = await ask(server, { path: target, headers: { origin: HOSTED } });
      expect(reply.status, target).toBe(403);
      expect(reply.headers["access-control-allow-origin"], target).toBeUndefined();
    }
  });

  it("still refuses another name pointed at this computer", async () => {
    const server = await start({ hostedApp: true });
    const link = server.pair(["read"]);
    const host = `attacker.example:${server.port}`;
    expect((await preflight(server, HOSTED, {}, host)).status).toBe(403);
    expect((await pair(server, HOSTED, tokenOf(link), host)).status).toBe(403);
    expect((await dial(server, HOSTED, { token: "any" }, host)).refused).toBe(401);
  });

  it("keeps a session to the page it was paired from, both ways", async () => {
    const server = await start({ hostedApp: true });
    const hosted = await session(server, HOSTED);
    const own = await session(server, server.url);
    expect((await dial(server, server.url, { token: hosted })).closed).toBe(4401);
    expect((await dial(server, undefined, { token: hosted })).closed).toBe(4401);
    expect((await dial(server, HOSTED, { token: own })).closed).toBe(4401);
    expect((await dial(server, HOSTED, { token: hosted })).ready).toBeTruthy();
    expect((await dial(server, server.url, { token: own })).ready).toBeTruthy();
  });

  it("does not open a share link from the web app", async () => {
    const server = await start({ hostedApp: true, share: { resolve: () => ({ id: "g", sessionId: "s" }), invoke: async () => null, event: () => undefined } });
    expect((await dial(server, server.url, { share: "secret" })).ready).toBeTruthy();
    expect((await dial(server, HOSTED, { share: "secret" })).closed).toBe(4401);
  });

  it("enforces the permission on this computer, and allows control on loopback", async () => {
    const server = await start({ hostedApp: true });
    const ask = (socket: WebSocket, channel: string) => new Promise<{ error?: string }>((resolve) => {
      socket.once("message", (raw) => resolve(JSON.parse(String(raw)) as { error?: string }));
      socket.send(JSON.stringify({ id: 1, channel, args: [] }));
    });
    const reader = await dial(server, HOSTED, { token: await session(server, HOSTED) });
    expect((await ask(reader.socket, "sendMessage")).error).toBe("This device may not call sendMessage.");
    const controller = await dial(server, HOSTED, { token: await session(server, HOSTED, ["read", "control"]) });
    expect((await ask(controller.socket, "sendMessage")).error).toBeUndefined();
    expect((await ask(controller.socket, "updateSettings")).error).toBe("This device may not call updateSettings.");
  });

  it("refuses control over plain HTTP on the network", async () => {
    const server = await start({ hostedApp: true, reach: "network", addresses: () => ["192.0.2.10"] });
    const host = `192.0.2.10:${server.port}`;
    expect(() => server.pair(["read", "control"])).toThrow("HTTPS proxy");
    // Reading is allowed there, as it is for this computer's own page, but no link is offered: a browser blocks it.
    const link = server.pair(["read"]);
    expect(server.hostedLink(link)).toBeUndefined();
    expect((await pair(server, HOSTED, tokenOf(link), host)).status).toBe(200);
    expect(hostedControl(host, undefined, "127.0.0.1")).toBe(false);
    expect(hostedControl("127.0.0.1:5000", undefined, "192.0.2.20")).toBe(false);
    expect(hostedControl("capsule.example", undefined, "127.0.0.1")).toBe(false);
    expect(hostedControl("127.0.0.1:5000", undefined, "127.0.0.1")).toBe(true);
    expect(hostedControl("capsule.example", "https://capsule.example", "127.0.0.1")).toBe(true);
    expect(hostedControl("capsule.example", "https://capsule.example", "192.0.2.20")).toBe(false);
  });

  it("gives control through the configured HTTPS address", async () => {
    const server = await start({ hostedApp: true, publicUrl: "https://capsule.example" });
    const link = server.pair(["read", "control"]);
    expect(server.hostedLink(link)).toBe(`https://www.cpcl.dev/app#pair=${tokenOf(link)}&host=https://capsule.example`);
    const reply = await pair(server, HOSTED, tokenOf(link), "capsule.example");
    expect(reply.status).toBe(200);
    const { token } = JSON.parse(reply.body) as { token: string };
    expect((await dial(server, HOSTED, { token }, "capsule.example")).ready).toMatchObject({ scopes: ["read", "control"] });
  });

  it("never takes the website for this computer's own address", () => {
    for (const site of ["https://www.cpcl.dev", "https://cpcl.dev"]) expect(() => publicOrigin(site)).toThrow("not cpcl.dev");
  });

  it("offers the same one-time token for both pages", async () => {
    const server = await start({ hostedApp: true });
    const link = server.pair(["read"]);
    const hosted = server.hostedLink(link)!;
    expect(hosted).toBe(`https://www.cpcl.dev/app#pair=${tokenOf(link)}&host=http://127.0.0.1:${server.port}`);
    expect(new URL(hosted).search).toBe("");
    expect(server.pairingOpenUntil(hosted)).toBe(server.pairingOpenUntil(link));
    await pair(server, HOSTED, tokenOf(link));
    expect((await pair(server, server.url, tokenOf(link))).status).toBe(401);
  });

  it("ends hosted sessions at once when turned off, and leaves the others", async () => {
    const server = await start({ hostedApp: true });
    const hostedToken = await session(server, HOSTED);
    const hosted = await dial(server, HOSTED, { token: hostedToken });
    const own = await dial(server, server.url, { token: await session(server, server.url) });
    const closed = new Promise<number>((resolve) => hosted.socket.once("close", resolve));
    server.setHostedApp(false);
    expect(await closed).toBe(4401);
    expect(own.socket.readyState).toBe(WebSocket.OPEN);
    expect(server.sessions()).toHaveLength(1);
    expect((await dial(server, HOSTED, { token: hostedToken })).refused).toBe(401);
    // On again is a new permission, not the old session back.
    server.setHostedApp(true);
    expect((await dial(server, HOSTED, { token: hostedToken })).closed).toBe(4401);
  });
});
