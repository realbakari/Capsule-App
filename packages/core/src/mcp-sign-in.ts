import { createHash, randomBytes } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { Readable } from "node:stream";
import { auth, extractWWWAuthenticateParams, type OAuthClientProvider, type OAuthDiscoveryState } from "@modelcontextprotocol/sdk/client/auth.js";
import type { OAuthClientInformationMixed, OAuthTokens } from "@modelcontextprotocol/sdk/shared/auth.js";
import type { AcpMcpServer } from "@capsule/acp";
import { CAPSULE_KEYCHAIN_SERVICE, type KeychainAdapter } from "./keychain.js";

/**
 * Signing in to a tool server that asks for it, once for every agent.
 *
 * The person signs in in their own browser. The sign-in is kept with
 * Capsule's other secrets, and an agent is given an address on this computer
 * instead: Capsule adds the sign-in to what the agent sends and passes it on.
 * So no agent holds the token, and one that expires is renewed under a
 * session that is already running.
 */

/** The addresses signed in to. Not secret, and needed before the secrets are read. */
const SIGNED_IN = "mcp.signedIn";
/** A server that hands out a new renewal token each time has spent the old one, so quitting waits this long for the new one. */
const RENEWAL_WAIT_MS = 2_000;
const WAIT_MS = 5 * 60_000;
/** Renewed this long before it ends, so a request on its way does not arrive late. */
const EARLY_MS = 60_000;
const BODY_LIMIT = 16 * 1024 * 1024;
/** What a server says when the sign-in itself is no good, so trying it again cannot help. */
const REFUSED = new Set(["InvalidGrantError", "InvalidClientError", "UnauthorizedClientError"]);
const PASSED_ON = ["content-type", "accept", "mcp-session-id", "mcp-protocol-version", "last-event-id"];
const PASSED_BACK = ["content-type", "mcp-session-id", "mcp-protocol-version"];

interface SignIn { client?: OAuthClientInformationMixed; tokens?: OAuthTokens; expiresAt?: number; discovery?: OAuthDiscoveryState }

export interface McpSignInHost {
  keychain: KeychainAdapter;
  readSetting(key: string): string | undefined;
  writeSetting(key: string, value: string): void;
  /** Opens a page in the person's own browser. */
  openPage?: (url: string) => void;
  /** Which servers are signed in to has changed. */
  changed(): void;
  log(message: string): void;
}

type HttpServer = Extract<AcpMcpServer, { type: "http" }>;

export class McpSignIn {
  private readonly waiting = new Map<string, AbortController>();
  private readonly renewing = new Map<string, Promise<string | undefined>>();
  private readonly passes = new Map<string, HttpServer>();
  private proxy?: { server: Server; port: number };

  constructor(private readonly host: McpSignInHost) {}

  /** The local address has to be known before an agent can be given it. */
  async start(): Promise<void> {
    const server = createServer((request, response) => {
      void this.pass(request, response).catch((error: unknown) => {
        this.host.log(`A tool server's request could not be passed on: ${String(error)}`);
        if (response.headersSent) response.destroy(); else reply(response, 502, { error: "The tool server could not be reached." });
      });
    });
    await listen(server);
    server.unref();
    this.proxy = { server, port: (server.address() as AddressInfo).port };
  }

  async stop(): Promise<void> {
    for (const waiting of this.waiting.values()) waiting.abort();
    this.passes.clear();
    let late: NodeJS.Timeout | undefined;
    await Promise.race([Promise.allSettled(this.renewing.values()), new Promise((done) => { late = setTimeout(done, RENEWAL_WAIT_MS); })]);
    clearTimeout(late);
    const { server } = this.proxy ?? {};
    this.proxy = undefined;
    server?.closeAllConnections();
    await new Promise<void>((done) => server ? server.close(() => done()) : done());
  }

  signedIn(url: string): boolean { return this.addresses().includes(url); }

