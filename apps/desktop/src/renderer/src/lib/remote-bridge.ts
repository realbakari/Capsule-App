import { IPC_EVENTS } from "@capsule/shared";
import type { CapsuleApi } from "../../../preload/index";
import { deviceLabel } from "./device-label";

/*
 * The same app, driven from a paired browser.
 *
 * The renderer talks to one object — the preload bridge — so a device that
 * cannot have a preload gets the same shape over a socket instead. Anything
 * the paired session is not allowed to call comes back as an error from the
 * server rather than being hidden here: the scope is enforced where it can be
 * trusted, not in the client asking.
 */

const PAIR_PREFIX = "#pair=";

/*
 * The host forwards each event under its channel, "capsule:event:state";
 * the renderer listens by key, "state", as it does through the preload.
 */
const EVENT_KEYS = new Map<string, string>(Object.entries(IPC_EVENTS).map(([key, channel]) => [channel, key]));
const TOKEN_KEY = "capsule.remote.token";

/** How long a woken page waits for its old connection to prove it still works. */
const PROBE_MS = 3_000;
/** Longer than any answer should take. Past it, the page stops waiting; the computer may still finish. */
const CALL_MS = 120_000;
/** What a computer takes in one request when it does not say. */
const OLD_MAX_REQUEST = 64 * 1024;

function readToken(hash: string, prefix: string): string | undefined {
  return hash.startsWith(prefix) ? hash.slice(prefix.length).trim() || undefined : undefined;
}

/** The one-time token from a pairing link, if this page was opened with one. */
export function readPairingToken(hash: string): string | undefined {
  return readToken(hash, PAIR_PREFIX);
}

/** The computer did not answer, so the link may still be good. Carries it for another try. */
export class PairingUnreachableError extends Error {
  override readonly name = "PairingUnreachableError";
  constructor(readonly token: string) {
    super("Could not reach the computer running Capsule. Check that it is awake and on the same network, then try again.");
  }
}

/** Opens the page again with the link it was given. */
export function retryPairing(token: string): void {
  history.replaceState(null, "", `${window.location.pathname}${PAIR_PREFIX}${token}`);
  window.location.reload();
}

/** The computer answered and said no: the link was used, or ran out. */
export class PairingRefusedError extends Error {
  override readonly name = "PairingRefusedError";
}

/** Trades a one-time token for a session, with this page's own computer or the one at `origin`. */
export async function exchangePairing(token: string, options: { origin?: string; timeoutMs?: number; signal?: AbortSignal } = {}): Promise<string> {
  const timeout = AbortSignal.timeout(options.timeoutMs ?? 10_000);
  const response = await fetch(`${options.origin ?? ""}/pair`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ token, label: deviceLabel(navigator.userAgent) }),
    signal: options.signal ? AbortSignal.any([timeout, options.signal]) : timeout,
    ...(options.origin ? { credentials: "omit", referrerPolicy: "no-referrer" } as const : {}),
  }).catch(() => { throw new PairingUnreachableError(token); });
  if (!response.ok) throw new PairingRefusedError("This pairing link expired or was already used. Create a new link in Capsule’s web access settings on the host computer.");
  const body = (await response.json()) as { token?: string };
  if (typeof body.token !== "string" || !body.token) throw new Error("The computer did not finish pairing. Create a new link on the computer running Capsule.");
  return body.token;
}

const SHARE_PREFIX = "#share=";

/*
 * The secret from a share link. Unlike a pairing token it is not spent on use:
 * it stays in the address so a reload, or the same link opened again, still
 * reads the thread until the link is revoked or expires.
 */
export function readShareToken(hash: string): string | undefined {
  return readToken(hash, SHARE_PREFIX);
}

/** Whether this page is a paired browser rather than the desktop window. */
export async function resolveRemoteToken(): Promise<string | undefined> {
  const pairing = readPairingToken(window.location.hash);
  if (pairing) {
    // Out of the address bar and its history before anything else. One that
    // never reached the computer is kept in memory for another try.
    history.replaceState(null, "", window.location.pathname);
    const token = await exchangePairing(pairing);
    try {
      sessionStorage.setItem(TOKEN_KEY, token);
    } catch {
      // Session-only storage is a convenience; the socket still works.
    }
    return token;
  }
  try {
    return sessionStorage.getItem(TOKEN_KEY) ?? undefined;
  } catch {
    return undefined;
  }
}

/** Why a session is over for good, rather than between two connections. */
export type RemoteEnding = "revoked" | "protocol";

export interface RemoteBridgeOptions {
  share?: boolean;
  /** The computer to connect to. Without it, the one that served this page. */
  origin?: string;
  /** The protocol revision this page understands. A page the computer serves itself always matches. */
  protocol?: number;
  /** Ends the connection, and everything waiting on it. */
  signal?: AbortSignal;
}

