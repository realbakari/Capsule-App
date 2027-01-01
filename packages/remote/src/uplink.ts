import { randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, rmSync } from "node:fs";
import { request as httpRequest, type IncomingMessage } from "node:http";
import { request as httpsRequest } from "node:https";
import { connect } from "node:net";
import path from "node:path";
import type { Duplex } from "node:stream";

import type { RelayStatus } from "@capsule/shared";
import { join, RELAY_PROTOCOL, relayLabel } from "./relay.js";
import { replaceFile } from "./tls.js";

/*
 * This computer's side of the relay (see relay.ts).
 *
 * It keeps one outgoing connection, so nothing has to be opened on a router.
 * When a phone arrives, the relay names a ticket here, and this opens a second
 * connection for it and joins that to the phone listener on this computer. The
 * phone listener then checks the phone exactly as it does on a local network.
 */

/** As many phone connections as are carried at once. The relay is not trusted to keep its own limit. */
const MAX_STREAMS = 32;

export interface Uplink {
  /** The name a phone reaches this computer by, at the relay's port. */
  readonly place: { host: string; port: number };
  status: () => RelayStatus;
  /** Tries again now: the computer woke up, or the person asked. */
  wake: () => void;
  stop: () => void;
}

export function startUplink(options: {
  /** The relay's origin: HTTPS, which the setting insists on. Tests use HTTP. */
  relay: string;
  secret: string;
  phonePort: number;
  changed: () => void;
  /** A relay that has gone silent for this long is lost. It asks for an answer every 25 s. */
  silentMs?: number;
  retryMs?: number;
}): Uplink {
  const origin = new URL(options.relay);
  const { silentMs = 60_000, retryMs = 1_000 } = options;
  const streams = new Set<Duplex>();
  let control: Duplex | undefined;
  let state: RelayStatus = { state: "connecting" };
  let failures = 0;
  let attempt = 0;
  let stopped = false;
  let retry: ReturnType<typeof setTimeout> | undefined;

  const become = (next: RelayStatus) => {
    if (next.state === state.state && next.error === state.error) return;
    state = next;
    options.changed();
  };

  /** One upgraded connection to the relay. Its errors arrive as `failed`, once. */
  const open = (target: string, headers: Record<string, string>, opened: (socket: Duplex, head: Buffer) => void, failed: (reason: string) => void) => {
    const request = (origin.protocol === "https:" ? httpsRequest : httpRequest)(new URL(target, origin), {
      agent: false, timeout: 15_000,
      headers: { ...headers, connection: "Upgrade", upgrade: RELAY_PROTOCOL },
    });
    request.on("timeout", () => request.destroy(new Error("it did not answer")));
    request.on("error", (error) => failed(error.message || String((error as NodeJS.ErrnoException).code)));
    request.on("response", (response: IncomingMessage) => { response.resume(); failed(`it answered ${response.statusCode}`); });
    request.on("upgrade", (_response, socket: Duplex, head: Buffer) => { socket.on("error", () => socket.destroy()); opened(socket, head); });
    request.end();
  };

  const carry = (ticket: string) => {
    if (streams.size >= MAX_STREAMS) return;
    const local = connect(options.phonePort, "127.0.0.1");
    streams.add(local);
    local.on("error", () => local.destroy());
    local.on("close", () => streams.delete(local));
    open(`/stream/${ticket}`, {}, (socket, head) => local.destroyed ? socket.destroy() : join(socket, head, local, Buffer.alloc(0)), () => local.destroy());
  };

  const dial = () => {
    clearTimeout(retry);
    const current = ++attempt;
    control?.destroy();
    control = undefined;
    const failed = (reason: string) => {
      if (stopped || current !== attempt) return;
      become({ state: "offline", error: `The relay at ${origin.host} cannot be reached: ${reason}. Capsule keeps trying.` });
      // Doubling to a minute, and never quite in step with every other computer after the relay restarts.
      retry = setTimeout(dial, Math.min(60_000, retryMs * 2 ** Math.min(failures++, 6)) * (0.75 + Math.random() / 2));
    };
    open("/computer", { authorization: `Bearer ${options.secret}` }, (socket, head) => {
      if (stopped || current !== attempt) { socket.destroy(); return; }
      control = socket;
      failures = 0;
      let text = "";
      let silence: ReturnType<typeof setTimeout> | undefined;
      const heard = () => { clearTimeout(silence); silence = setTimeout(() => socket.destroy(), silentMs); };
      const read = (chunk: Buffer) => {
        heard();
        text += chunk.toString("latin1");
        const lines = text.split("\n");
        text = lines.pop()!;
        if (text.length > 256) socket.destroy();
        for (const line of lines) {
          const ticket = /^open ([\w-]{27})$/u.exec(line)?.[1];
          if (ticket) carry(ticket);
          else if (line === "ping") socket.write("pong\n");
          else if (line === "replaced") {
            // Our own earlier connection is closed before a new one opens, so this is a second copy of the
            // profile, such as a restored backup. Taking the address back would only start a fight over it.
            attempt++;
            become({ state: "offline", error: "Another copy of this Capsule is now reached through the relay. Turn this off and on to use it here." });
          }
        }
      };
      heard();
      socket.on("data", read);
      if (head.length) read(head);
      socket.on("close", () => { clearTimeout(silence); failed("the connection was lost"); });
      become({ state: "online" });
    }, failed);
  };

  dial();
  return {
    place: { host: `${relayLabel(options.secret)}.${origin.hostname}`, port: Number(origin.port) || (origin.protocol === "https:" ? 443 : 80) },
    status: () => state,
    wake: () => { if (!stopped) { failures = 0; dial(); } },
    stop: () => {
      stopped = true;
      clearTimeout(retry);
      control?.destroy();
      for (const stream of streams) stream.destroy();
    },
  };
}

/** The secret behind this computer's address at the relay. Kept, so paired phones find it there again. */
export function relaySecretFile(dir: string) {
  const file = path.join(dir, "remote-relay-secret");
  return {
    load(): string {
      try {
        const kept = readFileSync(file, "utf8").trim();
        if (/^[\w-]{43}$/u.test(kept)) return kept;
      } catch {
        // None yet: make one below.
      }
      const secret = randomBytes(32).toString("base64url");
      mkdirSync(dir, { recursive: true });
      replaceFile(file, secret, 0o600);
      return secret;
    },
    /** With every pairing ended, the next phone gets an address that the old ones do not know. */
    clear(): void { rmSync(file, { force: true }); },
  };
}
