import { createReadStream, existsSync, statSync } from "node:fs";
import { createServer, type IncomingMessage, type RequestListener, type Server, type ServerResponse } from "node:http";
import { createServer as createTlsServer } from "node:https";
import { hostname, networkInterfaces } from "node:os";
import path from "node:path";

import { HOSTED_APP_URL, isChannelAllowed, isRecord, type IpcScope, type RelayStatus, type RemoteViewerRecord } from "@capsule/shared";
import { WebSocketServer, type WebSocket } from "ws";
import { MAX_OUTBOUND_BYTES, outboundFrame } from "./outbound.js";
import { hostedControl, hostedOrigin, publicOrigin, secureControl, trustedOrigin } from "./origin.js";
import { attachShareViewer, type ShareAccess, type ShareViewerHandle } from "./share.js";
import type { TlsIdentity } from "./tls.js";
import { startUplink, type Uplink } from "./uplink.js";

import {
  PHONE_SESSION_TTL_MS,
  exchangeGrant,
  issueGrant,
  pruneExpired,
  resolveSession,
  type PairingGrant,
  type RemoteSession,
  type RemoteTransport,
  tokenMatches,
} from "./pairing.js";

/*
 * Capsule, read from another device.
 *
 * Everything here is off unless someone turns it on. The server binds to
 * loopback by default; reaching it from a phone is a second, explicit choice,
 * and it is the only setting in the app that puts a socket on the network.
 */

export interface RemoteServerOptions {
  /** Where the built renderer lives, so a browser has something to load. */
  serveDir: string;
  /** "loopback" is this Mac only. "network" is any device that can reach it. */
  reach: "loopback" | "network";
  port?: number;
  /** Explicit HTTPS reverse-proxy origin. The listener must remain loopback. */
  publicUrl?: string;
  /** Lets the web app at cpcl.dev pair and connect. Off unless someone turned it on. */
  hostedApp?: boolean;
  /**
   * This computer's own certificate. When present, a second listener serves
   * the same protocol over TLS for paired phones, which pin the certificate
   * from the pairing code. It binds where the plain listener binds.
   */
  tls?: TlsIdentity;
  phonePort?: number;
  /** The kinds of file a phone may upload, told to it so it offers no other. */
  phoneUploads?: readonly string[];
  /** This computer's network addresses, read afresh each time; injected by tests. */
  addresses?: () => string[];
  /** This computer's name; injected by tests. */
  localName?: string;
  /** How often a silent device is checked for. Tests shorten it. */
  heartbeatMs?: number;
  /** How long a device has to say who it is. Tests shorten it. */
  signInMs?: number;
  /** How long a device has to answer when the server stops. Tests shorten it. */
  farewellMs?: number;
  /** Shown on the phone as the computer's name. */
  hostName?: string;
  /** This Capsule's version, told to paired devices so they can say "update". */
  appVersion?: string;
  /**
   * Where phone pairings outlive a restart. Only token hashes are kept, and
   * only for phone sessions: a phone shouldn't have to re-pair because the
   * computer restarted, while a browser tab's pairing already ends with the tab.
   */
  phoneSessions?: { load: () => RemoteSession[]; save: (sessions: RemoteSession[]) => void };
  /**
   * Remembers the phone port, so paired phones find the computer at the same
   * address after a restart. A taken port falls back to a new one, which
   * the phone then finds by Bonjour.
   */
  phonePortStore?: { load: () => number | undefined; save: (port: number) => void };
  /**
   * Announces the phone listener on the local network (Bonjour), so a phone
   * whose computer changed address can find it again. The phone matches the
   * advert against its pinned fingerprint and the TLS check still decides;
   * an advert is only a hint. Returns a function that withdraws it.
   */
  advertise?: (advert: { port: number; fingerprint: string; name: string }) => () => void;
  /** Calls the same handlers the desktop window calls. */
  invoke: (channel: string, args: unknown[], caller: { transport: RemoteTransport }) => Promise<unknown>;
  /** Subscribes to the events the desktop window receives. */
  subscribe: (send: (event: string, payload: unknown) => void, caller?: { transport: RemoteTransport }) => () => void;
  onChange?: () => void;
  /** Read-only links to one thread. Absent: a share secret is refused like any unknown token. */
  share?: ShareAccess;
  /** The thread a paired device's call shows it reading, for presence. */
  viewing?: (channel: string, args: unknown[]) => string | undefined;
}