  /** Resolves once the person has signed in in their browser, or has called it off. */
  async signIn(url: string): Promise<void> {
    if (!this.host.openPage) throw new Error("Sign in from the desktop app.");
    if (!isSafe(new URL(url))) throw new Error("This server’s address is not secure, so anyone on the way could take the sign-in. Use its https address.");
    this.waiting.get(url)?.abort();
    const abort = new AbortController();
    this.waiting.set(url, abort);
    const state = randomBytes(24).toString("base64url");
    const back = await waitForReturn(state, AbortSignal.any([abort.signal, AbortSignal.timeout(WAIT_MS)]));
    let verifier = "";
    const kept: SignIn = {};
    const provider = this.provider(kept, back.address, {
      state: () => state,
      saveCodeVerifier: (value) => { verifier = value; },
      codeVerifier: () => verifier,
      redirectToAuthorization: (page) => {
        // The server names this page, so it could name anything the system opens.
        if (!isSafe(page)) throw new Error("This server’s sign-in page is not a secure web page, so Capsule did not open it.");
        this.host.openPage!(page.href);
      },
    });
    try {
      // The refusal itself can name where to sign in and what to ask for.
      const refusal = await fetch(url, { method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream" }, body: "{}", signal: abort.signal, redirect: "error" });
      await refusal.body?.cancel();
      const { resourceMetadataUrl, scope } = extractWWWAuthenticateParams(refusal);
      await auth(provider, { serverUrl: url, resourceMetadataUrl, scope });
      await auth(provider, { serverUrl: url, authorizationCode: await back.code });
      if (!abort.signal.aborted) await this.save(url, kept);
    } catch (error) {
      if (abort.signal.aborted) return;
      throw plainError(error, url);
    } finally {
      back.close();
      if (this.waiting.get(url) === abort) this.waiting.delete(url);
    }
  }

  /** Stops waiting for the browser, and forgets a sign-in there is. */
  async signOut(url: string): Promise<void> {
    this.waiting.get(url)?.abort();
    if (!this.signedIn(url)) return;
    await this.host.keychain.delete(CAPSULE_KEYCHAIN_SERVICE, account(url));
    this.setAddresses(this.addresses().filter((address) => address !== url));
  }

  /** The token for one address, renewed first when it is about to end. */
  async token(url: string, rejected?: string): Promise<string | undefined> {
    const kept = await this.load(url);
    const token = kept?.tokens?.access_token;
    if (!kept || !token) return undefined;
    const ending = kept.expiresAt !== undefined && Date.now() > kept.expiresAt - EARLY_MS;
    if (rejected === undefined ? !ending : token !== rejected) return token;
    // Two requests at once must not both spend the same renewal.
    const running = this.renewing.get(url) ?? this.renew(url, kept).finally(() => this.renewing.delete(url));
    this.renewing.set(url, running);
    return running;
  }

  /** The same server at an address on this computer, for as long as one agent runs. */
  offer(server: HttpServer): { server: HttpServer; dispose(): void } | undefined {
    if (!this.proxy || !this.signedIn(server.url)) return undefined;
    // A token the person wrote in the settings file is the one they mean.
    if (server.headers?.some(({ name }) => name.toLowerCase() === "authorization")) return undefined;
    const key = `Bearer ${randomBytes(24).toString("base64url")}`;
    this.passes.set(key, server);
    return {
      server: { ...server, url: `http://127.0.0.1:${this.proxy.port}/mcp`, headers: [{ name: "Authorization", value: key }] },
      dispose: () => { this.passes.delete(key); },
    };
  }

  private async pass(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const target = this.passes.get(request.headers.authorization ?? "");
    if (request.headers.origin || request.headers.host !== `127.0.0.1:${this.proxy?.port}`) { reply(response, 403, { error: "Only an agent on this computer may use this." }); return; }
    if (!target) { reply(response, 401, { error: "Unauthorized" }); return; }
    if (!["GET", "POST", "DELETE"].includes(request.method ?? "")) { reply(response, 405, { error: "Use GET, POST or DELETE." }); return; }
    const body = request.method === "POST" ? await readBody(request) : undefined;
    const abort = new AbortController();
    response.on("close", () => abort.abort());
    const send = (token: string) => {
      const headers = new Headers((target.headers ?? []).map(({ name, value }) => [name, value] as [string, string]));
      for (const name of PASSED_ON) { const value = request.headers[name]; if (typeof value === "string") headers.set(name, value); }
      headers.set("authorization", `Bearer ${token}`);
      // The token is for this address alone, so it never follows the server elsewhere.
      return fetch(target.url, { method: request.method, headers, body, signal: abort.signal, redirect: "error" });
    };
    let token = await this.token(target.url);
    let answer = token ? await send(token) : undefined;
    if (token && answer?.status === 401) {
      await answer.body?.cancel();
      token = await this.token(target.url, token);
      answer = token ? await send(token) : undefined;
    }
    if (!answer || answer.status === 401) {
      await answer?.body?.cancel();
      // Passed on as it is, the refusal would send the agent looking for a sign-in page on this computer.
      const id = requestId(body);
      if (id === undefined) { response.writeHead(body ? 202 : 405).end(); return; }
      const message = this.signedIn(target.url)
        ? `Capsule could not renew its sign-in to ${target.name} just now. Try again shortly.`
        : `Capsule is no longer signed in to ${target.name}. The person can sign in again under Settings › Tools (MCP).`;
      reply(response, 200, { jsonrpc: "2.0", id, error: { code: -32001, message } });
      return;
    }
    const headers: Record<string, string> = { "cache-control": "no-store" };
    for (const name of PASSED_BACK) { const value = answer.headers.get(name); if (value) headers[name] = value; }
    response.writeHead(answer.status, headers);
    if (!answer.body) { response.end(); return; }
    response.flushHeaders();
    Readable.fromWeb(answer.body as import("node:stream/web").ReadableStream).on("error", () => response.destroy()).pipe(response);
  }

  private async renew(url: string, kept: SignIn): Promise<string | undefined> {
    if (!kept.tokens?.refresh_token) { await this.signOut(url); return undefined; }
    const provider = this.provider(kept, "http://127.0.0.1/callback", {
      saveCodeVerifier: () => undefined, codeVerifier: () => "",
      redirectToAuthorization: () => { throw new Error("The server did not renew the sign-in."); },
    });
    try {
      await auth(provider, { serverUrl: url });
      // Signed out while it was being renewed, which stands.
      if (!this.signedIn(url)) return undefined;
      await this.save(url, kept);
      return kept.tokens.access_token;
    } catch (error) {
      this.host.log(`A tool server's sign-in could not be renewed: ${error instanceof Error ? error.name : "unknown error"}`);
      // The server said no. Not reaching it says nothing, so that sign-in is kept for the next try.
      if (error instanceof Error && REFUSED.has(error.name)) await this.signOut(url);
      return undefined;
    }
  }

  private provider(kept: SignIn, redirectUrl: string, own: Pick<OAuthClientProvider, "state" | "saveCodeVerifier" | "codeVerifier" | "redirectToAuthorization">): OAuthClientProvider {
    return {
      redirectUrl,
      clientMetadata: {
        client_name: "Capsule", redirect_uris: [redirectUrl], grant_types: ["authorization_code", "refresh_token"],
        response_types: ["code"], token_endpoint_auth_method: "none",
      },
      clientInformation: () => kept.client,
      saveClientInformation: (client) => { kept.client = client; },
      tokens: () => kept.tokens,
      saveTokens: (tokens) => {
        // A server may leave the renewal token out when it has not changed.
        kept.tokens = { ...tokens, refresh_token: tokens.refresh_token ?? kept.tokens?.refresh_token };
        kept.expiresAt = tokens.expires_in === undefined ? undefined : Date.now() + tokens.expires_in * 1000;
      },
      discoveryState: () => kept.discovery,
      saveDiscoveryState: (discovery) => { kept.discovery = discovery; },
      ...own,
    };
  }

  private async load(url: string): Promise<SignIn | undefined> {
    const stored = await this.host.keychain.get(CAPSULE_KEYCHAIN_SERVICE, account(url));
    try { return stored ? JSON.parse(stored) as SignIn : undefined; } catch { return undefined; }
  }

  private async save(url: string, kept: SignIn): Promise<void> {
    await this.host.keychain.set(CAPSULE_KEYCHAIN_SERVICE, account(url), JSON.stringify(kept));
    if (!this.signedIn(url)) this.setAddresses([...this.addresses(), url]);
  }

  private addresses(): string[] {
    try {
      const saved: unknown = JSON.parse(this.host.readSetting(SIGNED_IN) ?? "[]");
      return Array.isArray(saved) ? saved.filter((item): item is string => typeof item === "string") : [];
    } catch { return []; }
  }

  private setAddresses(addresses: string[]): void {
    this.host.writeSetting(SIGNED_IN, JSON.stringify(addresses));
    this.host.changed();
  }
}

const account = (url: string) => `mcp:${createHash("sha256").update(url).digest("hex")}`;
const listen = (server: Server) => new Promise<void>((done, fail) => { server.once("error", fail); server.listen(0, "127.0.0.1", () => done()); });

/** An encrypted address, or one on this computer. */
function isSafe(url: URL): boolean {
  return url.protocol === "https:" || (url.protocol === "http:" && ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname));
}

function reply(response: ServerResponse, status: number, body: unknown): void {
  response.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" });
  response.end(JSON.stringify(body));
}

async function readBody(request: IncomingMessage): Promise<Buffer<ArrayBuffer>> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    size += (chunk as Buffer).length;
    if (size > BODY_LIMIT) throw new Error("The request is too large.");
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks) as Buffer<ArrayBuffer>;
}

