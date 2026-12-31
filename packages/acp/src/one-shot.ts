import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { spawnCommand, stopChild } from "@capsule/process";

/*
 * One question to a CLI and one structured answer. No conversation is opened
 * or saved, and the CLI gets no tools, hooks, plugins or MCP servers: the
 * question carries text from a repository, and nothing in it may act.
 */
export interface OneShotRequest {
  prompt: string;
  /** JSON Schema of the answer. */
  schema: object;
  /** An empty folder of Capsule's own. The CLI never runs in the project. */
  folder: string;
  signal?: AbortSignal;
  timeoutMs?: number;
}

export interface OneShotLaunch {
  protocol: "claude" | "codex";
  command: string;
  name: string;
  env?: NodeJS.ProcessEnv;
}

const TIMEOUT = 120_000;
const OUTPUT_LIMIT = 4 * 1024 * 1024;

/** Where an organization pins Claude's MCP servers; Claude then refuses the flag that turns them off. */
export const MANAGED_MCP = process.platform === "darwin" ? "/Library/Application Support/ClaudeCode/managed-mcp.json"
  : process.platform === "win32" ? "C:\\Program Files\\ClaudeCode\\managed-mcp.json" : "/etc/claude-code/managed-mcp.json";

export function claudeOneShotArgs(schema: object, managedMcp = existsSync(MANAGED_MCP)): string[] {
  return ["--print", "--output-format", "json", "--json-schema", JSON.stringify(schema),
    // The person's own settings can hold how Claude signs in. A project's never apply here.
    "--setting-sources", "user", "--settings", JSON.stringify({ disableAllHooks: true, effortLevel: "low" }),
    "--tools", "", "--permission-mode", "dontAsk", "--disable-slash-commands", "--no-session-persistence",
    ...(managedMcp ? [] : ["--strict-mcp-config"])];
}

/** Everything that would let Codex act, off. Its read-only sandbox does not reach MCP servers or a web search. */
const CODEX_OFF = ["apps", "connectors", "plugins", "hooks", "shell_tool", "unified_exec", "view_image", "image_generation", "computer_use", "browser_use", "in_app_browser"]
  .flatMap((feature) => ["-c", `features.${feature}=false`]).concat("-c", 'web_search="disabled"');

export function codexOneShotArgs(schemaFile: string, answerFile: string, mcpServers: readonly string[]): string[] {
  // A table is merged into the person's own, so each server is switched off by name.
  const servers = mcpServers.length ? ["-c", `mcp_servers={${mcpServers.map((name) => `${JSON.stringify(name)}={enabled=false}`).join(",")}}`] : [];
  return ["exec", ...servers, ...CODEX_OFF, "-c", 'model_reasoning_effort="low"', "--ephemeral", "--skip-git-repo-check",
    "--sandbox", "read-only", "--color", "never", "--output-schema", schemaFile, "--output-last-message", answerFile, "-"];
}

export async function runOneShot(launch: OneShotLaunch, request: OneShotRequest): Promise<unknown> {
  await mkdir(request.folder, { recursive: true });
  // Codex cannot open a path that runs through a link, as a temporary folder's may.
  const cwd = await realpath(request.folder);
  const run = (args: string[], input: string, timeoutMs: number) => runCommand(launch, args, { cwd, input, timeoutMs, signal: request.signal });
  const timeoutMs = request.timeoutMs ?? TIMEOUT;
  if (launch.protocol === "claude") {
    const { stdout, stderr, code } = await run(claudeOneShotArgs(request.schema), request.prompt, timeoutMs);
    const result = claudeResult(stdout);
    if (code !== 0 || result?.is_error || !result) throw new Error(failure(launch.name, result?.text || stderr || (result ? "" : stdout), code));
    if (result.structured_output === undefined) throw new Error(`${launch.name} answered in a form Capsule could not read. Update it and try again.`);
    return result.structured_output;
  }
  const scratch = await realpath(await mkdtemp(path.join(tmpdir(), "capsule-writing-")));
  try {
    const schemaFile = path.join(scratch, "schema.json");
    const answerFile = path.join(scratch, "answer.json");
    await writeFile(schemaFile, JSON.stringify(request.schema));
    const listed = await run([...CODEX_OFF, "mcp", "list", "--json"], "", Math.min(15_000, timeoutMs));
    const { stderr, stdout, code } = await run(codexOneShotArgs(schemaFile, answerFile, enabledServers(launch.name, listed)), request.prompt, timeoutMs);
    if (code !== 0) throw new Error(failure(launch.name, stderr || stdout, code));
    try { return JSON.parse(await readFile(answerFile, "utf8")); }
    catch { throw new Error(`${launch.name} answered in a form Capsule could not read. Update it and try again.`); }
  } finally { await rm(scratch, { recursive: true, force: true }); }
}

