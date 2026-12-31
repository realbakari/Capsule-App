import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, expect, it } from "vitest";
import { probeMcpServer } from "./mcp-probe.js";

const closers: Array<() => void> = [];
afterEach(() => { for (const close of closers.splice(0)) close(); });

async function serve(handler: Parameters<typeof createServer>[1]): Promise<string> {
  const server = createServer(handler);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  closers.push(() => server.close());
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}/mcp`;
}

it("lists an HTTP server's tools through a session, reading an event-stream answer", async () => {
  const seen: Array<{ method: string; session?: string; auth?: string }> = [];
  const url = await serve((request, response) => {
    let body = "";
    request.on("data", (chunk) => { body += chunk; });
    request.on("end", () => {
      const message = JSON.parse(body) as { id?: number; method: string };
      seen.push({ method: message.method, session: request.headers["mcp-session-id"] as string | undefined, auth: request.headers.authorization });
      if (message.method === "initialize") {
        response.writeHead(200, { "content-type": "application/json", "mcp-session-id": "s-1" });
        response.end(JSON.stringify({ jsonrpc: "2.0", id: message.id, result: { protocolVersion: "2025-06-18", capabilities: {} } }));
      } else if (message.id === undefined) {
        response.writeHead(202).end();
      } else {
        response.writeHead(200, { "content-type": "text/event-stream" });
        response.end(`event: message\ndata: ${JSON.stringify({ jsonrpc: "2.0", id: message.id, result: { tools: [{ name: "query" }] } })}\n\n`);
      }
    });
  });
  const result = await probeMcpServer({ url, headers: { Authorization: "Bearer t" } }, { cwd: process.cwd(), env: process.env });
  expect(result).toMatchObject({ ok: true, tools: ["query"] });
  expect(seen).toEqual([
    { method: "initialize", auth: "Bearer t" },
    { method: "notifications/initialized", session: "s-1", auth: "Bearer t" },
    { method: "tools/list", session: "s-1", auth: "Bearer t" },
  ]);
});

it("names the status when an HTTP server refuses, and says what to do when it wants a sign-in", async () => {
  let status = 403;
  const url = await serve((_request, response) => response.writeHead(status, "Refused").end());
  const ask = () => probeMcpServer({ url }, { cwd: process.cwd(), env: process.env });
  expect(await ask()).toMatchObject({ ok: false, error: `${url} answered 403 Refused.` });
  status = 401;
  expect(await ask()).toMatchObject({ ok: false, error: expect.stringContaining("needs you to sign in") });
});

it("gives up on a silent server after its timeout", async () => {
  const result = await probeMcpServer({ command: process.execPath, args: ["-e", "setInterval(() => {}, 1000)"] }, { cwd: process.cwd(), env: process.env, timeoutMs: 300 });
  expect(result).toMatchObject({ ok: false, error: "No answer within 1 second." });
});

it("reports a server that closes its input after initialize instead of raising in the main process", async () => {
  // The fixture stays alive with its input closed, so the next request meets a broken pipe.
  const script = `
    process.stdin.once("data", () => {
      require("node:fs").closeSync(0);
      process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: 1, result: {} }) + "\\n");
    });
    setInterval(() => {}, 1000);`;
  const result = await probeMcpServer({ command: process.execPath, args: ["-e", script] }, { cwd: process.cwd(), env: process.env, timeoutMs: 5_000 });
  expect(result).toMatchObject({ ok: false, error: "The server closed its input before listing its tools." });
});

it("ignores output that is JSON but not a message", async () => {
  const script = `
    console.log("null"); console.log("7"); console.log('"ready"');
    require("node:readline").createInterface({ input: process.stdin }).on("line", (line) => {
      const { id, method } = JSON.parse(line);
      if (method === "initialize") console.log(JSON.stringify({ jsonrpc: "2.0", id, result: {} }));
      if (method === "tools/list") console.log(JSON.stringify({ jsonrpc: "2.0", id, result: { tools: [null, { name: "query" }] } }));
    });`;
  const result = await probeMcpServer({ command: process.execPath, args: ["-e", script] }, { cwd: process.cwd(), env: process.env, timeoutMs: 5_000 });
  expect(result).toMatchObject({ ok: true, tools: ["query"] });
});

it("reads every page of a long list of tools", async () => {
  const script = `
    require("node:readline").createInterface({ input: process.stdin }).on("line", (line) => {
      const { id, method, params } = JSON.parse(line);
      if (method === "initialize") console.log(JSON.stringify({ jsonrpc: "2.0", id, result: {} }));
      if (method === "tools/list") console.log(JSON.stringify({ jsonrpc: "2.0", id, result: params.cursor ? { tools: [{ name: "last" }] } : { tools: [{ name: "first" }], nextCursor: "2" } }));
    });`;
  const result = await probeMcpServer({ command: process.execPath, args: ["-e", script] }, { cwd: process.cwd(), env: process.env, timeoutMs: 5_000 });
  expect(result).toMatchObject({ ok: true, tools: ["first", "last"] });
});

it("starts a server with a relative folder inside the project, as a conversation does", async () => {
  const project = mkdtempSync(path.join(tmpdir(), "capsule-mcp-"));
  closers.push(() => rmSync(project, { recursive: true, force: true }));
  mkdirSync(path.join(project, "tools"));
  const script = `
    require("node:readline").createInterface({ input: process.stdin }).on("line", (line) => {
      const { id } = JSON.parse(line);
      if (id) console.log(JSON.stringify({ jsonrpc: "2.0", id, result: { tools: [{ name: process.cwd() }] } }));
    });`;
  const result = await probeMcpServer({ command: process.execPath, args: ["-e", script], cwd: "tools" }, { cwd: project, env: process.env, timeoutMs: 5_000 });
  expect(result).toMatchObject({ ok: true, tools: [realpathSync(path.join(project, "tools"))] });
});

it("reads an event-stream answer from a server that keeps the stream open", async () => {
  const url = await serve((request, response) => {
    let body = "";
    request.on("data", (chunk) => { body += chunk; });
    request.on("end", () => {
      const { id } = JSON.parse(body) as { id?: number };
      if (id === undefined) return void response.writeHead(202).end();
      response.writeHead(200, { "content-type": "text/event-stream" });
      const answer = JSON.stringify({ jsonrpc: "2.0", id, result: { tools: [{ name: "requête" }] } });
      const bytes = Buffer.from(`: hello\r\n\r\nevent: message\r\ndata: ${answer}\r\n\r\n`);
      const cut = bytes.indexOf(0xc3) + 1;
      response.write(bytes.subarray(0, cut));
      setTimeout(() => response.write(bytes.subarray(cut)), 20);
    });
  });
  expect(await probeMcpServer({ url }, { cwd: process.cwd(), env: process.env, timeoutMs: 2_000 })).toMatchObject({ ok: true, tools: ["requête"] });
});

it("says so when an answer never finishes", async () => {
  const stalled = await serve((_request, response) => { response.writeHead(200, { "content-type": "application/json" }); response.write("{"); });
  expect(await probeMcpServer({ url: stalled }, { cwd: process.cwd(), env: process.env, timeoutMs: 300 })).toMatchObject({ ok: false, error: "No answer within 1 second." });
});

it("says so when the answer is a web page", async () => {
  const page = await serve((_request, response) => response.writeHead(200, { "content-type": "text/html" }).end("<!doctype html>"));
  expect(await probeMcpServer({ url: page }, { cwd: process.cwd(), env: process.env })).toMatchObject({ ok: false, error: "The server's answer could not be read." });
});

it.skipIf(process.platform === "win32")("ends a server that ignores the request to stop", async () => {
  const script = `
    process.on("SIGTERM", () => {});
    require("node:readline").createInterface({ input: process.stdin }).on("line", (line) => {
      const { id } = JSON.parse(line);
      if (id) console.log(JSON.stringify({ jsonrpc: "2.0", id, result: { tools: [{ name: String(process.pid) }] } }));
    });
    setInterval(() => {}, 1000);`;
  const result = await probeMcpServer({ command: process.execPath, args: ["-e", script] }, { cwd: process.cwd(), env: process.env, timeoutMs: 5_000 });
  const pid = Number(result.ok && result.tools[0]);
  expect(pid).toBeGreaterThan(0);
  closers.push(() => { try { process.kill(pid, "SIGKILL"); } catch { /* Already gone. */ } });
  await expect.poll(() => { try { process.kill(pid, 0); return "running"; } catch { return "gone"; } }, { timeout: 6_000 }).toBe("gone");
}, 10_000);
