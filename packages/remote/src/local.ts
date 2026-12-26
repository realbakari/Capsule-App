import { chmodSync, lstatSync, rmSync } from "node:fs";
import { connect, createServer, type Socket } from "node:net";

import { isChannelAllowed, LOCAL_EXTRA_CALLS, LOCAL_MAX_LINE, LOCAL_PROTOCOL, LOCAL_SCOPES, lineReader } from "@capsule/shared";
import { MAX_OUTBOUND_BYTES, outboundFrame } from "./outbound.js";

/*
 * Capsule from a terminal on the same computer.
 *
 * A socket file only this user can open, never a port: nothing on the network
 * and no other account can reach it. The command gets the calls a paired
 * device with conversation control gets, checked against the same table, plus
 * the few named in LOCAL_EXTRA_CALLS. It is not a way around that table.
 */

export interface LocalAccessOptions {
  socketPath: string;
  version: string;
  /** Runs one call that has already been allowed. */
  invoke: (channel: string, args: unknown[]) => Promise<unknown>;
  subscribe: (send: (event: string, payload: unknown) => void) => () => void;
  onChange?: () => void;
}

export interface LocalAccessHandle { connections: () => number; stop: () => Promise<void> }

/** macOS keeps a socket's path in 104 bytes, and Linux in 108. */
const MAX_SOCKET_PATH = 103;

export async function startLocalAccess(options: LocalAccessOptions): Promise<LocalAccessHandle> {
  if (Buffer.byteLength(options.socketPath) > MAX_SOCKET_PATH) throw new Error("Capsule’s data folder has too long a path for the terminal command.");
  await clearStaleSocket(options.socketPath);
  const sockets = new Set<Socket>();
  const server = createServer((socket) => attach(socket, options, sockets));
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    // The file is private from the moment it exists, not a moment later.
    const before = process.umask(0o177);
    try { server.listen(options.socketPath, () => { server.off("error", reject); resolve(); }); }
    finally { process.umask(before); }
  });
  server.on("error", () => {});
  chmodSync(options.socketPath, 0o600);
  return {
    connections: () => sockets.size,
    stop: async () => {
      for (const socket of sockets) socket.destroy();
      // Closing the server also removes its socket file.
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}

function attach(socket: Socket, options: LocalAccessOptions, sockets: Set<Socket>): void {
  let ready = false;
  let refused = false;
  let inFlight = 0;
  let unsubscribe: (() => void) | undefined;
  socket.setEncoding("utf8");
  const greeting = setTimeout(() => { if (!ready) socket.destroy(); }, 3_000);
  const send = (frame: unknown) => {
    if (socket.destroyed) return;
    const text = outboundFrame(frame);
    // A command that stopped reading is let go; it reconnects and reads afresh.
    if (!text || socket.writableLength + Buffer.byteLength(text) > MAX_OUTBOUND_BYTES) { socket.destroy(); return; }
    socket.write(`${text}\n`);
  };
  const onFrame = (frame: Record<string, unknown>) => {
    if (!ready) {
      if (frame.type !== "hello" || typeof frame.protocol !== "number") { socket.destroy(); return; }
      ready = true;
      clearTimeout(greeting);
      send({ type: "ready", protocol: LOCAL_PROTOCOL, version: options.version });
      if (frame.protocol !== LOCAL_PROTOCOL) { refused = true; socket.end(); return; }
      if (frame.events !== false) unsubscribe = options.subscribe((event, payload) => send({ type: "event", event, payload }));
      return;
    }
    const { id, channel, args } = frame;
    if (!Number.isSafeInteger(id) || typeof channel !== "string" || !Array.isArray(args)) { socket.destroy(); return; }
    if (!isChannelAllowed(channel, LOCAL_SCOPES) && !(LOCAL_EXTRA_CALLS as readonly string[]).includes(channel)) {
      send({ type: "result", id, error: `The capsule command may not call ${channel}.` });
      return;
    }
    if (inFlight >= 32) { send({ type: "result", id, error: "Too many pending requests. Wait for them to finish." }); return; }
    inFlight++;
    void Promise.resolve().then(() => options.invoke(channel, args))
      .then((result) => send({ type: "result", id, result }),
        (error: unknown) => send({ type: "result", id, error: error instanceof Error ? error.message : String(error) }))
      .finally(() => { inFlight--; });
  };
  socket.on("data", lineReader((line) => {
    if (socket.destroyed || refused) return;
    let frame: unknown;
    try { frame = JSON.parse(line); } catch { socket.destroy(); return; }
    if (!frame || typeof frame !== "object" || Array.isArray(frame)) { socket.destroy(); return; }
    onFrame(frame as Record<string, unknown>);
  }, () => socket.destroy(), LOCAL_MAX_LINE) as (chunk: string | Buffer) => void);
  socket.on("error", () => socket.destroy());
  socket.on("close", () => {
    clearTimeout(greeting);
    unsubscribe?.();
    sockets.delete(socket);
    options.onChange?.();
  });
  sockets.add(socket);
  options.onChange?.();
}

/** A crash leaves the file behind. One that still answers belongs to a running Capsule and is left alone. */
async function clearStaleSocket(socketPath: string): Promise<void> {
  const found = lstatSync(socketPath, { throwIfNoEntry: false });
  if (!found) return;
  if (!found.isSocket()) throw new Error(`Something that is not Capsule’s is in the way of the terminal command: ${socketPath}`);
  const answered = await new Promise<boolean>((resolve) => {
    const probe = connect(socketPath);
    probe.once("connect", () => { probe.destroy(); resolve(true); });
    probe.once("error", () => resolve(false));
  });
  if (answered) throw new Error("Another Capsule is already answering the terminal command.");
  rmSync(socketPath, { force: true });
}
