import type { ChildProcessWithoutNullStreams } from "node:child_process";
import { statSync } from "node:fs";
import { StringDecoder } from "node:string_decoder";
import { endLeftovers, spawnCommand, stopChild } from "@capsule/process";
import { AgentTimeoutError, FrameReader, type DirectAcpOptions, type OversizedFrame } from "@capsule/acp";

export const object = (value: unknown): Record<string, unknown> => value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
/** The largest message sent. What is read back has its own, larger limit. */
const SEND_LIMIT = 4 * 1024 * 1024;

/** An explicit server rejection, distinct from an uncertain transport failure. */
export class CodexRequestError extends Error {
  constructor(message: string, readonly code?: number) { super(message); }
}

/** One owned stdio connection. Requests are never retried after an uncertain write. */
export class CodexTransport {
  private child?: ChildProcessWithoutNullStreams;
  private nextId = 1;
  private pending = new Map<number, { resolve(value: unknown): void; reject(error: Error): void; timer: ReturnType<typeof setTimeout> }>();
  private ended = false;
  private pipesClosed = false;
  private closing?: Promise<void>;
  private closed!: () => void;
  private readonly exited = new Promise<void>((resolve) => { this.closed = resolve; });

  constructor(private readonly options: DirectAcpOptions,
    private readonly receive: (message: Record<string, unknown>) => void,
    private readonly onExit: (error: Error, code: number | null) => void) {}

  get running() { return Boolean(this.child) && !this.ended; }

  start(): void {
    if (this.child || this.ended) throw new Error("This agent connection cannot be started again.");
    const child = spawnCommand(this.options.command, this.options.args, {
      cwd: this.options.cwd, env: this.options.env ?? process.env,
      stdio: ["pipe", "pipe", "pipe"], windowsHide: true, detached: process.platform !== "win32",
    }) as ChildProcessWithoutNullStreams;
    this.child = child;
    const decoder = new StringDecoder("utf8");
    const frames = new FrameReader((line) => this.readFrame(line), (frame) => this.skipFrame(frame));
    child.stdout.on("data", (chunk: Buffer) => { if (!this.ended) frames.push(decoder.write(chunk)); });
    // Drain without retaining output that may contain credentials or terminal escapes.
    child.stderr.resume();
    child.on("error", () => {
      // A missing working folder fails the launch exactly like a missing CLI.
      const { cwd } = this.options;
      const missing = cwd && !statSync(cwd, { throwIfNoEntry: false })?.isDirectory();
      this.fail(new Error(missing ? `The working folder is missing: ${cwd}`
        : "Could not start Codex. Make the codex CLI available on PATH and check its installation."), null);
    });
    child.stdin.on("error", () => {
      this.fail(new Error("The agent connection was lost."), null); void this.close().catch(() => undefined);
    });
    child.on("exit", (code) => this.fail(new Error("Codex stopped before the session finished. Check its version and sign-in."), code));
    child.on("close", () => { this.pipesClosed = true; this.closed(); });
  }

  private readFrame(line: string): void {
    if (!line.trim() || this.ended) return;
    let message: Record<string, unknown>;
    try {
      message = object(JSON.parse(line));
      if (!Object.keys(message).length) throw new Error("Invalid frame");
    } catch {
      this.fail(new Error("The agent returned an invalid app-server message."), null);
      void this.close().catch(() => undefined); return;
    }
    if (typeof message.method === "string") {
      try { this.receive(message); }
      catch {
        // Read correctly; something listening to it failed. The agent and its turn carry on.
      }
      return;
    }
    if (typeof message.id !== "number") return;
    const request = this.settle(message.id);
    if (!request) return;
    if (message.error) {
      const error = object(message.error);
      request.reject(new CodexRequestError(typeof error.message === "string" ? error.message.slice(0, 2000) : "The agent rejected the request.", typeof error.code === "number" ? error.code : undefined));
    } else request.resolve(message.result);
  }

  /** Only a request whose own answer was too large fails. A notification is skipped and the turn goes on. */
  private skipFrame(frame: OversizedFrame): void {
    if (this.ended || frame.kind === "other") return;
    if (frame.kind === "response") this.settle(frame.id as number)?.reject(new Error("The agent's answer exceeded the app-server message limit."));
    else this.send({ id: frame.id, error: { code: -32600, message: "The request is larger than Capsule reads." } });
  }

  private settle(id: number) {
    const request = this.pending.get(id);
    if (request) { this.pending.delete(id); clearTimeout(request.timer); }
    return request;
  }

  send(message: Record<string, unknown>): void {
    if (!this.running || !this.child) throw new Error("The agent connection is closed.");
    const frame = JSON.stringify(message) + "\n";
    if (Buffer.byteLength(frame) > SEND_LIMIT) throw new Error("This message exceeds the agent connection limit.");
    this.child.stdin.write(frame);
  }

  request(method: string, params: Record<string, unknown>): Promise<unknown> {
    if (this.pending.size >= 64) return Promise.reject(new Error("Too many pending agent requests."));
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        const error = new AgentTimeoutError(`Codex did not answer ${method}. Check its version and sign-in before retrying.`);
        this.fail(error, null); void this.close().catch(() => undefined);
      }, this.options.timeoutMs ?? 30_000);
      this.pending.set(id, { resolve, reject, timer });
      try { this.send({ id, method, params }); }
      catch (error) {
        clearTimeout(timer); this.pending.delete(id);
        reject(error);
      }
    });
  }

  private fail(error: Error, code: number | null): void {
    if (this.ended) return;
    this.ended = true;
    for (const entry of this.pending.values()) { clearTimeout(entry.timer); entry.reject(error); }
    this.pending.clear(); this.onExit(error, code);
  }

  close(): Promise<void> {
    return this.closing ??= (async () => {
      const child = this.child;
      if (!child) return;
      this.fail(new Error("The agent session was closed."), null);
      child.stdin.end(); stopChild(child, "SIGTERM", true);
      const deadline = Date.now() + 3000;
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        await Promise.race([this.exited, new Promise<void>((resolve) => { timer = setTimeout(resolve, 500); })]);
        if (!this.pipesClosed) {
          stopChild(child, "SIGKILL", true);
          clearTimeout(timer);
          await Promise.race([this.exited, new Promise<void>((resolve) => { timer = setTimeout(resolve, 3000); })]);
          if (!this.pipesClosed) throw new Error("The agent has not confirmed process exit. Check its running tools before restarting it.");
        }
        await endLeftovers(child, deadline);
      } finally {
        clearTimeout(timer); child.stdout.destroy(); child.stderr.destroy(); child.stdin.destroy();
      }
    })();
  }
}
