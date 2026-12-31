import type { ChildProcessWithoutNullStreams } from "node:child_process";
import path from "node:path";
import { createInterface } from "node:readline";
import { spawnCommand, stopChild } from "@capsule/process";
import type { McpServerConfig, McpTestResult } from "@capsule/shared";

const PROTOCOL_VERSION = "2025-06-18";
const CLIENT = { name: "capsule", version: "1" };
const MAX_TOOLS = 500;
/** After a broken pipe, how long the exit has to arrive: "exited (code 1)" says more than a closed input. */
const EXIT_WAIT_MS = 250;
/** The server wants to know who is asking. */
class NeedsSignIn extends Error {}
/** How long a server has to stop when asked before it is ended. */
const STOP_WAIT_MS = 2_000;

/**
 * Start or reach one server, initialize, and list its tools. It runs the
 * server's command, so only a person on the desktop may ask for it.
 */
export async function probeMcpServer(config: McpServerConfig, options: { cwd: string; env: NodeJS.ProcessEnv; timeoutMs?: number; /** Of a sign-in Capsule keeps. One written under headers goes first. */ token?: string }): Promise<McpTestResult> {
  const started = Date.now();
  const timeoutMs = options.timeoutMs ?? 10_000;
  const seconds = Math.max(1, Math.round(timeoutMs / 1000));
  const silent = `No answer within ${seconds} second${seconds === 1 ? "" : "s"}.`;
  try {
    const tools = "url" in config ? await probeHttp(config, timeoutMs, silent, options.token) : await probeStdio(config, options, timeoutMs, silent);
    return { ok: true, tools, durationMs: Date.now() - started };
  } catch (error) {
    const failure = error as Error & { stderr?: string };
    return { ok: false, error: failure.message, durationMs: Date.now() - started, ...(failure.stderr ? { stderr: failure.stderr } : {}), ...(error instanceof NeedsSignIn ? { signIn: true as const } : {}) };
  }
}

/** Adds one page of tools to those already named, and says where the next page starts. */
function readTools(result: unknown, names: string[]): string | undefined {
  const { tools, nextCursor } = (result ?? {}) as { tools?: unknown; nextCursor?: unknown };
  if (!Array.isArray(tools)) throw new Error("The server answered tools/list without a tools array.");
  names.push(...tools.slice(0, MAX_TOOLS - names.length).map((tool) => String((tool as { name?: unknown } | null)?.name ?? "")).filter(Boolean));
  return tools.length && names.length < MAX_TOOLS && typeof nextCursor === "string" && nextCursor ? nextCursor : undefined;
}