export interface RemoteServerHandle {
  url: string;
  port: number;
  controlAvailable: boolean;
  /** Whether phone pairing (pinned TLS, with control) is being served. */
  phoneAvailable: boolean;
  /**
   * Mints a single-use link. The token is only ever returned here. A phone
   * link is a `capsule://pair` code carrying the certificate fingerprint;
   * its grant can only be redeemed on the TLS listener.
   */
  pair: (scopes: IpcScope[], transport?: RemoteTransport) => string;
  /** When a link or code made here stops working, or nothing once it was used or has run out. */
  pairingOpenUntil: (url: string) => number | undefined;
  /** The same link for the web app at cpcl.dev, or nothing while it is off or could not reach this address. */
  hostedLink: (url: string) => string | undefined;
  /** Turning the web app off ends every session paired from it, at once. */
  setHostedApp: (allowed: boolean) => void;
  /**
   * Lets paired phones in through a relay too, or ends that. Without a phone
   * listener there is nothing for the relay to lead to, and this does nothing.
   */
  setRelay: (relay: { url: string; secret: string } | undefined) => void;
  /** Reaches for the relay again at once, after this computer slept. */
  wakeRelay: () => void;
  /** Nothing while no relay is used. */
  relayStatus: () => RelayStatus | undefined;
  /** Every pairing, and whether that device is connected now. */
  sessions: () => Array<RemoteSession & { connected: boolean }>;
  revoke: (id: string) => void;
  /** Every live connection, paired or by share link, and the thread it is reading. */
  viewers: () => RemoteViewerRecord[];
  /** Disconnects every viewer holding this share grant. */
  revokeShare: (grantId: string) => void;
  stop: () => Promise<void>;
}

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
  ".ico": "image/x-icon",
};