/** Undefined for a message that expects no answer. */
function requestId(body: Buffer | undefined): string | number | undefined {
  try {
    const { id } = JSON.parse(body?.toString("utf8") ?? "") as { id?: unknown };
    return typeof id === "string" || typeof id === "number" ? id : undefined;
  } catch { return undefined; }
}

/** An address on this computer the sign-in page comes back to, once, with the state it was given. */
async function waitForReturn(state: string, signal: AbortSignal): Promise<{ address: string; code: Promise<string>; close(): void }> {
  let settle!: { done(code: string): void; fail(error: Error): void };
  const code = new Promise<string>((done, fail) => { settle = { done, fail }; });
  // It can be settled before anyone waits for it.
  code.catch(() => undefined);
  const server = createServer((request, response) => {
    const url = new URL(request.url ?? "/", "http://127.0.0.1");
    const page = (status: number, text: string) => {
      response.writeHead(status, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'" });
      response.end(`<!doctype html><meta charset="utf-8"><meta name="color-scheme" content="light dark"><title>Capsule</title><body style="font:1rem system-ui;display:grid;place-content:center;min-height:90vh;margin:0"><p>${text}</p>`);
    };
    if (url.pathname !== "/callback" || url.searchParams.get("state") !== state) { page(404, "This page is not part of a sign-in."); return; }
    const given = url.searchParams.get("code");
    if (given) { page(200, "Signed in. Close this tab and go back to Capsule."); settle.done(given); return; }
    page(200, "Not signed in. Close this tab and go back to Capsule.");
    settle.fail(new Error(url.searchParams.get("error") === "access_denied" ? "The sign-in was declined in the browser." : "The server did not complete the sign-in."));
  });
  await listen(server);
  const stopped = () => settle.fail(new Error((signal.reason as Error | undefined)?.name === "TimeoutError" ? "Nobody signed in within five minutes. Try again." : "The sign-in was cancelled."));
  if (signal.aborted) stopped(); else signal.addEventListener("abort", stopped, { once: true });
  return {
    address: `http://127.0.0.1:${(server.address() as AddressInfo).port}/callback`, code,
    close: () => { signal.removeEventListener("abort", stopped); server.close(); server.closeIdleConnections(); },
  };
}

function plainError(error: unknown, url: string): Error {
  const message = error instanceof Error ? error.message : String(error);
  if (/dynamic client registration/iu.test(message)) {
    return new Error(`${new URL(url).host} does not let apps sign in by themselves. Create a token there and add it under headers in your settings file.`);
  }
  return new Error(message.length > 300 ? `${message.slice(0, 300)}…` : message);
}
