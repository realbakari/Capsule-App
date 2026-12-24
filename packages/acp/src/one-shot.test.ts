import { chmodSync, existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { claudeOneShotArgs, codexOneShotArgs, runOneShot } from "./one-shot.js";

let root: string;
beforeEach(() => { root = mkdtempSync(path.join(tmpdir(), "capsule-one-shot-")); });
afterEach(() => rmSync(root, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 }));

/** A stand-in CLI: it records how it was called and what it was asked. */
function cli(body: string): string {
  const command = path.join(root, "cli");
  writeFileSync(command, `#!${process.execPath}
const fs = require("node:fs");
const args = process.argv.slice(2);
const log = (row) => fs.appendFileSync(${JSON.stringify(path.join(root, "calls"))}, JSON.stringify(row) + "\\n");
let input = ""; process.stdin.on("data", (chunk) => { input += chunk; }).on("end", () => { log({ args, input, cwd: process.cwd() }); ${body} });
`);
  chmodSync(command, 0o755);
  return command;
}
const calls = () => readFileSync(path.join(root, "calls"), "utf8").trim().split("\n").map((line) => JSON.parse(line) as { args: string[]; input: string; cwd: string });
const request = (more: object = {}) => ({ prompt: "Describe\nthis", schema: { type: "object" }, folder: path.join(root, "writing"), ...more });
const posix = it.skipIf(process.platform === "win32");

posix("asks Claude once, with nothing it could act with, away from the project", async () => {
  const command = cli(`process.stdout.write(JSON.stringify({ type: "result", is_error: false, structured_output: { subject: "Fix" } }));`);
  await expect(runOneShot({ protocol: "claude", command, name: "Claude Code" }, request())).resolves.toEqual({ subject: "Fix" });
  const [call] = calls();
  expect(call).toMatchObject({ input: "Describe\nthis", cwd: realpathSync(path.join(root, "writing")) });
  expect(call!.args).toEqual(claudeOneShotArgs({ type: "object" }));
  expect(call!.args[call!.args.indexOf("--tools") + 1]).toBe("");
  expect(call!.args).toEqual(expect.arrayContaining(["--no-session-persistence", "dontAsk"]));
  expect(claudeOneShotArgs({}, false)).toContain("--strict-mcp-config");
  expect(claudeOneShotArgs({}, true)).not.toContain("--strict-mcp-config");
});

posix("switches every Codex server off by name, and leaves nothing behind", async () => {
  const command = cli(`
    if (args.includes("list")) process.stdout.write(JSON.stringify([{ name: "a.b", enabled: true }, { name: "off", enabled: false }]));
    else fs.writeFileSync(args[args.indexOf("--output-last-message") + 1], JSON.stringify({ subject: "Fix" }));`);
  await expect(runOneShot({ protocol: "codex", command, name: "Codex" }, request())).resolves.toEqual({ subject: "Fix" });
  const [list, ask] = calls();
  expect(list!.input).toBe("");
  expect(ask!.args).toEqual(expect.arrayContaining(['mcp_servers={"a.b"={enabled=false}}', "features.shell_tool=false", 'web_search="disabled"', "--ephemeral", "read-only"]));
  expect(existsSync(ask!.args[ask!.args.indexOf("--output-schema") + 1]!)).toBe(false);
  expect(codexOneShotArgs("s", "a", []).join(" ")).not.toContain("mcp_servers");
});

posix("sends Codex nothing when its servers cannot be listed", async () => {
  const command = cli(`process.exit(args.includes("list") ? 2 : 0);`);
  await expect(runOneShot({ protocol: "codex", command, name: "Codex" }, request())).rejects.toThrow("Nothing was sent");
  expect(calls()).toHaveLength(1);
});

posix("says what the CLI said when it fails, and when its answer has no fields", async () => {
  await expect(runOneShot({ protocol: "claude", command: cli(`process.stdout.write(JSON.stringify({ type: "result", is_error: true, result: "Please run /login" })); process.exitCode = 1;`), name: "Claude Code" }, request())).rejects.toThrow("Claude Code could not write this: Please run /login");
  await expect(runOneShot({ protocol: "claude", command: cli(`process.stdout.write(JSON.stringify({ type: "result", result: "Fix it" }));`), name: "Claude Code" }, request())).rejects.toThrow("could not read");
  await expect(runOneShot({ protocol: "claude", command: path.join(root, "missing"), name: "Claude Code" }, request())).rejects.toThrow("was not found");
});

posix("stops when asked, and when it takes too long", async () => {
  const command = cli("setInterval(() => {}, 1000);");
  const stop = new AbortController();
  const running = runOneShot({ protocol: "claude", command, name: "Claude Code" }, request({ signal: stop.signal }));
  setTimeout(() => stop.abort(), 150);
  await expect(running).rejects.toThrow("Stopped.");
  await expect(runOneShot({ protocol: "claude", command, name: "Claude Code" }, request({ timeoutMs: 150 }))).rejects.toThrow("took longer");
});