const WRONG_ADDRESS_PAGE = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Capsule</title>
<style>body{font:16px/1.6 system-ui;color-scheme:light dark;max-width:32rem;margin:20vh auto;padding:0 1.5rem}</style>
<h1>Open Capsule with its own address</h1><p>Use the address shown in Capsule on that computer, under Settings, Remote access. It answers to no other name.</p>`;

/** The name other devices on this network know a computer by, or nothing when it has no plain one. */
export function localNetworkName(host: string): string | undefined {
  const label = host.toLowerCase().replace(/\.local\.?$/u, "");
  return /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/u.test(label) && label !== "localhost" ? `${label}.local` : undefined;
}

/** Tunnels, bridges and virtual machines: another device on this network seldom reaches these. */
const VIRTUAL_INTERFACE = /^(?:utun|tun|tap|bridge|br-|docker|veth|vmnet|vnic|vboxnet|virbr|zt|vEthernet)/u;

/** Every address another device could reach this computer at right now, the likeliest first. */
export function lanAddresses(interfaces: ReturnType<typeof networkInterfaces> = networkInterfaces()): string[] {
  const addresses: string[] = [];
  const unlikely: string[] = [];
  for (const [name, entries] of Object.entries(interfaces)) {
    for (const entry of entries ?? []) {
      if (entry.internal || entry.family !== "IPv4") continue;
      // Self-assigned when a network gave none: nothing else can reach it.
      if (entry.address.startsWith("169.254.")) continue;
      (VIRTUAL_INTERFACE.test(name) ? unlikely : addresses).push(entry.address);
    }
  }
  return [...addresses, ...unlikely];
}

/** Resolves a request path inside the served directory, or nothing. */
export function resolveStaticFile(serveDir: string, requestPath: string): string | undefined {
  let relative: string;
  try {
    relative = decodeURIComponent(requestPath.split("?")[0] ?? "/").replace(/^\/+/u, "");
  } catch {
    return undefined;
  }
  const target = path.resolve(serveDir, relative || "index.html");
  const root = path.resolve(serveDir);
  // Containment: a request for ../../etc/passwd must not escape the folder.
  const inside = target === root || target.startsWith(`${root}${path.sep}`);
  if (!inside) return undefined;
  try {
    if (statSync(target).isFile()) return target;
  } catch {
    // Missing, malformed, or removed between resolution and stat.
  }
  const index = path.join(root, "index.html");
  return existsSync(index) ? index : undefined;
}

export async function startRemoteServer(
  options: RemoteServerOptions,
): Promise<RemoteServerHandle> {
  const grants: PairingGrant[] = [];
  const external = publicOrigin(options.publicUrl);
  if (external && options.reach !== "loopback") throw new Error("Use This computer with an HTTPS proxy; do not expose its plaintext listener to the network.");
  /*
   * The addresses this server answers to, read when asked rather than once:
   * a computer that joins another network keeps its listener but not its
   * address. The Host header must still be an address this computer has at
   * this moment, so a name pointed at it (DNS rebinding) is refused as before.
   */
  const networkAddresses = (): string[] => options.reach === "network" ? (options.addresses ?? lanAddresses)() : [];
  const ownAddresses = (): string[] => {
    const found = networkAddresses();
    return found.length ? found : ["127.0.0.1"];
  };
  let port = 0;
  const browserOrigin = (): string => `http://${ownAddresses()[0]}:${port}`;
  // Its own name on the local network. Any other name could be someone's page pointed at this computer.
  const localName = options.reach === "network" ? localNetworkName(options.localName ?? hostname()) : undefined;
  const browserHosts = (): string[] => [...ownAddresses(), ...(localName ? [localName] : [])].map((address) => `${address}:${port}`);
  /** The origin of the page this request came from, if it is one this server serves. */
  const localOriginOf = (request: IncomingMessage): string => {
    const own = (request.headers.host ?? "").toLowerCase();
    return browserHosts().includes(own) ? `http://${own}` : "";
  };
  let sessions: RemoteSession[] = options.tls && options.phoneSessions
    ? pruneExpired(options.phoneSessions.load()).filter((session) => session.transport === "phone")
    : [];
  const persistPhones = () => {
    if (!options.tls) return;
    options.phoneSessions?.save(pruneExpired(sessions).filter((session) => session.transport === "phone"));
  };
  const endConnections = (ids: ReadonlySet<string>) => {
    for (const connection of [...disconnectBySocket.values()]) if (ids.has(connection.sessionId)) connection.disconnect();
  };
  const sockets = new Set<WebSocket>();
  const disconnectBySocket = new Map<WebSocket, { sessionId: string; disconnect: () => void }>();
  const shareViewers = new Map<WebSocket, ShareViewerHandle>();
  const viewers = new Map<WebSocket, RemoteViewerRecord>();
  let viewerCount = 0;
  let hostedApp = options.hostedApp === true;

  const host = options.reach === "network" ? "0.0.0.0" : "127.0.0.1";

  function readBody(request: IncomingMessage): Promise<string> {
    return new Promise((resolve, reject) => {
      let body = "";
      request.on("data", (chunk) => {
        if (body.length > 4_096) return;
        body += chunk;
        // A pairing request is a few dozen bytes; anything larger is not one.
        if (body.length > 4_096) reject(new Error("Request too large"));
      });
      request.on("end", () => resolve(body));
      request.on("error", reject);
    });
  }

  function sendJson(response: ServerResponse, status: number, value: unknown): void {
    const body = JSON.stringify(value);
    response.writeHead(status, {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
    });
    response.end(body);
  }

  /*
   * The phone listener is for native clients only. A browser always sends an
   * Origin on a cross-site request; refusing any Origin there means no web
   * page can reach it, even one a user was tricked into trusting.
   */
  let uplink: Uplink | undefined;
  let relayUsed: { url: string; secret: string } | undefined;
  const relayPlace = () => uplink ? `${uplink.place.host}:${uplink.place.port}` : undefined;
  // Through the relay a phone calls this computer `<label>.local`; Host.swift says why.
  const phoneHosts = (): string[] => phoneServer ? [...[...ownAddresses(), "127.0.0.1"].map((address) => `${address}:${phonePort}`), uplink ? `${uplink.place.host.split(".")[0]}.local:${uplink.place.port}` : []].flat() : [];
  const admitted = (request: IncomingMessage, transport: RemoteTransport): boolean => {
    const own = request.headers.host ?? "";
    if (transport === "phone") return phoneHosts().includes(own) && request.headers.origin === undefined;
    if (external && own === new URL(external).host) return trustedOrigin(request.headers.origin, browserOrigin(), external);
    const local = localOriginOf(request);
    return local !== "" && trustedOrigin(request.headers.origin, local, external);
  };

  /*
   * The web app at cpcl.dev, while it is allowed. The Host check is the same
   * as for this computer's own page, so a name pointed here is still refused.
   */
  const fromHostedApp = (request: IncomingMessage): boolean => {
    if (!hostedApp || !hostedOrigin(request.headers.origin)) return false;
    return Boolean(external) && request.headers.host === new URL(external!).host || localOriginOf(request) !== "";
  };
  const mayControl = (request: IncomingMessage, hosted: boolean): boolean => hosted
    ? hostedControl(request.headers.host, external, request.socket.remoteAddress)
    : secureControl(request.headers.origin, localOriginOf(request) || browserOrigin(), external, request.socket.remoteAddress);

  const handleRequest = (transport: RemoteTransport): RequestListener => (request, response) => {
    response.setHeader("referrer-policy", "no-referrer");
    response.setHeader("x-content-type-options", "nosniff");
    response.setHeader("x-frame-options", "DENY");
    // The web app may pair and nothing else here: its files come from the site.
    const hosted = transport === "browser" && request.url === "/pair" && (request.method === "POST" || request.method === "OPTIONS") && fromHostedApp(request);
    if (hosted) {
      response.setHeader("access-control-allow-origin", request.headers.origin!);
      response.setHeader("vary", "Origin");
      if (request.method === "OPTIONS") {
        response.setHeader("access-control-allow-methods", "POST");
        response.setHeader("access-control-allow-headers", "content-type");
        // A public page asking for a private address must be told yes twice.
        if (request.headers["access-control-request-private-network"] === "true") response.setHeader("access-control-allow-private-network", "true");
        response.writeHead(204).end();
        return;
      }
    }
    if (!hosted && !admitted(request, transport)) {
      // Someone typed this computer's name, or an address it no longer has. The page never repeats what they asked for.
      if (transport === "browser" && request.method === "GET" && request.headers.origin === undefined && request.headers.accept?.includes("text/html")) {
        response.writeHead(403, { "content-type": "text/html; charset=utf-8" }).end(WRONG_ADDRESS_PAGE);
        return;
      }
      sendJson(response, 403, { error: "untrusted-origin" });
      return;
    }
    if (request.method === "POST" && request.url === "/pair") {
      void readBody(request)
        .then((body) => {
          const payload: unknown = JSON.parse(body || "{}");
          if (!isRecord(payload) || typeof payload.token !== "string" ||
              (payload.label !== undefined && typeof payload.label !== "string") ||
              (payload.device !== undefined && (typeof payload.device !== "string" || payload.device.length > 64))) {
            throw new Error("Invalid pairing request");
          }
          // Turned off while the request was arriving.
          if (hosted && !fromHostedApp(request)) {
            sendJson(response, 403, { error: "untrusted-origin" });
            return;
          }
          // Each listener redeems only its own grants. On the plain one,
          // control additionally needs loopback or the HTTPS proxy.
          const ownGrants = grants.filter((grant) => (grant.transport ?? "browser") === transport);
          const eligibleGrants = transport === "phone" || mayControl(request, hosted)
            ? ownGrants : ownGrants.filter((grant) => !grant.scopes.includes("control"));
          const result = exchangeGrant({
            // Expired ones included: they are refused, and the device can say why.
            grants: eligibleGrants,
            token: payload.token,
            label: String(payload.label ?? "Paired device"),
            // Only a phone keeps a pairing long enough to leave an old one behind.
            ...(transport === "phone" && typeof payload.device === "string" && payload.device ? { device: payload.device } : {}),
            hosted,
          });
          if ("error" in result) {
            sendJson(response, 401, { error: result.error });
            return;
          }
          const { device } = result.session;
          const earlier = device ? sessions.filter((session) => session.device === device) : [];
          sessions = [...sessions.filter((session) => !earlier.includes(session)), result.session];
          if (result.session.transport === "phone") persistPhones();
          endConnections(new Set(earlier.map((session) => session.id)));
          options.onChange?.();
          sendJson(response, 200, {
            token: result.token,
            scopes: result.session.scopes,
            expiresAt: result.session.expiresAt,
          });
        })
        .catch(() => sendJson(response, 400, { error: "bad-request" }));
      return;
    }

    if (transport === "phone") {
      // The phone speaks the protocol; it has no use for the web app.
      sendJson(response, 404, { error: "not-found" });
      return;
    }
    const file = resolveStaticFile(options.serveDir, request.url ?? "/");
    if (!file) {
      sendJson(response, 404, { error: "not-found" });
      return;
    }
    response.writeHead(200, { "content-type": MIME[path.extname(file)] ?? "application/octet-stream" });
    const stream = createReadStream(file);
    stream.on("error", () => response.destroy());
    stream.pipe(response);
  };

  const server: Server = createServer(handleRequest("browser"));
  const phoneServer = options.tls
    ? createTlsServer({ key: options.tls.key, cert: options.tls.cert, minVersion: "TLSv1.2" }, handleRequest("phone"))
    : undefined;
  let phonePort = 0;

  const attachSockets = (target: Server, transport: RemoteTransport) => {
  /*
   * A phone may upload a photo (≤ 3 MB, base64 in one frame). A browser never
   * uploads, but one that may send messages can paste a long one. Over plain
   * HTTP on a network it can only read, and nothing it asks is long.
   */
  const maxPayload = transport === "phone" ? 4 * 1024 * 1024 : options.reach === "loopback" ? 1024 * 1024 : 64 * 1024;
  const wss = new WebSocketServer({ server: target, path: "/rpc", maxPayload,
    verifyClient: ({ req }: { req: IncomingMessage }) => admitted(req, transport) || transport === "browser" && fromHostedApp(req),
  });
  // The HTTP listener owns startup errors. ws also re-emits them; leaving its
  // error event unhandled would crash instead of rejecting startRemoteServer.
  wss.on("error", () => {});
  socketServers.push(wss);
  wss.on("connection", (socket, request) => {
    let inFlight = 0;
    let session: RemoteSession | undefined;
    const hosted = transport === "browser" && hostedOrigin(request.headers.origin);
    /*
     * The token arrives in the first frame rather than the URL: a query string
     * is written to every log and history the request passes through, and this
     * one is a bearer credential.
     */
    // Not 4401: a device that was slow, or whose words waited while this computer slept, is still paired and may try again.
    const authTimer = setTimeout(() => {
      if (!session) socket.close(4408, "signing in took too long");
    }, options.signInMs ?? 10_000);

    let unsubscribe: (() => void) | undefined;
    let expiryTimer: ReturnType<typeof setTimeout> | undefined;
    const disconnect = () => {
      unsubscribe?.();
      unsubscribe = undefined;
      if (expiryTimer) clearTimeout(expiryTimer);
      socket.close(4401, "session expired or revoked");
    };
    const authorized = (): RemoteSession | undefined => {
      const current = sessions.find((item) => item.id === session?.id && item.expiresAt > Date.now());
      if (!current) disconnect();
      return current;
    };
    const send = (frame: unknown) => {
      if (socket.readyState !== socket.OPEN || !authorized()) return;
      const text = outboundFrame(frame);
      if (!text || socket.bufferedAmount + Buffer.byteLength(text) > MAX_OUTBOUND_BYTES) {
        unsubscribe?.(); unsubscribe = undefined;
        socket.close(1013, "viewer fell behind; reconnect to refresh");
        return;
      }
      socket.send(text);
    };

    socket.on("message", (raw) => {
      let frame: Record<string, unknown>;
      try {
        const parsed: unknown = JSON.parse(String(raw));
        if (!isRecord(parsed)) throw new Error("Invalid frame");
        frame = parsed;
      } catch {
        socket.close(4400, "invalid request");
        return;
      }

      const shared = shareViewers.get(socket);
      if (shared) {
        shared.handle(frame);
        return;
      }
      if (!session && !hosted && options.share && typeof frame.share === "string") {
        clearTimeout(authTimer);
        const viewer = attachShareViewer({ socket, token: frame.share, access: options.share, subscribe: options.subscribe });
        if (!viewer) return;
        shareViewers.set(socket, viewer);
        viewers.set(socket, { id: `viewer_${++viewerCount}`, access: "share", label: "Share link", since: Date.now(), sessionId: viewer.grant.sessionId });
        options.onChange?.();
        return;
      }

      if (!session) {
        const candidate = typeof frame.token === "string"
          ? resolveSession(sessions, frame.token) : undefined;
        // A session is used on the listener it was paired through, and
        // nowhere else: a phone's control token never crosses plain HTTP. The
        // same holds for the page it was paired from, in both directions.
        if (!candidate || (candidate.transport ?? "browser") !== transport || Boolean(candidate.hosted) !== hosted ||
            transport === "browser" && candidate.scopes.includes("control") && !mayControl(request, hosted)) {
          socket.close(4401, "unauthenticated");
          return;
        }
        session = candidate;
        // Each phone connection renews its thirty days.
        if (transport === "phone") {
          candidate.expiresAt = Date.now() + PHONE_SESSION_TTL_MS;
          persistPhones();
        }
        disconnectBySocket.set(socket, { sessionId: session.id, disconnect });
        viewers.set(socket, { id: `viewer_${++viewerCount}`, access: "paired", label: session.label, since: Date.now() });
        // setTimeout holds at most ~24.8 days; a longer delay fires at once.
        // Re-arm in chunks, reading the expiry fresh each time (it renews).
        const armExpiry = () => {
          const remaining = (session?.expiresAt ?? 0) - Date.now();
          if (remaining <= 0) { disconnect(); return; }
          expiryTimer = setTimeout(armExpiry, Math.min(remaining, MAX_TIMER_MS));
          expiryTimer.unref();
        };
        armExpiry();
        clearTimeout(authTimer);
        socket.send(JSON.stringify({ type: "ready", scopes: session.scopes, expiresAt: session.expiresAt,
          protocol: REMOTE_PROTOCOL, maxRequest: maxPayload,
          // A device with control may write in a channel. An older Capsule does not say so, and refuses.
          channelPosts: true,
          // `channelFiles`: a message in a channel takes what the phone uploaded. An older Capsule drops it unsaid.
          // Every address it could be reached at, so a phone paired at home also finds it over a VPN.
          ...(transport === "phone" ? { addresses: networkAddresses().slice(0, 8), port: phonePort, uploads: options.phoneUploads ?? [], channelFiles: true, relay: relayPlace() ?? null } : {}),
          ...(options.appVersion ? { version: options.appVersion } : {}) }));
        unsubscribe = options.subscribe((event, payload) => {
          send({ type: "event", event, payload });
        }, { transport });
        options.onChange?.();
        return;
      }

      const current = authorized();
      if (!current) return;
      if (typeof frame.channel !== "string" || !Number.isSafeInteger(frame.id) ||
          !Array.isArray(frame.args)) {
        socket.close(4400, "invalid request");
        return;
      }
      const channel = frame.channel;
      const id = frame.id;
      if (!isChannelAllowed(channel, current.scopes)) {
        send({ type: "result", id, error: `This device may not call ${channel}.` });
        return;
      }
      const args = frame.args;
      const viewed = options.viewing?.(channel, args);
      const viewer = viewers.get(socket);
      if (viewed && viewer && viewer.sessionId !== viewed) {
        viewer.sessionId = viewed;
        options.onChange?.();
      }
      if (inFlight >= 32) {
        send({ type: "result", id, error: "Too many pending requests. Wait for them to finish." });
        return;
      }
      inFlight++;
      void Promise.resolve()
        .then(() => authorized() ? options.invoke(channel, args, { transport }) : undefined)
        .then((result) => send({ type: "result", id, result }))
        .catch((error: unknown) =>
          send({
              type: "result",
              id,
              error: error instanceof Error ? error.message : String(error),
            }),
        ).finally(() => { inFlight--; });
    });

    socket.on("close", () => {
      clearTimeout(authTimer);
      if (expiryTimer) clearTimeout(expiryTimer);
      unsubscribe?.();
      sockets.delete(socket);
      disconnectBySocket.delete(socket);
      if (session) {
        // Active until now, however long ago it connected.
        session.lastSeenAt = Date.now();
        if (transport === "phone" && sessions.includes(session)) persistPhones();
      }
      shareViewers.get(socket)?.close();
      shareViewers.delete(socket);
      viewers.delete(socket);
      options.onChange?.();
    });
    socket.on("error", disconnect);
    sockets.add(socket);
    answered.add(socket);
    socket.on("pong", () => answered.add(socket));
  });
  };
  const socketServers: WebSocketServer[] = [];
  /*
   * A device that slept or left the network says nothing on its way out. Left
   * alone it stays listed as viewing, and is sent events, for hours.
   */
  const answered = new WeakSet<WebSocket>();
  const heartbeat = setInterval(() => {
    for (const socket of sockets) {
      if (socket.readyState !== socket.OPEN) continue;
      if (!answered.delete(socket)) { socket.terminate(); continue; }
      socket.ping();
    }
  }, options.heartbeatMs ?? 30_000);
  heartbeat.unref();
  attachSockets(server, "browser");
  if (phoneServer) attachSockets(phoneServer, "phone");

  const listen = (target: Server, port: number | undefined) => new Promise<number>((resolve, reject) => {
    target.once("error", reject);
    target.listen(port ?? 0, host, () => {
      const address = target.address();
      resolve(typeof address === "object" && address ? address.port : 0);
    });
  });
  port = await listen(server, options.port);
  if (phoneServer) {
    try {
      const preferred = options.phonePort ?? options.phonePortStore?.load();
      try {
        phonePort = await listen(phoneServer, preferred);
      } catch (error) {
        // Only an explicit port is worth failing over; a remembered one that
        // is now taken gives way to a fresh one.
        if (options.phonePort !== undefined || preferred === undefined ||
            (error as NodeJS.ErrnoException).code !== "EADDRINUSE") throw error;
        phonePort = await listen(phoneServer, undefined);
      }
      options.phonePortStore?.save(phonePort);
    } catch (error) {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      throw error;
    }
  }

  const computerName = (options.hostName ?? hostname()).replace(/\.local$/u, "").slice(0, 60) || "Capsule";
  // Only on This network: a loopback listener can't be reached from a phone.
  const withdrawAdvert = phoneServer && options.reach === "network" && options.advertise
    ? options.advertise({ port: phonePort, fingerprint: options.tls!.fingerprint, name: computerName })
    : undefined;

  return {
    get url() { return external ?? browserOrigin(); },
    port,
    controlAvailable: options.reach === "loopback",
    phoneAvailable: Boolean(phoneServer),
    pair: (scopes, transport = "browser") => {
      if (scopes.some((scope) => scope !== "read" && scope !== "control")) throw new Error("Unsupported remote scope.");
      if (transport === "phone" && !phoneServer) throw new Error("Phone pairing is not available.");
      if (transport === "browser" && scopes.includes("control") && options.reach !== "loopback") throw new Error("Control requires a loopback connection or an HTTPS proxy.");
      const active = pruneExpired(grants).filter((grant) => !grant.consumedAt);
      grants.splice(0, grants.length, ...active.slice(-63));
      const { grant, token } = issueGrant({ scopes, transport });
      grants.push(grant);
      if (transport === "phone") {
        // The code would name an address the phone uses for itself.
        if (options.reach === "network" && !networkAddresses().length) throw new Error("This computer is not connected to a network that a phone can use. Join the phone’s Wi-Fi, then make a new code.");
        // Everything the phone needs to find this computer and know it is
        // this one: where to connect, and the certificate it must present.
        const query = new URLSearchParams({ host: ownAddresses()[0]!, port: String(phonePort), fp: options.tls!.fingerprint, token, name: computerName });
        const relay = relayPlace();
        if (relay) query.set("relay", relay);
        return `capsule://pair?${query.toString()}`;
      }
      // The secret rides in the fragment: a fragment is never sent to the
      // server, so it stays out of logs and out of any proxy in between.
      return `${external ?? browserOrigin()}/#pair=${token}`;
    },
    hostedLink: (url) => {
      const token = linkToken(url);
      // From the site, a browser reaches loopback or HTTPS and refuses plain HTTP to anywhere else.
      if (!hostedApp || !token || !external && options.reach !== "loopback") return undefined;
      return `${HOSTED_APP_URL}#pair=${token}&host=${external ?? browserOrigin()}`;
    },
    setHostedApp: (allowed) => {
      if (hostedApp === allowed) return;
      hostedApp = allowed;
      if (!allowed) {
        const ended = new Set(sessions.filter((session) => session.hosted).map((session) => session.id));
        sessions = sessions.filter((session) => !session.hosted);
        endConnections(ended);
      }
      options.onChange?.();
    },
    setRelay: (relay) => {
      if (!phoneServer || relay?.url === relayUsed?.url && relay?.secret === relayUsed?.secret) return;
      uplink?.stop();
      relayUsed = relay;
      uplink = relay && startUplink({ relay: relay.url, secret: relay.secret, phonePort, changed: () => options.onChange?.() });
      // A phone that is connected now learns it now, before it leaves the house. An older app passes over the frame.
      for (const [socket, { sessionId }] of disconnectBySocket) {
        if (sessions.find((session) => session.id === sessionId)?.transport === "phone" && socket.readyState === socket.OPEN) {
          socket.send(JSON.stringify({ type: "relay", relay: relayPlace() ?? null }));
        }
      }
      options.onChange?.();
    },
    wakeRelay: () => uplink?.wake(),
    relayStatus: () => uplink?.status(),
    pairingOpenUntil: (url) => {
      const token = linkToken(url);
      const grant = token ? pruneExpired(grants).find((candidate) => !candidate.consumedAt && tokenMatches(token, candidate.tokenHash)) : undefined;
      return grant?.expiresAt;
    },
    sessions: () => {
      sessions = pruneExpired(sessions);
      const connected = new Set([...disconnectBySocket.values()].map((connection) => connection.sessionId));
      return sessions.map((session) => ({ ...session, connected: connected.has(session.id) }));
    },
    revoke: (id) => {
      sessions = sessions.filter((session) => session.id !== id);
      persistPhones();
      endConnections(new Set([id]));
      options.onChange?.();
    },
    viewers: () => [...viewers.values()].map((viewer) => ({ ...viewer })),
    revokeShare: (grantId) => {
      for (const viewer of shareViewers.values()) {
        if (viewer.grant.id === grantId) viewer.disconnect();
      }
    },
    stop: async () => {
      clearInterval(heartbeat);
      withdrawAdvert?.();
      uplink?.stop();
      for (const socket of sockets) socket.close(1001, "server stopping");
      // One that lost its network never answers, and turning access off must not wait for it.
      const farewell = setTimeout(() => { for (const socket of sockets) socket.terminate(); }, options.farewellMs ?? 1_000);
      for (const wss of socketServers) wss.close();
      await Promise.all([server, phoneServer].filter((target): target is Server => Boolean(target))
        .map((target) => new Promise<void>((resolve) => target.close(() => resolve()))));
      clearTimeout(farewell);
    },
  };
}

/**
 * The remote protocol revision. Bump it when a paired client needs to know
 * the computer behaves differently (a new required field, a changed reply).
 */
export const REMOTE_PROTOCOL = 3;

/** The longest delay setTimeout accepts (2^31 − 1 ms). */
const MAX_TIMER_MS = 2_147_483_647;

/** The one-time secret a pairing link or code carries. */
function linkToken(url: string): string | undefined {
  return /[#?&](?:pair|token)=([^&]+)/u.exec(url)?.[1];
}
