import { expect, it } from "vitest";
import { mkdirSync, mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { endLeftovers, onEnded, spawnCommand, spawnCommandSync, stopChild } from "./index.js";

const launchers = process.platform === "win32"
  ? ["executable", "global.cmd", "local.cmd", "wrapper.bat", "path.cmd"]
  : ["executable"];

it.each(launchers)("preserves argv through %s in async and sync launches", async (launcher) => {
  const dir = mkdtempSync(path.join(tmpdir(), "capsule command "));
  try {
    const script = path.join(dir, "args.cjs");
    writeFileSync(script, "process.stdout.write(JSON.stringify(process.argv.slice(2)));");
    const args = ["", "with spaces", 'a"quote', "(parens)", "x&echo bad", "pipe|value", "https://example.test/?a=1&b=2", "trailing slash\\", "café", "literal^caret"];
    let command = process.execPath;
    let prefix = [script];
    const env = { ...process.env, ELECTRON_RUN_AS_NODE: "1" };
    if (launcher !== "executable") {
      const shimDir = launcher === "local.cmd" ? path.join(dir, "node_modules", ".bin") : dir;
      mkdirSync(shimDir, { recursive: true });
      command = path.join(shimDir, launcher === "wrapper.bat" ? "agent.bat" : "agent.cmd");
      prefix = [];
      writeFileSync(command, `@"${process.execPath}" "${script}" %*\r\n`);
      if (launcher === "path.cmd") {
        const pathKey = Object.keys(env).find((key) => key.toLowerCase() === "path") ?? "PATH";
        Object.assign(env, { [pathKey]: `${shimDir}${path.delimiter}${process.env[pathKey] ?? ""}` });
        command = "agent";
      }
    }
    const options = { windowsHide: true, env };
    const output = await new Promise<string>((resolve, reject) => {
      const child = spawnCommand(command, [...prefix, ...args], options);
      let stdout = "";
      let stderr = "";
      child.stdout?.on("data", (chunk) => { stdout += chunk; });
      child.stderr?.on("data", (chunk) => { stderr += chunk; });
      child.once("error", reject);
      child.once("close", (code) => code === 0 ? resolve(stdout) : reject(new Error(`exit ${code}: ${stderr}`)));
    });
    expect(JSON.parse(output)).toEqual(args);
    const result = spawnCommandSync(command, [...prefix, ...args], { ...options, encoding: "utf8" });
    expect(result.status, result.stderr || result.error?.message).toBe(0);
    expect(JSON.parse(result.stdout)).toEqual(args);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

it.skipIf(process.platform === "win32")("ends with the program, not with what it left running, and keeps its answer", async () => {
  const child = spawnCommand("/bin/sh", ["-c", "echo said; sleep 30 & echo $!; exit 2"], { stdio: ["ignore", "pipe", "pipe"] });
  let output = "";
  child.stdout!.on("data", (chunk) => { output += chunk; });
  const calls: Array<number | null> = [];
  await new Promise<void>((resolve) => onEnded(child, (code) => { calls.push(code); resolve(); }));
  const [said, left] = output.trim().split("\n");
  expect([calls, said]).toEqual([[2], "said"]);
  // Zero would be this test's own group.
  expect(Number(left)).toBeGreaterThan(1);
  // Still running, as it would be after the same command in a terminal.
  expect(() => process.kill(Number(left), 0)).not.toThrow();
  process.kill(Number(left));
  await new Promise((resolve) => child.once("close", resolve));
  expect(calls).toEqual([2]);
});

it.skipIf(process.platform === "win32").each([["one that stops when asked", ""], ["one that ignores the request", "process.on('SIGTERM', () => {});"]])("ends a server its parent left running: %s", async (_, ignores) => {
  const env = { ...process.env, ELECTRON_RUN_AS_NODE: "1" };
  const server = `${ignores}process.stdout.write("up"); setInterval(() => {}, 1000)`;
  const parent = `const child = require("node:child_process").spawn(process.execPath, ["-e", ${JSON.stringify(server)}], { stdio: ["ignore", "pipe", "ignore"] });
    child.stdout.once("data", () => { process.stdout.write(String(child.pid)); child.stdout.destroy(); child.unref(); })`;
  const child = spawnCommand(process.execPath, ["-e", parent], { env, detached: true, stdio: ["ignore", "pipe", "ignore"] });
  let output = "";
  child.stdout!.on("data", (chunk) => { output += chunk; });
  await new Promise((resolve) => child.once("close", resolve));
  const running = () => { try { process.kill(Number(output), 0); return true; } catch { return false; } };
  expect(running()).toBe(true);
  stopChild(child, "SIGTERM", true);
  await endLeftovers(child, Date.now() + 300);
  await expect.poll(running).toBe(false);
});
