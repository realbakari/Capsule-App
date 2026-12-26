#!/usr/bin/env node
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

await import("./ensure-electron.mjs");
const { resolveElectronBinary } = await import("./electron-path.mjs");

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const electronBin = resolveElectronBinary();
const vitest = path.join(root, "node_modules/vitest/vitest.mjs");

// The tests write to a temporary folder of this run's own, so nothing they leave outlives it.
// The name is short because a socket path may only be about a hundred characters.
const scratch = mkdtempSync(path.join(tmpdir(), "ct-"));
const clear = () => rmSync(scratch, { recursive: true, force: true, maxRetries: 3 });

const args = process.argv.slice(2);
const child = spawn(electronBin, [vitest, ...(args.includes("--watch") ? [] : ["run"]), ...args], {
  cwd: root,
  stdio: "inherit",
  env: { ...process.env, ELECTRON_RUN_AS_NODE: "1", TMPDIR: scratch, TMP: scratch, TEMP: scratch },
});

for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(signal, () => child.kill(signal));

child.on("exit", (code, signal) => {
  clear();
  if (signal) {
    process.removeAllListeners(signal);
    process.kill(process.pid, signal);
  }
  process.exit(code ?? 1);
});