/** Without this list its servers could act on the question, so a list that cannot be read ends the run. */
function enabledServers(name: string, listed: { stdout: string; code: number | null }): string[] {
  try {
    const rows: unknown = JSON.parse(listed.stdout);
    if (listed.code === 0 && Array.isArray(rows)) {
      return rows.flatMap((row: { name?: unknown; enabled?: unknown }) => typeof row?.name === "string" && row.enabled !== false ? [row.name] : []);
    }
  } catch { /* Reported below. */ }
  throw new Error(`${name} did not say which MCP servers it uses, so Capsule could not turn them off for this. Nothing was sent.`);
}

function claudeResult(stdout: string): { is_error?: boolean; structured_output?: unknown; text?: string } | undefined {
  try {
    const parsed: unknown = JSON.parse(stdout);
    // `verbose` in the person's settings prints every message, the result last.
    const row = (Array.isArray(parsed) ? parsed.filter((item: { type?: unknown }) => item?.type === "result").at(-1) : parsed) as Record<string, unknown> | null;
    if (!row || typeof row !== "object") return undefined;
    const errors = Array.isArray(row.errors) ? row.errors.filter((item): item is string => typeof item === "string").join("\n") : "";
    return { is_error: row.is_error === true, structured_output: row.structured_output, text: typeof row.result === "string" ? row.result : errors };
  } catch { return undefined; }
}

function failure(name: string, output: string, code: number | null): string {
  const lines = output.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const said = lines.slice(-3).join(" ").slice(0, 400);
  return said ? `${name} could not write this: ${said}` : `${name} stopped before it answered${code === null ? "" : ` (exit ${code})`}.`;
}

function runCommand(launch: OneShotLaunch, args: string[], options: { cwd: string; input: string; timeoutMs: number; signal?: AbortSignal }): Promise<{ stdout: string; stderr: string; code: number | null }> {
  return new Promise((resolve, reject) => {
    if (options.signal?.aborted) { reject(new Error("Stopped.")); return; }
    const child = spawnCommand(launch.command, args, {
      cwd: options.cwd, env: launch.env ?? process.env, stdio: ["pipe", "pipe", "pipe"], windowsHide: true, detached: process.platform !== "win32",
    });
    let stdout = "";
    let stderr = "";
    let stopped: string | undefined;
    let force: ReturnType<typeof setTimeout> | undefined;
    const stop = (reason: string) => {
      if (stopped) return;
      stopped = reason;
      stopChild(child, "SIGTERM", true);
      force = setTimeout(() => stopChild(child, "SIGKILL", true), 2_000);
    };
    const abort = () => stop("Stopped.");
    const timer = setTimeout(() => stop(`${launch.name} took longer than ${Math.round(options.timeoutMs / 1000)} seconds and was stopped.`), options.timeoutMs);
    options.signal?.addEventListener("abort", abort, { once: true });
    const settle = () => { clearTimeout(timer); clearTimeout(force); options.signal?.removeEventListener("abort", abort); };
    child.stdout?.setEncoding("utf8");
    child.stderr?.setEncoding("utf8");
    child.stdout?.on("data", (chunk: string) => { stdout += chunk; if (stdout.length > OUTPUT_LIMIT) stop(`${launch.name} answered with too much text.`); });
    child.stderr?.on("data", (chunk: string) => { stderr = (stderr + chunk).slice(-8_192); });
    child.on("error", (error: NodeJS.ErrnoException) => {
      settle();
      reject(new Error(error.code === "ENOENT" ? `${launch.name} was not found on this computer.` : `${launch.name} could not start: ${error.message}`));
    });
    child.on("close", (code) => {
      settle();
      if (stopped) reject(new Error(stopped));
      else resolve({ stdout, stderr, code });
    });
    // A CLI that leaves before reading its question says why through its exit.
    child.stdin?.on("error", () => undefined);
    child.stdin?.end(options.input);
  });
}
