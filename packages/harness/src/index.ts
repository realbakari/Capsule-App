import { spawnCommand as spawn, spawnCommandSync as spawnSync, stopChild } from "@capsule/process";
import { firstExecutablePath } from "./binary-path.js";
import { mergePath, readLoginShellEnvironment } from "./shell-env.js";
import { launchCommand } from "./store/plan.js";
import { accessSync, constants, existsSync, statSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  PRESET_HARNESSES,
  type AgentOverrides,
  type HarnessLoginState,
  type HarnessDoctorCheck,
  type HarnessDoctorReport,
  type HarnessId,
  type HarnessPreset,
  type HarnessReadiness,
  type HarnessStatus,
  isHarnessId,
} from "@capsule/shared";

export function extraBinDirs(): string[] {
  const home = os.homedir();
  return [
    "/opt/homebrew/bin",
    "/opt/homebrew/sbin",
    "/usr/local/bin",
    "/usr/bin",
    path.join(home, ".local", "bin"),
    path.join(home, ".claude", "bin"),
    path.join(home, ".codex", "bin"),
    path.join(home, ".cursor", "bin"),
    path.join(home, ".gemini", "bin"),
    path.join(home, ".grok", "bin"),
    path.join(home, ".opencode", "bin"),
    path.join(home, ".local", "share", "fnm", "current", "bin"),
    path.join(home, ".npm-global", "bin"),
    path.join(home, ".nvm", "current", "bin"),
  ];
}

function whichOnPath(binary: string): string | undefined {
  const finder = process.platform === "win32" ? "where" : "which";
  const result = spawnSync(finder, [binary], { encoding: "utf8", windowsHide: true });
  if (result.status !== 0) return undefined;
  return firstExecutablePath(result.stdout, process.platform);
}

/*
 * Where the agent store puts its shims. Searched right after PATH, so a copy
 * the user installed themselves always wins and a store install needs no
 * change to how an agent is launched.
 */
let managedBinDir: string | undefined;

export function setManagedBinDir(dir: string | undefined): void {
  managedBinDir = dir;
  binaryPathCache.clear();
}

/** Forget cached lookups and redraw harness readiness, after the store adds or removes a copy. */
export function notifyHarnessesChanged(): void {
  binaryPathCache.clear();
  onLoginStateSettled?.();
}

function managedCandidate(binary: string): string | undefined {
  if (!managedBinDir) return undefined;
  const names = process.platform === "win32" ? [`${binary}.cmd`, binary] : [binary];
  for (const name of names) {
    const candidate = path.join(managedBinDir, name);
    if (existsSync(candidate)) return candidate;
  }
  return undefined;
}

/** The user's own copy of a binary, ignoring the store's shims. */
export function userBinaryPath(binaries: string[]): string | undefined {
  for (const binary of binaries) {
    const found = whichOnPath(binary) ?? extraBinDirs().map((dir) => path.join(dir, binary)).find((candidate) => existsSync(candidate));
    if (found && !(managedBinDir && found.startsWith(managedBinDir + path.sep))) return found;
  }
  return undefined;
}

function locateBinary(binary: string): string | undefined {
  const fromPath = whichOnPath(binary);
  if (fromPath) return fromPath;
  const managed = managedCandidate(binary);
  if (managed) return managed;
  for (const dir of extraBinDirs()) {
    const candidate = path.join(dir, binary);
    if (existsSync(candidate)) return candidate;
  }
  return undefined;
}

