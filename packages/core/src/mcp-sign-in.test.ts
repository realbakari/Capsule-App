import { createServer, type IncomingMessage } from "node:http";
import { mkdtempSync, rmSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, expect, it } from "vitest";
import { CapsuleEngine } from "./engine.js";
import { McpSignIn } from "./mcp-sign-in.js";

const closers: Array<() => unknown> = [];
afterEach(async () => { for (const close of closers.splice(0).reverse()) await close(); });

const text = async (request: IncomingMessage) => { let body = ""; for await (const chunk of request) body += String(chunk); return body; };

/** A tool server that also signs people in. `renews` is what it says to a renewal. */
async function toolServer(options: { registers?: boolean; expiresIn?: number; page?: string } = {}) {
  const seen = { grants: [] as string[], headers: [] as IncomingMessage["headers"][], redirects: [] as string[] };
  const state = { valid: "", refusal: undefined as string | undefined, count: 0 };
  const server = createServer(async (request, response) => {
    const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const json = (status: number, body: unknown, headers = {}) => { response.writeHead(status, { "content-type": "application/json", ...headers }); response.end(JSON.stringify(body)); };
    const url = new URL(request.url!, origin);
    // Named only in the refusal, as a server behind a shared address does it.
    if (url.pathname === "/elsewhere/resource") return json(200, { resource: `${origin}/mcp`, authorization_servers: [origin] });
    if (url.pathname.startsWith("/.well-known/oauth-authorization-server")) {
      return json(200, { issuer: origin, authorization_endpoint: options.page ?? `${origin}/authorize`, token_endpoint: `${origin}/token`, response_types_supported: ["code"], code_challenge_methods_supported: ["S256"],
        ...(options.registers === false ? {} : { registration_endpoint: `${origin}/register` }) });
    }
    if (url.pathname === "/register") { const body = JSON.parse(await text(request)) as { redirect_uris: string[] }; seen.redirects.push(...body.redirect_uris); return json(201, { ...body, client_id: "capsule-1" }); }
    if (url.pathname === "/token") {
      const form = new URLSearchParams(await text(request));
      seen.grants.push(form.get("grant_type")!);
      if (form.get("grant_type") === "refresh_token" && state.refusal) return json(state.refusal === "server_error" ? 500 : 400, { error: state.refusal, error_description: "gone" });
      if (form.get("grant_type") === "authorization_code" && !form.get("code_verifier")) return json(400, { error: "invalid_grant" });
      state.valid = `access-${++state.count}`;
      // The renewal token comes once, as some servers do it.
      return json(200, { access_token: state.valid, token_type: "Bearer", expires_in: options.expiresIn ?? 3600, ...(state.count === 1 ? { refresh_token: "renew-1" } : {}) });
    }
    if (request.headers.authorization !== `Bearer ${state.valid}`) return json(401, { error: "unauthorized" }, { "www-authenticate": `Bearer resource_metadata="${origin}/elsewhere/resource", scope="charts:read"` });
    seen.headers.push(request.headers);
    const message = JSON.parse(await text(request)) as { id: number };
    response.writeHead(200, { "content-type": "text/event-stream", "mcp-session-id": "s-1" });
    response.write(`data: ${JSON.stringify({ jsonrpc: "2.0", id: message.id, result: { ok: true } })}\n\n`);
    setTimeout(() => response.end(), 50);
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  closers.push(() => { server.closeAllConnections(); server.close(); });
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/mcp`, seen, state };
}

/** The person's browser: it goes to the page, agrees, and comes back. */
async function signer(browse: (page: URL, back: URL) => unknown = (_page, back) => fetch(back)) {
  const secrets = new Map<string, string>(), settings = new Map<string, string>(), pages: string[] = [];
  const signIn = new McpSignIn({
    keychain: { get: async (_service, name) => secrets.get(name), set: async (_service, name, value) => { secrets.set(name, value); }, delete: async (_service, name) => { secrets.delete(name); } },
    readSetting: (key) => settings.get(key), writeSetting: (key, value) => { settings.set(key, value); },
    openPage: (href) => {
      pages.push(href);
      const page = new URL(href), back = new URL(page.searchParams.get("redirect_uri")!);
      back.searchParams.set("state", page.searchParams.get("state")!);
      back.searchParams.set("code", "code-1");
      void browse(page, back);
    },
    changed: () => undefined, log: () => undefined,
  });
  await signIn.start();
  closers.push(() => signIn.stop());
  const agent = (url: string) => {
    const pass = signIn.offer({ type: "http", name: "tracker", url, headers: [{ name: "X-Team", value: "harbor" }] })!;
    const call = (headers: Record<string, string> = {}) => fetch(pass.server.url, {
      method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream", ...Object.fromEntries(pass.server.headers!.map(({ name, value }) => [name, value])), ...headers },
      body: JSON.stringify({ jsonrpc: "2.0", id: 7, method: "tools/list" }),
    });
    return { ...pass, call };
  };
  return { signIn, secrets, settings, pages, agent };
}

it("signs in once in the browser and passes an agent's requests on without giving it the token", async () => {
  const tools = await toolServer(), f = await signer();
  await f.signIn.signIn(tools.url);
  expect(f.signIn.signedIn(tools.url)).toBe(true);
  const asked = new URL(f.pages[0]!).searchParams;
  expect([asked.get("code_challenge_method"), asked.get("scope")]).toEqual(["S256", "charts:read"]);
  const { server, call, dispose } = f.agent(tools.url);
  expect(JSON.stringify(server)).not.toContain("access-1");
  expect(JSON.stringify([...f.settings])).not.toContain("access-1");
  const answer = await call();
  expect([answer.status, answer.headers.get("mcp-session-id"), await answer.text()]).toEqual([200, "s-1", expect.stringContaining('"ok":true')]);
  expect(tools.seen.headers[0]).toMatchObject({ authorization: "Bearer access-1", "x-team": "harbor" });
  // Only the agent it was made for, on this computer, and only while it runs.
  expect((await call({ authorization: "Bearer guess" })).status).toBe(401);
  expect((await call({ origin: "https://example.com" })).status).toBe(403);
  dispose();
  expect((await call()).status).toBe(401);
});

it("renews a sign-in under a running agent, once for requests that arrive together", async () => {
  const tools = await toolServer({ expiresIn: 30 }), f = await signer();
  await f.signIn.signIn(tools.url);
  const { call } = f.agent(tools.url);
  expect((await Promise.all([call(), call()])).map((answer) => answer.status)).toEqual([200, 200]);
  expect(tools.seen.grants).toEqual(["authorization_code", "refresh_token"]);
  // The server left the renewal token out the second time, which keeps the first.
  tools.state.valid = "ended-early";
  expect((await call()).status).toBe(200);
  expect(tools.seen.grants.filter((grant) => grant === "refresh_token").length).toBeGreaterThan(1);
});

it.each(["invalid_grant", "invalid_client"])("says that the person has to sign in again, in the agent's own protocol, once the server answers a renewal with %s", async (refusal) => {
  const tools = await toolServer(), f = await signer();
  await f.signIn.signIn(tools.url);
  const { call } = f.agent(tools.url);
  tools.state.valid = "revoked";
  tools.state.refusal = "server_error";
  // A server in trouble has not ended the sign-in.
  expect(await (await call()).json()).toMatchObject({ error: { message: expect.stringContaining("Try again shortly") } });
  expect(f.signIn.signedIn(tools.url)).toBe(true);
  tools.state.refusal = refusal;
  const answer = await call();
  expect([answer.status, await answer.json()]).toEqual([200, { jsonrpc: "2.0", id: 7, error: { code: -32001, message: expect.stringContaining("sign in again") } }]);
  expect(f.signIn.signedIn(tools.url)).toBe(false);
  expect(f.secrets.size).toBe(0);
});

it("ignores a return that is not from the page it opened, and stops when the person calls it off", async () => {
  const tools = await toolServer();
  const forged: number[] = [];
  const f = await signer(async (_page, back) => {
    const wrong = new URL(back); wrong.searchParams.set("state", "guess");
    forged.push((await fetch(wrong)).status);
    await f.signIn.signOut(tools.url);
  });
  await f.signIn.signIn(tools.url);
  expect(forged).toEqual([404]);
  expect(f.signIn.signedIn(tools.url)).toBe(false);
  const declined = await signer((_page, back) => { back.searchParams.delete("code"); back.searchParams.set("error", "access_denied"); return fetch(back); });
  await expect(declined.signIn.signIn(tools.url)).rejects.toThrow("declined in the browser");
});

it("opens only a web page, asks only over a safe connection, and says what to do when apps cannot sign in", async () => {
  const f = await signer();
  await expect(f.signIn.signIn((await toolServer({ page: "file:///etc/hosts" })).url)).rejects.toThrow();
  expect(f.pages).toEqual([]);
  await expect(f.signIn.signIn("http://tools.example.com/mcp")).rejects.toThrow("not secure");
  await expect(f.signIn.signIn((await toolServer({ registers: false })).url)).rejects.toThrow("Create a token");
});

it("leaves a server alone that has a token in the settings file, or that nobody signed in to", async () => {
  const tools = await toolServer(), f = await signer();
  expect(f.signIn.offer({ type: "http", name: "t", url: tools.url, headers: [] })).toBeUndefined();
  await f.signIn.signIn(tools.url);
  expect(f.signIn.offer({ type: "http", name: "t", url: tools.url, headers: [{ name: "authorization", value: "Bearer mine" }] })).toBeUndefined();
  await f.signIn.signOut(tools.url);
  expect([f.signIn.signedIn(tools.url), f.secrets.size]).toEqual([false, 0]);
});

it("tests a server with the sign-in it keeps, renews one that ended early, and forgets it with the server", async () => {
  const tools = await toolServer();
  const dir = mkdtempSync(path.join(tmpdir(), "capsule-mcp-sign-in-"));
  const engine = new CapsuleEngine({ databasePath: path.join(dir, "state.sqlite"), userDataDir: dir, configDir: path.join(dir, "config"), autoConnect: false, openPage: (href) => {
    const page = new URL(href), back = new URL(page.searchParams.get("redirect_uri")!);
    back.search = String(new URLSearchParams({ state: page.searchParams.get("state")!, code: "code-1" }));
    void fetch(back);
  } });
  await engine.start();
  closers.push(async () => { await engine.stop(); rmSync(dir, { recursive: true, force: true }); });
  await engine.addMcpServer({ name: "tracker", server: { url: tools.url } });
  expect(await engine.testMcpServer({ name: "tracker" })).toMatchObject({ ok: false, signIn: true });
  const signedIn = await engine.signInToMcpServer({ name: "tracker" });
  expect(signedIn.mcpServers).toMatchObject([{ name: "tracker", signedIn: true }]);
  tools.state.valid = "ended-early";
  await engine.testMcpServer({ name: "tracker" });
  expect(tools.seen.headers.at(-1)?.authorization).toBe("Bearer access-2");
  tools.state.valid = "revoked";
  tools.state.refusal = "invalid_grant";
  expect(await engine.testMcpServer({ name: "tracker" })).toMatchObject({ ok: false, signIn: true });
  tools.state.refusal = undefined;
  await engine.signInToMcpServer({ name: "tracker" });
  await engine.removeMcpServer("tracker");
  await engine.addMcpServer({ name: "again", server: { url: tools.url } });
  expect((await engine.getConfigSnapshot()).mcpServers[0]!.signedIn).toBeUndefined();
});
