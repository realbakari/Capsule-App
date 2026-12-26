#!/usr/bin/env node
/**
 * Boots the built app, waits for its workspace, and requires a normal quit.
 *
 * Nothing else in the gate runs the app. Typecheck, lint, the unit tests and
 * the production build all passed on a main bundle that could not load
 * node-pty's native binding, and the first thing that noticed was a person
 * opening the window. This is the cheapest check that would have caught it.
 */
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { resolveElectronBinary, UNATTENDED } from "./electron-path.mjs";
import { readPackageVersion } from "./check-release-version.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const desktop = path.join(root, "apps/desktop");
const mainBundle = path.join(desktop, "out/main/index.js");
const packagedExecutable = process.env.CAPSULE_SMOKE_EXECUTABLE;
// macOS loads the workspace twice to exercise close/reopen before shutdown.
const SMOKE_WINDOW_MS = process.platform === "darwin" ? 60_000 : 25_000;
const expectedVersion = readPackageVersion();

/*
 * Things that mean the app is broken, not that the machine is offline. A
 * Gateway that is not running, a missing API key or a failed update check are
 * all normal on a developer's laptop and must not fail the build.
 */
const FATAL_PATTERNS = [
  "App threw an error during load",
  "A JavaScript error occurred in the main process",
  "Cannot find module",
  "MODULE_NOT_FOUND",
  "Failed to load native module",
  "Refused to execute",
  "Refused to load",
  "Uncaught Exception",
  "Uncaught Error",
  "Uncaught TypeError",
  "Uncaught ReferenceError",
  "Failed to load Capsule state",
  "Capsule shutdown cleanup failed",
  "Capsule shutdown Error",
];

/*
 * The check that matters. A list of failure strings is always one phrasing
 * behind reality; the app printing this means it reached a loaded window,
 * whatever else appeared on the way.
 */
const READY_MARKER = /capsule: window ready \((\d+)\)/u;
// Loading HTML is not enough: React must load the workspace and paint it.
const WORKSPACE_MARKER = "capsule: workspace ready";
const SHUTDOWN_MARKER = "capsule: shutdown complete";
const VERSION_MARKER = /capsule: app version ([^\r\n]+)/u;

if (!packagedExecutable && !fs.existsSync(mainBundle)) {
  console.error(`No build to smoke test at ${mainBundle}. Run: pnpm build`);
  process.exit(1);
}

const electron = packagedExecutable ?? resolveElectronBinary();
// Its own user data directory: a smoke test must not touch the database, the
// settings or the window state of the app you actually use.
const userData = fs.mkdtempSync(path.join(os.tmpdir(), "capsule-smoke-"));
// On every way out, a failed seed or launch included: the folder can hold a copy of real conversations.
process.on("exit", () => fs.rmSync(userData, { recursive: true, force: true }));

// Opt in to a consistent, one-way snapshot of an open database. Never cp an
// active SQLite file without its WAL. Only the new copy is sanitized or opened.
const sourceDatabase = process.env.CAPSULE_SMOKE_SEED_DATABASE;
if (sourceDatabase) {
  if (!fs.statSync(sourceDatabase).isFile()) throw new Error("Smoke seed must be a database file");
  const state = path.join(userData, "state");
  fs.mkdirSync(state);
  const destination = path.join(state, "capsule.sqlite");
  execFileSync("sqlite3", [sourceDatabase, `VACUUM INTO '${destination.replaceAll("'", "''")}';`]);
  // Do not migrate credentials, enable watchers or restore machine settings
  // from the copied profile. Conversations and recorded runs remain intact.
  execFileSync("sqlite3", [destination, "DELETE FROM settings;"]);
}

/*
 * The switch goes before the app path: everything after it is handed to the
 * app as its own argv, so Chromium never saw it and the smoke test was
 * writing to the real profile — the database and window state of the app you
 * actually use.
 */
const env = { ...process.env, OPENCLAW_GATEWAY_TOKEN: "", VERCEL_OIDC_TOKEN: "", ELECTRON_ENABLE_LOGGING: "1", CAPSULE_SMOKE_TEST: "1" };
// Test bundled assets, even when invoked from a development shell.
delete env.ELECTRON_RUN_AS_NODE;
delete env.ELECTRON_RENDERER_URL;
const child = spawn(electron, [`--user-data-dir=${userData}`, ...(packagedExecutable ? [] : [desktop, ...UNATTENDED])], {
  cwd: desktop,
  stdio: ["ignore", "pipe", "pipe"],
  env,
});

let output = "";
child.stdout.on("data", (chunk) => (output += chunk.toString()));
child.stderr.on("data", (chunk) => (output += chunk.toString()));

let timedOut = false;
const timer = setTimeout(() => {
  timedOut = true;
  // This is only the child we spawned with the throwaway profile. A native
  // error dialog can prevent graceful termination after the deadline.
  child.kill("SIGKILL");
}, SMOKE_WINDOW_MS);

child.on("error", (error) => {
  clearTimeout(timer);
  console.error(`Could not launch Electron: ${error.message}`);
  process.exit(1);
});

child.on("exit", (code) => {
  clearTimeout(timer);

  const failures = FATAL_PATTERNS.filter((pattern) => output.includes(pattern));
  if (!output.includes(WORKSPACE_MARKER)) failures.push("workspace never finished loading");
  if (!output.includes("capsule: reloaded workspace ready")) failures.push("workspace never recovered after reload");
  if (!output.includes(SHUTDOWN_MARKER)) failures.push("normal shutdown never finished");
  if (process.platform === "darwin") {
    if (!output.includes("capsule: closed-window events delivered")) failures.push("closed window blocked background events");
    if (!output.includes("capsule: reopened workspace closed before quit")) failures.push("workspace did not reopen and close before quitting");
  }
  if (timedOut) failures.push("startup or shutdown exceeded its deadline");
  const ready = READY_MARKER.exec(output);
  if (!ready) failures.push("the window never finished loading");
  else if (ready[1] !== "1") failures.push(`the app opened ${ready[1]} windows, not 1`);
  const version = VERSION_MARKER.exec(output)?.[1];
  if (version !== expectedVersion) failures.push(`running version ${version ?? "unknown"} does not match ${expectedVersion}`);
  // Exiting on its own before the window is up is a failure too, however
  // quietly it happened.
  if (!timedOut && code !== 0) failures.push(`exited with code ${code}`);

  if (failures.length > 0) {
    console.error("Smoke test failed:");
    for (const failure of failures) console.error(` - ${failure}`);
    console.error(`\n${output}`);
    process.exit(1);
  }
  console.log(`Smoke test passed: Capsule ${expectedVersion} loaded its workspace in one window${process.platform === "darwin" ? ", delivered events after close, reopened, closed again" : ""} and quit cleanly.`);
  process.exit(0);
});
