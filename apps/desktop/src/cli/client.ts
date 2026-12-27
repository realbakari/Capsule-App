import { execFile } from "node:child_process";
import { lstatSync, readlinkSync } from "node:fs";
import { connect, type Socket } from "node:net";
import path from "node:path";
import { AGENT_THREAD_ENV, LOCAL_PROTOCOL, LOCAL_SOCKET_NAME, lineReader } from "@capsule/shared";

/** A message for the person, with what they can do about it. */
export class CommandError extends Error { override readonly name = "CommandError"; }

/** Which conversation's agent is running this command, so what it starts gets no more freedom than it has. */
export function startedFrom(env: NodeJS.ProcessEnv = process.env): { startedFrom?: string } {
  const thread = env[AGENT_THREAD_ENV];
  return thread ? { startedFrom: thread } : {};
}

type Handler = (event: string, payload: unknown) => void;

export class Client {
  onEvent: Handler = () => {};
  onClose: () => void = () => {};
  private next = 1;
  private closed = false;
  private readonly waiting = new Map<number, { resolve: (value: unknown) => void; reject: (error: Error) => void }>();

  private constructor(private readonly socket: Socket, readonly version: string) {}

  static open(socketPath: string, events: boolean): Promise<Client> {
    return new Promise((resolve, reject) => {
      const socket = connect(socketPath);
      let client: Client | undefined;
      const timer = setTimeout(() => socket.destroy(new Error("Capsule did not answer.")), 5_000);
      socket.setEncoding("utf8");
      socket.once("connect", () => socket.write(`${JSON.stringify({ type: "hello", protocol: LOCAL_PROTOCOL, events })}\n`));
      socket.on("data", lineReader((line) => {
        const frame = JSON.parse(line) as Record<string, unknown>;
        if (!client) {
          clearTimeout(timer);
          if (frame.type !== "ready" || frame.protocol !== LOCAL_PROTOCOL) {
            socket.destroy();
            reject(new CommandError(Number(frame.protocol) > LOCAL_PROTOCOL
              ? "Capsule was updated while this was open. Run capsule again."
              : "The Capsule app that is open is older than this command. Quit and reopen Capsule."));
            return;
          }
          client = new Client(socket, String(frame.version));
          resolve(client);
          return;
        }
        client.receive(frame);
      }, () => socket.destroy(), Number.MAX_SAFE_INTEGER) as (chunk: string | Buffer) => void);
      socket.on("error", (error) => { clearTimeout(timer); if (!client) reject(error); });
      socket.on("close", () => { clearTimeout(timer); if (client) client.lost(); else reject(new Error("Capsule closed the connection.")); });
    });
  }

  call<T>(channel: string, ...args: unknown[]): Promise<T> {
    if (this.closed) return Promise.reject(new CommandError("Capsule is not connected."));
    const id = this.next++;
    return new Promise<T>((resolve, reject) => {
      this.waiting.set(id, { resolve: resolve as (value: unknown) => void, reject });
      this.socket.write(`${JSON.stringify({ id, channel, args })}\n`);
    });
  }

  close(): void { this.closed = true; this.onClose = () => {}; this.socket.destroy(); }

  private receive(frame: Record<string, unknown>): void {
    if (frame.type === "event") { this.onEvent(String(frame.event), frame.payload); return; }
    const waiting = this.waiting.get(Number(frame.id));
    if (!waiting) return;
    this.waiting.delete(Number(frame.id));
    if (typeof frame.error === "string") waiting.reject(new CommandError(frame.error));
    else waiting.resolve(frame.result);
  }

  private lost(): void {
    this.closed = true;
    for (const { reject } of this.waiting.values()) reject(new CommandError("Capsule closed before it answered."));
    this.waiting.clear();
    this.onClose();
  }
}

/** The app holds this link while it runs, naming its process. */
function appRunning(profile: string): boolean {
  try {
    const lock = path.join(profile, "SingletonLock");
    if (!lstatSync(lock).isSymbolicLink()) return false;
    const pid = Number(readlinkSync(lock).split("-").at(-1));
    if (!Number.isSafeInteger(pid) || pid <= 0) return false;
    process.kill(pid, 0);
    return true;
  } catch (error) { return (error as NodeJS.ErrnoException).code === "EPERM"; }
}

const later = (ms: number) => new Promise<void>((resolve) => { setTimeout(resolve, ms); });
/** The installed app around this program, which macOS can open. A development copy has none. */
export const appBundle = (executable: string) => /^(.*?\/Capsule[^/]*\.app)\//u.exec(executable)?.[1];

/** Connects, opening Capsule in the background first when it is not running. A `reconnect` leaves it closed, since a person may have quit it. */
export async function reach(profile: string, options: { events: boolean; reconnect?: boolean; onOpening?: () => void }): Promise<Client> {
  const socketPath = path.join(profile, LOCAL_SOCKET_NAME);
  const attempt = () => Client.open(socketPath, options.events).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT" || error.code === "ECONNREFUSED") return undefined;
    throw error;
  });
  const first = await attempt();
  if (first) return first;
  const off = "Terminal command is off. Turn it on in Capsule under Settings, Devices & access.";
  if (appRunning(profile)) {
    // It may only just be starting.
    for (let tries = 0; tries < 8; tries++) { await later(250); const client = await attempt(); if (client) return client; }
    throw new CommandError(off);
  }
  const bundle = process.platform === "darwin" && !options.reconnect ? appBundle(process.execPath) : undefined;
  if (!bundle) throw new CommandError("Capsule is not running. Open it, then try again.");
  options.onOpening?.();
  await new Promise<void>((resolve, reject) => execFile("/usr/bin/open", ["-g", "-a", bundle], (error) => error ? reject(new CommandError(`Capsule could not be opened at ${bundle}.`)) : resolve()));
  for (const until = Date.now() + 20_000; Date.now() < until;) {
    await later(250);
    const client = await attempt();
    if (client) return client;
  }
  throw new CommandError(appRunning(profile) ? off : "Capsule did not open. Open it yourself, then try again.");
}
