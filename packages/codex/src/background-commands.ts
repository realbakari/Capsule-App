import { unwrapShell, type BackgroundTask } from "@capsule/shared";
import { CodexRequestError, object, type CodexTransport } from "./transport.js";

/** How often commands left running are looked at again. Codex does not say when one ends. */
const LOOK_AGAIN_MS = 5000;
const PAGES = 5;
interface Command { threadId: string; processId: string; name: string }

/**
 * Commands Codex left running after a reply, such as a development server.
 * Interrupting a turn ends the reply and not what it started, so these are
 * read from Codex and ended one by one. A Codex that cannot list them has none.
 */
export class BackgroundCommands {
  private commands = new Map<string, Command>();
  private timer?: ReturnType<typeof setTimeout>;
  private reading: Promise<void> = Promise.resolve();
  /** Whether Codex has listed this conversation's commands since they were last asked for. One that cannot never has. */
  listed = false;

  constructor(private readonly transport: CodexTransport, private readonly threads: () => string[],
    private readonly changed: () => void, private readonly everyMs = LOOK_AGAIN_MS) {}

  get list(): BackgroundTask[] { return this.transport.running ? [...this.commands].map(([id, { name }]) => ({ id, name })) : []; }

  /** What runs now, once any reading under way is in. A turn's Stop leaves these alone: an earlier one started them. */
  async known(): Promise<ReadonlySet<string>> { await this.reading; return new Set(this.commands.keys()); }

  read(): Promise<void> {
    clearTimeout(this.timer);
    this.listed = false;
    this.reading = this.reading.then(() => this.readAll()).catch(() => undefined);
    return this.reading;
  }

  /** Ends each command, or those picked. Says so when one goes on. */
  async stop(picked: (key: string) => boolean = () => true): Promise<void> {
    await this.read();
    const ending = [...this.commands].filter(([key]) => picked(key));
    if (!ending.length) return;
    for (const [, { threadId, processId }] of ending) {
      await this.transport.request("thread/backgroundTerminals/terminate", { threadId, processId }).catch(() => undefined);
    }
    await this.read();
    if (this.transport.running && ending.some(([key]) => this.commands.has(key))) throw new Error("Codex couldn't stop a command it left running. Close the agent to end it.");
  }

  close(): void { clearTimeout(this.timer); this.commands.clear(); }

  private async readAll(): Promise<void> {
    if (!this.transport.running) return;
    const found = new Map<string, Command>();
    const threads = this.threads();
    let listed = false;
    for (const threadId of threads) {
      let cursor: string | undefined;
      for (let page = 0; page < PAGES; page += 1) {
        const answer = object(await this.transport.request("thread/backgroundTerminals/list", { threadId, ...(cursor ? { cursor } : {}) }).catch((error: unknown) => {
          // An older Codex, or a subagent whose thread has closed.
          if (error instanceof CodexRequestError) return undefined;
          throw error;
        }));
        if (threadId === threads[0] && Array.isArray(answer.data)) listed = true;
        for (const row of Array.isArray(answer.data) ? answer.data.map(object) : []) {
          if (typeof row.processId !== "string" || !row.processId) continue;
          const line = typeof row.command === "string" ? unwrapShell(row.command).trim().split("\n")[0]! : "";
          found.set(`${threadId}:${row.processId}`, { threadId, processId: row.processId, name: Array.from(line).slice(0, 80).join("") || "Command" });
        }
        cursor = typeof answer.nextCursor === "string" && answer.nextCursor ? answer.nextCursor : undefined;
        if (!cursor) break;
      }
    }
    if (!this.transport.running) return;
    const same = found.size === this.commands.size && [...found.keys()].every((key) => this.commands.has(key));
    this.commands = found;
    this.listed = listed;
    clearTimeout(this.timer);
    if (found.size) { this.timer = setTimeout(() => void this.read(), this.everyMs); this.timer.unref?.(); }
    if (!same) this.changed();
  }
}