function probeStdio(config: Extract<McpServerConfig, { command: string }>, options: { cwd: string; env: NodeJS.ProcessEnv }, timeoutMs: number, silent: string): Promise<string[]> {
  return new Promise((resolve, reject) => {
    const child = spawnCommand(config.command, config.args ?? [], {
      cwd: config.cwd ? path.resolve(options.cwd, config.cwd) : options.cwd, env: { ...options.env, ...config.env }, stdio: ["pipe", "pipe", "pipe"],
      detached: process.platform !== "win32", windowsHide: true,
    }) as ChildProcessWithoutNullStreams;
    let stderr = "";
    let settled = false;
    const finish = (error?: Error, tools?: string[]) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      stopChild(child, "SIGTERM", true);
      setTimeout(() => stopChild(child, "SIGKILL", true), STOP_WAIT_MS).unref();
      if (error) reject(Object.assign(error, { stderr: stderr.trim().slice(-2048) || undefined }));
      else resolve(tools!);
    };
    const timer = setTimeout(() => finish(new Error(silent)), timeoutMs);
    const send = (message: object) => child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`);
    child.on("error", (error) => finish(new Error(`Could not start ${config.command}: ${error.message}`)));
    child.stdin.on("error", () => {
      setTimeout(() => finish(new Error("The server closed its input before listing its tools.")), EXIT_WAIT_MS);
    });
    child.on("exit", (code) => finish(new Error(`The server exited (code ${code ?? "none"}) before listing its tools.`)));
    child.stderr.on("data", (chunk: Buffer) => { stderr = (stderr + chunk.toString()).slice(-8192); });
    const names: string[] = [];
    let page = 2;
    createInterface({ input: child.stdout }).on("line", (line) => {
      let message: { id?: number; result?: unknown; error?: { message?: string } } | null;
      try { message = JSON.parse(line); } catch { return; }
      if (typeof message !== "object" || message === null) return;
      if (message.error && (message.id === 1 || message.id === page)) return finish(new Error(message.error.message ?? "The server returned an error."));
      if (message.id === 1) {
        send({ method: "notifications/initialized" });
        send({ id: page, method: "tools/list", params: {} });
      } else if (message.id === page) {
        try {
          const cursor = readTools(message.result, names);
          if (cursor) send({ id: ++page, method: "tools/list", params: { cursor } });
          else finish(undefined, names);
        } catch (error) { finish(error as Error); }
      }
    });
    send({ id: 1, method: "initialize", params: { protocolVersion: PROTOCOL_VERSION, capabilities: {}, clientInfo: CLIENT } });
  });
}

async function probeHttp(config: Extract<McpServerConfig, { url: string }>, timeoutMs: number, silent: string, token?: string): Promise<string[]> {
  const signal = AbortSignal.timeout(timeoutMs);
  const named = Object.keys(config.headers ?? {}).some((name) => name.toLowerCase() === "authorization");
  let session: string | undefined;
  const post = async (message: object): Promise<unknown> => {
    const response = await fetch(config.url, {
      method: "POST", signal,
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream", ...(token && !named ? { authorization: `Bearer ${token}` } : {}), ...config.headers, ...(session ? { "mcp-session-id": session } : {}) },
      body: JSON.stringify({ jsonrpc: "2.0", ...message }),
    }).catch((error: unknown) => {
      throw new Error(signal.aborted ? silent : `Could not reach ${config.url}: ${(error as Error).message}`);
    });
    if (response.status === 401) {
      throw named ? new Error(`${config.url} did not accept the token under headers.`) : new NeedsSignIn("This server needs you to sign in.");
    }
    if (!response.ok) throw new Error(`${config.url} answered ${response.status} ${response.statusText}.`);
    session = response.headers.get("mcp-session-id") ?? session;
    if (!("id" in message)) return undefined;
    const streamed = response.headers.get("content-type")?.includes("text/event-stream");
    const body = await (streamed ? streamedAnswer(response, (message as { id: number }).id) : response.text()).catch((error: unknown) => {
      throw new Error(signal.aborted ? silent : `Could not read the answer from ${config.url}: ${(error as Error).message}`);
    });
    let parsed: { result?: unknown; error?: { message?: string } } | null = null;
    try { parsed = JSON.parse(body ?? "null"); } catch { /* Not an answer. */ }
    if (!parsed) throw new Error("The server's answer could not be read.");
    if (parsed.error) throw new Error(parsed.error.message ?? "The server returned an error.");
    return parsed.result;
  };
  await post({ id: 1, method: "initialize", params: { protocolVersion: PROTOCOL_VERSION, capabilities: {}, clientInfo: CLIENT } });
  await post({ method: "notifications/initialized" });
  const names: string[] = [];
  for (let id = 2, cursor: string | undefined; ; id++) {
    cursor = readTools(await post({ id, method: "tools/list", params: cursor ? { cursor } : {} }), names);
    if (!cursor) return names;
  }
}

/** The answer to one request in an event stream, read only as far as that: a server may keep the stream open. */
async function streamedAnswer(response: Response, id: number): Promise<string | undefined> {
  const answers = (line: string) => {
    if (!line.startsWith("data:")) return false;
    try { return (JSON.parse(line.slice(5)) as { id?: unknown } | null)?.id === id; } catch { return false; }
  };
  const reader = response.body?.getReader();
  const decoder = new TextDecoder();
  let rest = "";
  for (let part = await reader?.read(); part?.value; part = await reader?.read()) {
    const lines = (rest + decoder.decode(part.value, { stream: true })).split(/\r?\n/);
    rest = lines.pop()!;
    const found = lines.find(answers);
    if (!found) continue;
    void reader?.cancel().catch(() => undefined);
    return found.slice(5);
  }
  return answers(rest) ? rest.slice(5) : undefined;
}