/** What the hosted page reads beside the ordinary bridge. */
export interface RemoteBridgeState { remoteEnding: RemoteEnding | undefined; remoteVersion: string | undefined; /** The computer lets a paired device write in a channel. */ channelPosts: boolean }

/** A CapsuleApi backed by the paired socket. */
export function createRemoteBridge(token: string, options: RemoteBridgeOptions = {}): CapsuleApi & RemoteBridgeState {
  const listeners = new Map<string, Set<(payload: unknown) => void>>();
  const pending = new Map<number, { resolve: (value: unknown) => void; reject: (error: Error) => void; timer: ReturnType<typeof setTimeout> }>();
  let nextId = 1;
  let socket: WebSocket | undefined;
  let queue: string[] = [];
  let ready = false;
  let control = false;
  let maxRequest = OLD_MAX_REQUEST;
  let channelPosts = false;
  let authError: string | undefined;
  let ending: RemoteEnding | undefined;
  let version: string | undefined;
  let failures = 0;
  let handshake: ReturnType<typeof setTimeout> | undefined;
  let redial: ReturnType<typeof setTimeout> | undefined;
  let probe: ReturnType<typeof setTimeout> | undefined;

  function disconnect(connection: WebSocket, message = "Disconnected from Capsule. Check the result before retrying an action.", retry = true): void {
    if (socket !== connection) return;
    clearTimeout(handshake);
    clearTimeout(probe);
    probe = undefined;
    ready = false;
    control = false;
    socket = undefined;
    // Rejected work has no owner waiting for its result. Never replay it on a
    // later connection: it may create another turn or repeat a file write.
    queue = [];
    for (const waiting of pending.values()) { clearTimeout(waiting.timer); waiting.reject(new Error(message)); }
    pending.clear();
    for (const listener of listeners.get("connection") ?? []) listener({ state: "disconnected" });
    // A listener may have ended it for good just now.
    if (retry && !options.signal?.aborted) redial = setTimeout(connect, Math.min(30_000, 1_500 * 2 ** Math.min(failures++, 5)));
  }

  /** The computer ends a connection that sends more than it takes, and everything waiting on it. Say so instead. */
  function refuseLong(message: string): boolean {
    if (message.length * 3 <= maxRequest || new TextEncoder().encode(message).length <= maxRequest) return false;
    const { id } = JSON.parse(message) as { id: number };
    const waiting = pending.get(id);
    pending.delete(id);
    if (waiting) {
      clearTimeout(waiting.timer);
      waiting.reject(new Error("This is too long to send from a browser. Shorten it, or send it from Capsule on the computer."));
    }
    return true;
  }

  function sendFrame(connection: WebSocket, message: string) {
    try { connection.send(message); }
    catch {
      disconnect(connection);
      connection.close();
    }
  }

  function connect(): void {
    clearTimeout(redial);
    redial = undefined;
    const base = options.origin ?? `${window.location.protocol}//${window.location.host}`;
    const url = `${base.replace(/^http/u, "ws")}/rpc`;
    const connection = new WebSocket(url);
    socket = connection;
    ready = false;
    handshake = setTimeout(() => {
      disconnect(connection, "The Capsule host did not finish connecting. Check that it is running and reachable.");
      connection.close();
    }, 10_000);
    connection.addEventListener("open", () => {
      if (socket === connection) sendFrame(connection, JSON.stringify(options.share ? { share: token } : { token }));
    });
    connection.addEventListener("message", (event) => {
      if (socket !== connection) return;
      // Anything at all proves the connection still works.
      clearTimeout(probe);
      probe = undefined;
      let frame: {
        type?: string;
        id?: number;
        result?: unknown;
        error?: string;
        event?: string;
        payload?: unknown;
        scopes?: string[];
        protocol?: number;
        maxRequest?: number;
        channelPosts?: boolean;
        version?: string;
      };
      try {
        const parsed: unknown = JSON.parse(String(event.data));
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error();
        frame = parsed as typeof frame;
      } catch {
        disconnect(connection, "Capsule sent an unreadable response. Check the result before retrying an action.");
        connection.close();
        return;
      }
      if (frame.type === "ready") {
        version = typeof frame.version === "string" ? frame.version.slice(0, 40) : undefined;
        if (options.protocol !== undefined && frame.protocol !== options.protocol) {
          ending = "protocol";
          authError = "This page and the Capsule on that computer are different versions.";
          disconnect(connection, authError, false);
          connection.close();
          return;
        }
        clearTimeout(handshake); failures = 0;
        control = Array.isArray(frame.scopes) && frame.scopes.includes("control");
        maxRequest = typeof frame.maxRequest === "number" ? frame.maxRequest : OLD_MAX_REQUEST;
        channelPosts = frame.channelPosts === true;
        ready = true;
        const messages = queue;
        queue = [];
        for (const message of messages) {
          if (socket !== connection) break;
          if (!refuseLong(message)) sendFrame(connection, message);
        }
        // Events missed during disconnection require a fresh read, not replayed writes.
        for (const listener of listeners.get("connection") ?? []) listener({ state: "connected" });
        return;
      }
      if (frame.type === "event" && frame.event) {
        for (const listener of listeners.get(EVENT_KEYS.get(frame.event) ?? frame.event) ?? []) listener(frame.payload);
        return;
      }
      if (frame.type === "result" && typeof frame.id === "number") {
        const waiting = pending.get(frame.id);
        pending.delete(frame.id);
        if (!waiting) return;
        clearTimeout(waiting.timer);
        if (frame.error) waiting.reject(new Error(frame.error));
        else waiting.resolve(frame.result);
      }
    });
    connection.addEventListener("close", (event) => {
      if (socket !== connection) return;
      if (event.code === 4401 && options.share) {
        authError = "This share link expired or was revoked. Ask whoever shared it for a new link.";
        disconnect(connection, authError, false);
      } else if (event.code === 4401) {
        ending = "revoked";
        authError = "This pairing expired or was revoked. Create a new pairing link on the Capsule host.";
        try { sessionStorage.removeItem(TOKEN_KEY); } catch { /* No storage in restricted browsers. */ }
        disconnect(connection, authError, false);
      } else disconnect(connection);
    });
  }
  connect();
  options.signal?.addEventListener("abort", () => {
    authError ??= "Disconnected.";
    clearTimeout(redial);
    const connection = socket;
    if (!connection) return;
    disconnect(connection, authError, false);
    connection.close();
  }, { once: true });

  /*
   * A phone or laptop that slept keeps a socket which looks open and is not,
   * and one that was waiting out a retry can be half a minute from trying.
   */
  function wake(): void {
    if (authError) return;
    if (!socket) { failures = 0; connect(); return; }
    if (!ready || probe) return;
    const connection = socket;
    probe = setTimeout(() => {
      probe = undefined;
      if (socket !== connection) return;
      failures = 0;
      disconnect(connection);
      connection.close();
      connect();
    }, PROBE_MS);
    // Any answer will do, a refusal included, so it has no one waiting for it.
    sendFrame(connection, JSON.stringify({ id: nextId++, channel: "hostState", args: [] }));
  }
  window.addEventListener("online", wake);
  window.addEventListener("pageshow", wake);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") wake(); });

  function call(channel: string, args: unknown[]): Promise<unknown> {
    if (authError) return Promise.reject(new Error(authError));
    if (pending.size >= 64) return Promise.reject(new Error("Too many pending requests. Wait for the connection to recover."));
    const id = nextId++;
    const message = JSON.stringify({ id, channel, args });
    const promise = new Promise<unknown>((resolve, reject) => {
      const timer = setTimeout(() => {
        if (!pending.delete(id)) return;
        queue = queue.filter((queued) => queued !== message);
        reject(new Error("The computer running Capsule did not answer in time. Check the result before retrying an action."));
        wake();
      }, CALL_MS);
      pending.set(id, { resolve, reject, timer });
    });
    if (ready && socket?.readyState === WebSocket.OPEN) { if (!refuseLong(message)) sendFrame(socket, message); }
    else queue.push(message);
    return promise;
  }

  /*
   * The bridge's surface is one call shape, so it is built rather than
   * written out: a hand-maintained copy of a hundred method names would drift
   * from the preload the day either changed.
   */
  const bridge = new Proxy(
    {
      homeDir: "",
      platform: undefined,
      isDesktop: false,
      get remoteMode() { return !ready ? "connecting" : options.share ? "share" : control ? "control" : "read"; },
      get remoteError() { return authError; },
      get remoteEnding() { return ending; },
      get remoteVersion() { return version; },
      get channelPosts() { return channelPosts; },
      remoteShare: Boolean(options.share),
      getPathForFile: () => { throw new Error("File attachments are available in the desktop app, not the browser workspace."); },
      on: (channel: string, handler: (payload: unknown) => void) => {
        const set = listeners.get(channel) ?? new Set();
        set.add(handler);
        listeners.set(channel, set);
        return () => set.delete(handler);
      },
    } as Record<string, unknown>,
    {
      get(target, property) {
        if (property in target) return target[property as string];
        if (typeof property !== "string") return undefined;
        return (...args: unknown[]) => call(property, args);
      },
    },
  );
  return bridge as unknown as CapsuleApi & RemoteBridgeState;
}
