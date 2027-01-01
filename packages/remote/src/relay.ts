import { createHash, randomBytes } from "node:crypto";
import { createServer, type IncomingMessage, type Server } from "node:http";
import { createServer as createTlsServer } from "node:https";
import type { Duplex } from "node:stream";

/*
 * The relay: how a phone reaches its computer from another network.
 *
 * It passes bytes along and can read none of them. A computer keeps one
 * connection open to it. A phone uses it as an ordinary HTTPS proxy and, inside
 * that, makes the same pinned TLS connection it makes at home. So the relay
 * sees an address, when it is used and how much passes. It holds no account, no
 * list of phones and nothing on disk.
 *
 * A computer's address is the hash of a secret that only the computer has.
 * Showing the secret proves the address is its own, with nothing to register,
 * and a phone that knows the address cannot take the computer's place.
 *
 * Each phone connection is its own TCP connection from the computer, rather
 * than a share of one: TCP then slows a fast sender by itself, and one stuck
 * picture cannot hold up an approval.
 *
 * It opens no connection of its own, so it cannot be used to reach anything but
 * a computer that asked for it. This file runs alone on the server with Node's
 * type stripping: import nothing but `node:` modules here.
 */

export const RELAY_PROTOCOL = "capsule-relay";

export interface RelayOptions {
  port?: number;
  host?: string;
  /** Left out behind a proxy that ends TLS and passes plain TCP on. */
  tls?: { key: string | Buffer; cert: string | Buffer };
  /** How often a computer is asked whether it is there. Tests shorten it. */
  pingMs?: number;
  /** How long a phone waits for the computer to take its connection. */
  answerMs?: number;
  maxComputers?: number;
  maxStreams?: number;
}

interface Computer {
  socket: Duplex;
  answered: boolean;
  streams: Set<Duplex>;
}

/** The name of a computer at the relay: 40 characters, so it fits one DNS label. */
export function relayLabel(secret: string): string {
  return createHash("sha256").update(secret).digest("hex").slice(0, 40);
}

export async function startRelay(options: RelayOptions = {}): Promise<{ port: number; stop: () => Promise<void> }> {
  const { pingMs = 25_000, answerMs = 10_000, maxComputers = 20_000, maxStreams = 32 } = options;
  const computers = new Map<string, Computer>();
  const waiting = new Map<string, (socket: Duplex, head: Buffer) => void>();
  const limits = { maxHeaderSize: 4_096, headersTimeout: 10_000, requestTimeout: 10_000, connectionsCheckingInterval: 5_000 };
  const server: Server = options.tls ? createTlsServer({ ...limits, ...options.tls }) : createServer(limits);

  server.on("request", (request, response) => {
    response.writeHead(request.url === "/health" ? 200 : 404, { "content-type": "text/plain", "cache-control": "no-store" });
    response.end(request.url === "/health" ? "ok\n" : "");
  });

  server.on("upgrade", (request: IncomingMessage, socket: Duplex, head: Buffer) => {
    socket.on("error", () => socket.destroy());
    if (request.headers.upgrade !== RELAY_PROTOCOL) return refuse(socket, 400);
    const stream = /^\/stream\/([\w-]{27})$/u.exec(request.url ?? "")?.[1];
    if (stream) {
      const take = waiting.get(stream);
      if (!take) return refuse(socket, 404);
      accept(socket);
      return take(socket, head);
    }
    const secret = /^Bearer ([\w-]{43})$/u.exec(request.headers.authorization ?? "")?.[1];
    if (request.url !== "/computer" || !secret) return refuse(socket, 401);
    const label = relayLabel(secret);
    const earlier = computers.get(label);
    if (!earlier && computers.size >= maxComputers) return refuse(socket, 503);
    // The newest wins: after a change of network the old connection can look alive for a minute.
    earlier?.socket.end("replaced\n");
    accept(socket);
    const computer: Computer = { socket, answered: true, streams: earlier?.streams ?? new Set() };
    computers.set(label, computer);
    socket.on("data", () => { computer.answered = true; });
    // A server keeps its half open after the other side hangs up, and the computer would look present.
    socket.on("end", () => socket.destroy());
    socket.on("close", () => { if (computers.get(label) === computer) computers.delete(label); });
  });

  server.on("connect", (request: IncomingMessage, phone: Duplex, head: Buffer) => {
    phone.on("error", () => phone.destroy());
    const computer = computers.get(/^([0-9a-f]{40})\./u.exec(request.url ?? "")?.[1] ?? "");
    if (!computer) return refuse(phone, 404);
    if (computer.streams.size >= maxStreams) return refuse(phone, 429);
    const ticket = randomBytes(20).toString("base64url");
    const forget = () => { waiting.delete(ticket); clearTimeout(timer); };
    const timer = setTimeout(() => refuse(phone, 504), answerMs);
    computer.streams.add(phone);
    phone.on("close", () => { forget(); computer.streams.delete(phone); });
    waiting.set(ticket, (socket, early) => {
      forget();
      phone.write("HTTP/1.1 200 Connected\r\n\r\n");
      join(phone, head, socket, early);
    });
    computer.socket.write(`open ${ticket}\n`);
  });

  const heartbeat = setInterval(() => {
    for (const { socket, answered } of computers.values()) if (!answered) socket.destroy();
    for (const computer of computers.values()) {
      computer.answered = false;
      computer.socket.write("ping\n");
    }
  }, pingMs);

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(options.port ?? 0, options.host, resolve);
  });
  const address = server.address();
  return {
    port: typeof address === "object" && address ? address.port : 0,
    stop: async () => {
      clearInterval(heartbeat);
      for (const { socket, streams } of computers.values()) for (const open of [socket, ...streams]) open.destroy();
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}

/** Passes bytes both ways until either side ends, and then ends the other. */
export function join(a: Duplex, aHead: Buffer, b: Duplex, bHead: Buffer): void {
  for (const [from, to, head] of [[a, b, aHead], [b, a, bHead]] as const) {
    from.on("error", () => from.destroy());
    from.on("close", () => to.destroy());
    if (head.length) to.write(head);
    from.pipe(to);
  }
}

function accept(socket: Duplex): void {
  socket.write(`HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: ${RELAY_PROTOCOL}\r\n\r\n`);
}

function refuse(socket: Duplex, status: number): void {
  socket.end(`HTTP/1.1 ${status} Refused\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
  // Whoever never hangs up would otherwise keep it open for good.
  setTimeout(() => socket.destroy(), 1_000).unref();
}