function isExecutableFile(candidate: string): boolean {
  try {
    if (!statSync(candidate).isFile()) return false;
    if (process.platform !== "win32") accessSync(candidate, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

/**
 * The same search as `locateBinary` without spawning anything: PATH, the
 * store's shims, then the usual install folders, as file checks only. Cheap
 * enough to repeat for every missing agent each time the window is focused.
 */
function locateBinaryOnDisk(binary: string): string | undefined {
  const names = process.platform === "win32"
    ? (process.env.PATHEXT ?? ".EXE;.CMD;.BAT").split(";").map((ext) => `${binary}${ext.toLowerCase()}`).concat(binary)
    : [binary];
  const pathDirs = (process.env.PATH ?? "").split(path.delimiter).filter(Boolean);
  const dirs = [...pathDirs, ...(managedBinDir ? [managedBinDir] : []), ...extraBinDirs()];
  for (const dir of dirs) {
    for (const name of names) {
      const candidate = path.join(dir, name);
      if (isExecutableFile(candidate)) return candidate;
    }
  }
  return undefined;
}

/*
 * Locating a binary costs a synchronous `which`, which holds up the Electron
 * main process and every IPC call with it. probeHarnesses runs it per preset
 * on every refresh, and refresh fires on every connection/run/approval event.
 * Resolve each binary once per process instead; the Doctor action clears the
 * cache.
 *
 * A miss is different: an agent installed in a terminal after launch has to
 * show up without anyone pressing Check again. A miss older than
 * BINARY_MISS_TTL_MS is looked for again, on disk only.
 */
export const BINARY_MISS_TTL_MS = 15_000;
const binaryPathCache = new Map<string, { path?: string; at: number }>();

export function clearBinaryCache(): void {
  binaryPathCache.clear();
}

/** Takes up folders the person's shell has gained since launch, such as those of a tool installed a moment ago. */
export async function refreshSearchPath(): Promise<void> {
  const { PATH } = await readLoginShellEnvironment();
  if (PATH) process.env.PATH = mergePath(PATH, process.env.PATH);
  clearBinaryCache();
}

function resolveCached(binary: string, now: number): string | undefined {
  const cached = binaryPathCache.get(binary);
  let resolved: string | undefined;
  if (!cached) resolved = locateBinary(binary);
  else if (cached.path) resolved = existsSync(cached.path) ? cached.path : locateBinary(binary);
  else if (now - cached.at < BINARY_MISS_TTL_MS) return undefined;
  else resolved = locateBinaryOnDisk(binary);
  if (!cached || cached.path !== resolved || !resolved) binaryPathCache.set(binary, { path: resolved, at: now });
  return resolved;
}

export function whichBinary(binaries: string[]): string | undefined {
  const now = Date.now();
  for (const binary of binaries) {
    const resolved = resolveCached(binary, now);
    if (resolved) return resolved;
  }
  return undefined;
}

/**
 * Looks again, on disk, for every binary last seen missing. When one turned
 * up, readiness is redrawn: this is how an agent installed outside Capsule
 * appears without anyone pressing Check again.
 */
export function recheckMissingBinaries(): boolean {
  let found = false;
  const now = Date.now();
  for (const [binary, cached] of binaryPathCache) {
    if (cached.path) continue;
    const resolved = locateBinaryOnDisk(binary);
    binaryPathCache.set(binary, { path: resolved, at: now });
    if (resolved) found = true;
  }
  if (found) onLoginStateSettled?.();
  return found;
}

/*
 * Per-agent launch overrides from settings. The binary path replaces lookup
 * for the preset's launch command, and for its login probe when that is the
 * same program; arguments and environment are added at spawn.
 */
let agentOverrides: AgentOverrides = {};

export function setAgentOverrides(overrides: AgentOverrides | undefined): void {
  agentOverrides = overrides ?? {};
}

export function expandHome(value: string): string {
  return value === "~" ? os.homedir() : value.startsWith("~/") ? path.join(os.homedir(), value.slice(2)) : value;
}

/** The binary path the user set for this preset, expanded, or undefined. */
export function binaryOverride(harnessId: string): string | undefined {
  const raw = isHarnessId(harnessId) ? agentOverrides[harnessId]?.binaryPath : undefined;
  return raw ? expandHome(raw) : undefined;
}

/** How a caller finds a program on this computer; `whichBinary` unless the caller supplies its own. */
export type BinaryLookup = (binaries: string[]) => string | undefined;

/**
 * Where a preset's programs are: `launch` is what direct mode spawns, `login`
 * is what the sign-in probe runs. An override wins for the launch command, and
 * for login too when the preset signs in with that same program. Without an
 * override the answer is `lookup`'s, so a caller's own lookup stays the one
 * source of truth.
 */
export function harnessBinaries(preset: HarnessPreset, direct: boolean, lookup: BinaryLookup = whichBinary): { login?: string; launch?: string; overrideMissing?: string } {
  const override = binaryOverride(preset.id);
  const command = launchCommand(preset);
  const overridden = override && existsSync(override) ? override : undefined;
  const loginFound = lookup(preset.binaries);
  const login = overridden && command && preset.binaries.includes(command) ? overridden : loginFound;
  const launch = direct && command ? overridden ?? (override ? undefined : lookup([command])) : login;
  return { login, launch, ...(override && !overridden ? { overrideMissing: override } : {}) };
}

/** The program direct mode runs for `command`: the user's binary path when it is this preset's launch command. */
export function launchExecutable(command: string, harnessId?: string, lookup: BinaryLookup = whichBinary): string {
  const preset = harnessId ? presetFor(harnessId) : undefined;
  const override = preset && launchCommand(preset) === command ? binaryOverride(preset.id) : undefined;
  return override ?? lookup([command]) ?? command;
}

/** Extra arguments and environment for a direct spawn of this preset. */
export function launchExtras(harnessId: string): { args: string[]; env?: Record<string, string> } {
  const override = isHarnessId(harnessId) ? agentOverrides[harnessId] : undefined;
  const env = override?.env ? Object.fromEntries(Object.entries(override.env).map(([key, value]) => [key, expandHome(value)])) : undefined;
  return { args: override?.args ?? [], ...(env ? { env } : {}) };
}

/*
 * Sign-in probing: ask the CLI itself (`claude auth status`, `codex login
 * status`) before a run, rather than letting a turn fail mid-flight with an
 * opaque "Authentication required".
 *
 * Capsule never reads credentials — it only reads the CLI's exit code.
 */

/** Stderr signals that mean "your config file is broken", not "logged out". */
const CONFIG_INVALID_SIGNALS = ["parse", "config"];

/**
 * Pure classification so the decision is testable without spawning anything.
 *
 * Exit status alone is NOT sufficient: `claude auth status` exits 0 whether or
 * not you are signed in, and reports the answer in a JSON body
 * (`{"loggedIn": false, ...}`). `codex login status` exits 0 too and answers in
 * prose ("Logged in using ChatGPT"). So read the output first and only fall
 * back to the exit code when the output says nothing recognisable.
 */
export function classifyLoginProbe(input: {
  ok: boolean;
  stdout?: string;
  stderr?: string;
  spawnFailed?: boolean;
}): HarnessLoginState {
  // A probe we could not run at all tells us nothing; claiming "logged out"
  // would block a harness that is actually fine.
  if (input.spawnFailed) return "unknown";

  const stdout = (input.stdout ?? "").trim();
  if (stdout) {
    const structured = readStructuredLoginFlag(stdout);
    if (structured !== undefined) return structured ? "logged_in" : "logged_out";
    const lower = stdout.toLowerCase();
    if (/\bnot logged in\b|\bnot signed in\b|\blogged out\b|\bplease run\b/.test(lower)) {
      return "logged_out";
    }
    if (/\blogged in\b|\bsigned in\b|\bauthenticated\b/.test(lower)) return "logged_in";
  }

  const stderr = (input.stderr ?? "").toLowerCase();
  if (stderr && CONFIG_INVALID_SIGNALS.every((signal) => stderr.includes(signal))) {
    return "config_invalid";
  }
  return input.ok ? "logged_in" : "logged_out";
}

/** Reads a `loggedIn`-style boolean out of a JSON probe body, if present. */
function readStructuredLoginFlag(stdout: string): boolean | undefined {
  if (!stdout.startsWith("{")) return undefined;
  try {
    const parsed: unknown = JSON.parse(stdout);
    if (!parsed || typeof parsed !== "object") return undefined;
    const record = parsed as Record<string, unknown>;
    for (const key of ["loggedIn", "logged_in", "authenticated", "isLoggedIn"]) {
      if (typeof record[key] === "boolean") return record[key];
    }
    return undefined;
  } catch {
    return undefined;
  }
}

/** When a sign-in with an account ends, from the same answer. Someone who uses a key can still hold one, and it does not matter to them. */
export function readLoginEnd(stdout: string): string | undefined {
  try {
    const { loginExpiresAt: ends, authMethod } = JSON.parse(stdout) as Record<string, unknown>;
    return authMethod === "claude.ai" && typeof ends === "string" && Number.isFinite(Date.parse(ends)) ? new Date(ends).toISOString() : undefined;
  } catch { return undefined; } // Most agents answer in prose.
}

const LOGIN_PROBE_TIMEOUT_MS = 5_000;
const LOGIN_CACHE_TTL_MS = 60_000;

/* A second account lives in its own config folder, so its sign-in is checked with the same environment the agent gets. */
function probeEnv(harnessId: string): NodeJS.ProcessEnv {
  const extra = launchExtras(harnessId).env;
  return extra ? { ...process.env, ...extra } : process.env;
}

const loginStateCache = new Map<string, { state: HarnessLoginState; at: number; endsAt?: string }>();

export function clearLoginCache(): void {
  loginStateCache.clear();
  // A refusal may have been fixed since, so it is asked again. A sign-in that worked stays known.
  for (const [harnessId, state] of toldBySession) if (state === "logged_out") toldBySession.delete(harnessId);
}

/*
 * Agents with no login probe say whether they are signed in only when a session
 * starts: ACP `session/new` works, or answers -32000. Remember that answer so the
 * composer can offer Sign in instead of failing the next turn the same way, and
 * so nothing offers it to an agent that has just worked.
 */
const toldBySession = new Map<string, "logged_in" | "logged_out">();

export function noteAuthRequired(harnessId: string, required: boolean): void {
  const state = required ? "logged_out" : "logged_in";
  if (toldBySession.get(harnessId) === state) return;
  toldBySession.set(harnessId, state);
  onLoginStateSettled?.();
}

/**
 * Runs a preset's login probe and waits for the answer.
 *
 * Only for the moment a wrong answer costs something: the gate before a spawn,
 * and Doctor. Listing harnesses must not call this — see `probeLoginState`.
 */
export function probeLoginStateNow(
  preset: HarnessPreset,
  binaryPath?: string,
): HarnessLoginState | undefined {
  if (!preset.loginProbeArgs || !binaryPath) return undefined;
  const key = `${preset.id}:${binaryPath}`;
  const cached = loginStateCache.get(key);
  if (cached && Date.now() - cached.at < LOGIN_CACHE_TTL_MS) return cached.state;
  if (process.env.VITEST) return undefined;

  let state: HarnessLoginState;
  let endsAt: string | undefined;
  try {
    const result = spawnSync(binaryPath, preset.loginProbeArgs, {
      encoding: "utf8",
      timeout: LOGIN_PROBE_TIMEOUT_MS,
      windowsHide: true,
      env: probeEnv(preset.id),
    });
    state = classifyLoginProbe({
      ok: result.status === 0,
      stdout: result.stdout,
      stderr: result.stderr,
      spawnFailed: Boolean(result.error) || result.status === null,
    });
    endsAt = readLoginEnd(result.stdout);
  } catch {
    state = "unknown";
  }
  loginStateCache.set(key, { state, at: Date.now(), endsAt });
  return state;
}

const inFlightProbes = new Set<string>();
let onLoginStateSettled: (() => void) | undefined;

/** Called when a background probe changes an answer, so the UI can catch up. */
export function setLoginStateListener(listener: (() => void) | undefined): void {
  onLoginStateSettled = listener;
}

function refreshLoginStateInBackground(preset: HarnessPreset, binaryPath: string, key: string): void {
  if (inFlightProbes.has(key)) return;
  inFlightProbes.add(key);
  const previous = loginStateCache.get(key);
  const child = spawn(binaryPath, preset.loginProbeArgs ?? [], { stdio: ["ignore", "pipe", "pipe"], windowsHide: true, env: probeEnv(preset.id) });
  let stdout = "";
  let stderr = "";
  let settled = false;
  const timer = setTimeout(() => stopChild(child), LOGIN_PROBE_TIMEOUT_MS);
  child.stdout?.on("data", (chunk: Buffer) => {
    stdout += chunk.toString();
  });
  child.stderr?.on("data", (chunk: Buffer) => {
    stderr += chunk.toString();
  });
  const finish = (state: HarnessLoginState) => {
    if (settled) return;
    settled = true;
    clearTimeout(timer);
    inFlightProbes.delete(key);
    const endsAt = readLoginEnd(stdout);
    loginStateCache.set(key, { state, at: Date.now(), endsAt });
    if (state !== previous?.state || endsAt !== previous?.endsAt) onLoginStateSettled?.();
  };
  child.on("error", () => finish("unknown"));
  child.on("close", (code) => {
    finish(classifyLoginProbe({ ok: code === 0, stdout, stderr, spawnFailed: code === null }));
  });
}

/**
 * A preset's sign-in state as last known, never waiting for the answer.
 *
 * probeHarnesses runs on every refresh and refresh fires on every
 * connection/run/approval event, so this used to spawn `claude auth status`
 * and `codex login status` once a minute and block the Electron main process
 * — and with it every other IPC call — for over a second while they answered.
 * The probe now runs in the background and the listener re-renders when it
 * lands; a caller that must have the real answer asks `probeLoginStateNow`.
 */
export function probeLoginState(preset: HarnessPreset, binaryPath?: string): HarnessLoginState | undefined {
  if (!preset.loginProbeArgs || !binaryPath) return undefined;
  const key = `${preset.id}:${binaryPath}`;
  const cached = loginStateCache.get(key);
  if (cached && Date.now() - cached.at < LOGIN_CACHE_TTL_MS) return cached.state;
  if (process.env.VITEST) return cached?.state;
  refreshLoginStateInBackground(preset, binaryPath, key);
  return cached?.state;
}

export function describeReadiness(input: {
  preset: HarnessPreset;
  binaryPath?: string;
  gatewayConnected: boolean;
  acpxEnabled: boolean;
  dedicated: boolean;
  live: boolean;
  loginState?: HarnessLoginState;
  direct?: boolean;
}): { readiness: HarnessReadiness; detail: string } {
  if (input.live) {
    return {
      readiness: "running",
      detail: `${input.preset.name} is on a live ${input.preset.nativeCommand?.protocol.toUpperCase() ?? "ACP"} session.`,
    };
  }
  if (input.direct && !input.binaryPath) {
    return { readiness: "missing_cli", detail: input.preset.directInstallHint ?? `Install ${input.preset.name} on this computer before using direct mode. ${input.preset.installHint}` };
  }
  if (input.direct || (input.gatewayConnected && input.acpxEnabled)) {
    if (input.loginState === "config_invalid") {
      return {
        readiness: "needs_login",
        detail: `${input.preset.name}'s CLI config could not be read. Fix it, then run Doctor.`,
      };
    }
    if (input.loginState === "logged_out") {
      /*
       * Short, because this lands in the composer above the thread. It names no
       * computer, because direct mode has no Gateway host.
       */
      return {
        readiness: "needs_login",
        detail: `${input.preset.name} is not signed in. ${
          input.preset.loginHint ?? "Sign in to its CLI"
        }.`,
      };
    }
    if (input.dedicated) {
      return {
        readiness: "dedicated",
        detail: input.binaryPath
          ? `Detected ${input.binaryPath}. Code work in this project routes through ${input.preset.name}.`
          : `${input.preset.name} is dedicated. OpenClaw will spawn it on the Gateway host.`,
      };
    }
    return {
      readiness: "ready",
      detail: input.binaryPath
        ? `Detected ${input.binaryPath}. Dedicate it or spawn a session — Capsule will not install another copy.`
        : `${input.preset.name} is available through OpenClaw on the Gateway host. You do not install it inside Capsule.`,
    };
  }
  if (!input.gatewayConnected) {
    return {
      readiness: "gateway_offline",
      detail: input.binaryPath
        ? `Detected ${input.preset.name} at ${input.binaryPath}. Start the OpenClaw Gateway to spawn a session.`
        : `Start the OpenClaw Gateway. Capsule will pick up ${input.preset.name} from this Mac or the Gateway host — it is not installed in the app.`,
    };
  }
  return {
    readiness: "missing_acpx",
    detail:
      "The Gateway isn’t set up to run coding agents yet. Open Agents to finish setup.",
  };
}

export function probeHarnesses(input: {
  gatewayConnected: boolean;
  acpxEnabled: boolean;
  dedicatedByHarness: Record<string, string[]>;
  liveByHarness?: Record<string, string[]>;
  directHarnessIds?: string[];
}): HarnessStatus[] {
  return PRESET_HARNESSES.map((preset) => {
    const direct = input.directHarnessIds?.includes(preset.id) ?? false;
    const { login: loginBinaryPath, launch: binaryPath, overrideMissing } = harnessBinaries(preset, direct);
    const dedicatedProjectIds = input.dedicatedByHarness[preset.id] ?? [];
    const liveSessionIds = input.liveByHarness?.[preset.id] ?? [];
    const cacheKey = `${preset.id}:${loginBinaryPath}`;
    // A live session already proves auth, so one probe is enough there: it says when the sign-in ends.
    if (liveSessionIds.length > 0 && !loginStateCache.has(cacheKey)) probeLoginState(preset, loginBinaryPath);
    const loginState =
      liveSessionIds.length > 0 ? undefined
        : toldBySession.get(preset.id) === "logged_out" ? "logged_out"
          : probeLoginState(preset, loginBinaryPath) ?? (preset.loginProbeArgs ? undefined : toldBySession.get(preset.id));
    const loginEndsAt = loginStateCache.get(cacheKey)?.endsAt;
    const { readiness, detail } = describeReadiness({
      preset,
      binaryPath,
      gatewayConnected: input.gatewayConnected,
      acpxEnabled: input.acpxEnabled,
      dedicated: dedicatedProjectIds.length > 0,
      live: liveSessionIds.length > 0,
      loginState,
      direct,
    });
    return {
      ...preset,
      runtimeRoute: input.directHarnessIds?.includes(preset.id) ? "direct" : "openclaw",
      readiness,
      binaryPath,
      acpxEnabled: input.acpxEnabled,
      dedicatedProjectIds,
      liveSessionIds,
      detail: overrideMissing && !binaryPath ? `Nothing runs at ${overrideMissing}, the binary path set for ${preset.name}. Change it in Agents.` : detail,
      ...(loginState ? { loginState } : {}),
      ...(loginEndsAt ? { loginEndsAt } : {}),
    };
  });
}

export function localDoctorChecks(input: {
  preset: HarnessPreset;
  binaryPath?: string;
  gatewayConnected: boolean;
  acpxEnabled: boolean;
  loginState?: HarnessLoginState;
  acpxPermissionMode?: string;
  acpxPolicyKnown?: boolean;
  acpxAgentConfigured?: boolean;
  acpxAgentError?: string;
  /**
   * Direct mode drives the CLI from Capsule, so the Gateway and acpx are not
   * part of the answer. Reporting them red would tell someone to fix something
   * this run will never touch.
   */
  direct?: boolean;
}): HarnessDoctorCheck[] {
  return [
    {
      id: "cli",
      label: `${input.preset.name} on this computer`,
      ok: input.direct
        ? Boolean(input.binaryPath)
        : Boolean(input.binaryPath) || (input.gatewayConnected && input.acpxEnabled),
      detail: input.binaryPath
        ? `Picked up ${input.binaryPath}`
        : input.direct
          ? `${input.preset.directInstallHint ?? input.preset.installHint} Direct mode runs it from this computer, so it has to be on PATH.`
          : input.gatewayConnected && input.acpxEnabled
            ? "No local binary on PATH. OpenClaw can still spawn it on the Gateway host."
            : input.preset.installHint,
    },
    ...(input.preset.configFilePath
      ? [
          {
            id: "config",
            label: `${input.preset.name} config`,
            // Informational: Capsule does not read the harness's own config,
            // but Doctor should say where it lives when a run misbehaves.
            ok: true,
            detail: `${input.preset.configFilePath}${
              input.preset.providerLocked ? " · provider is fixed for this harness" : ""
            }`,
          },
        ]
      : []),
    ...(input.preset.loginProbeArgs
      ? [
          {
            id: "login",
            label: `${input.preset.name} sign-in`,
            ok: input.loginState === "logged_in" || input.loginState === undefined,
            detail:
              input.loginState === "logged_in"
                ? "Signed in."
                : input.loginState === "logged_out"
                  ? `${input.preset.loginHint ?? "Sign in to its CLI"} ${input.direct ? "on this computer" : "on the Gateway host"}.`
                  : input.loginState === "config_invalid"
                    ? "The CLI reported a broken config file."
                    : `Not checked (\`${input.preset.binaries[0]} ${(input.preset.loginProbeArgs ?? []).join(" ")}\` did not run).`,
          },
        ]
      : []),
    ...(input.direct
      ? [
          {
            id: "direct",
            label: "Direct mode",
            ok: true,
            detail: `Capsule runs \`${[
              input.preset.nativeCommand?.command ?? input.preset.directCommand?.command ?? input.preset.acpxCommand?.command ?? input.preset.binaries[0],
              ...(input.preset.nativeCommand?.args ?? input.preset.directCommand?.args ?? input.preset.acpxCommand?.args ?? []),
            ].join(" ")}\` on this computer and speaks ${input.preset.nativeCommand?.protocol.toUpperCase() ?? "ACP"} to it. No Gateway, no acpx.`,
          },
        ]
      : [
          {
            id: "gateway",
            label: "OpenClaw Gateway",
            ok: input.gatewayConnected,
            detail: input.gatewayConnected
              ? "Connected."
              : "Gateway is not running. Capsule looks for it at the configured URL (default ws://127.0.0.1:18789).",
          },
          {
            id: "acpx",
            label: "Coding agents on the Gateway",
            ok: input.acpxEnabled,
            // Doctor is where setup finishes, so the commands stay here and only here.
            detail: input.acpxEnabled
              ? "Ready. Coding agents run on the Gateway host."
              : "The Gateway isn’t set up to run coding agents yet. On the Gateway host, run openclaw plugins install @openclaw/acpx && openclaw config set plugins.entries.acpx.enabled true, then restart the Gateway. If plugins.allow is set, it must include acpx.",
          },
        ]),
    ...(!input.direct && input.acpxEnabled
      ? [
          {
            id: "acpx-permissions",
            label: "ACP headless tools",
            ok:
              !input.acpxPolicyKnown ||
              input.acpxPermissionMode === "approve-all" ||
              input.acpxPermissionMode === "deny-all",
            detail: !input.acpxPolicyKnown
              ? "Could not read plugin permissionMode. Spawn will set approve-all for Standard/Full, deny-all for Supervised."
              : input.acpxPermissionMode === "approve-all"
                ? "Gateway acpx is on approve-all. Standard and Full access can write and fetch without a TTY."
                : input.acpxPermissionMode === "deny-all"
                  ? "Gateway acpx is on deny-all (Supervised). Tools are refused; it never asks. Switch to Standard or Full for coding writes."
                  : "Gateway acpx is not approve-all (default is approve-reads). Writes and network die with Permission prompt unavailable. Capsule tries to set approve-all on spawn. If this stays red: openclaw config set plugins.entries.acpx.config.permissionMode approve-all && openclaw gateway restart",
          },
        ]
      : []),
    ...(!input.direct && input.preset.acpxCommand
      ? [
          {
            id: "acpx-agent",
            label: `${input.preset.name} ACP command`,
            ok: input.acpxAgentConfigured === true,
            detail:
              input.acpxAgentConfigured === true
                ? `Registered \`${input.preset.acpxCommand.command} ${(input.preset.acpxCommand.args ?? []).join(" ")}\` with OpenClaw acpx.`
                : input.acpxAgentError ??
                  `OpenClaw must map \`${input.preset.openclawAgentId}\` to \`${input.preset.acpxCommand.command} ${(input.preset.acpxCommand.args ?? []).join(" ")}\`. Run Doctor while the Gateway is connected.`,
          },
        ]
      : []),
  ];
}

export function buildDoctorReport(input: {
  harnessId: HarnessId;
  checks: HarnessDoctorCheck[];
  gatewayOutput?: string;
}): HarnessDoctorReport {
  const gateway = input.checks.find((check) => check.id === "gateway")?.ok ?? false;
  const acpx = input.checks.find((check) => check.id === "acpx")?.ok ?? false;
  const acpxAgent = input.checks.find((check) => check.id === "acpx-agent")?.ok ?? true;
  const direct = input.checks.some((check) => check.id === "direct");
  return {
    harnessId: input.harnessId,
    ready: direct ? input.checks.every((check) => check.ok) : gateway && acpx && acpxAgent,
    checks: input.checks,
    gatewayOutput: input.gatewayOutput,
  };
}

export function harnessAgentRecord(preset: HarnessPreset) {
  return {
    id: preset.id,
    name: preset.name,
    description: preset.description,
    runtime: "openclaw" as const,
    model: preset.openclawAgentId,
    skills: ["coding"],
    tools: [preset.nativeCommand?.protocol ?? "acp"],
    permissions: {
      filesystem: "approval" as const,
      terminal: "approval" as const,
      network: "allow" as const,
    },
    status: "idle" as const,
    kind: "agent" as const,
  };
}

export function presetFor(id: string): HarnessPreset | undefined {
  if (!isHarnessId(id)) return undefined;
  return PRESET_HARNESSES.find((preset) => preset.id === id);
}

export function isLiveHarnessState(state: string | undefined): boolean {
  return state === "spawning" || state === "running" || state === "waiting";
}

export {
  mergePath,
  readLoginShellEnvironment,
  reachThisComputer,
  SHELL_FIRST,
} from "./shell-env.js";
export * from "./store/index.js";
