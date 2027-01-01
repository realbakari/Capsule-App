import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, vi } from "vitest";
import * as harness from "@capsule/harness";
import { PRESET_HARNESSES } from "@capsule/shared";
import { CapsuleEngine, type CapsuleEngineOptions } from "./engine.js";

export const cleanups: Array<() => Promise<void> | void> = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
  vi.restoreAllMocks();
});

export function temp(prefix: string): string {
  const dir = mkdtempSync(path.join(tmpdir(), prefix));
  // Windows can hold a file for a moment after its process has let go.
  cleanups.push(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
  return dir;
}

export function write(file: string, text: string) {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text);
}

/** An engine on the mock runtime that keeps its data in `dir`, not started yet. */
export function engineIn(dir: string, options: Partial<CapsuleEngineOptions> = {}): CapsuleEngine {
  const engine = new CapsuleEngine({ databasePath: path.join(dir, "state.sqlite"), userDataDir: dir, autoConnect: false, ...options });
  cleanups.push(() => engine.stop());
  return engine;
}

/** The same, with its settings under `profile/home/.capsule` and no stored secrets. */
export function profileEngine(profile: string, safeMode?: boolean): CapsuleEngine {
  const engine = engineIn(profile, { configDir: path.join(profile, "home", ".capsule"), safeMode, skillsDir: path.resolve(import.meta.dirname, "../../../apps/desktop/skills") });
  for (const method of ["get", "set", "delete"] as const) vi.spyOn(engine.keychain, method).mockResolvedValue(undefined);
  return engine;
}

/** A repository with one commit, in a folder of its own inside `dir`. */
export function repositoryFixture(prefix: string) {
  const dir = temp(prefix);
  const repository = path.join(dir, "repository");
  mkdirSync(repository);
  const git = (...args: string[]) => execFileSync("git", args, { cwd: repository, encoding: "utf8" });
  git("init", "-q", "-b", "main");
  git("config", "user.email", "capsule@example.test");
  git("config", "user.name", "Capsule Test");
  writeFileSync(path.join(repository, "README.md"), "base\n");
  git("add", "README.md");
  // Two made in the same second would otherwise begin with one and the same commit.
  git("commit", "-qm", "initial", "-m", prefix);
  return { dir, repository, git };
}

/** A temporary folder for a test whose agent is a script run by this Node, signed in as far as Capsule knows. */
export function agentDirectory(prefix: string): string {
  const dir = realpathSync(temp(prefix));
  cleanups.push(() => { vi.unstubAllEnvs(); });
  vi.stubEnv("ELECTRON_RUN_AS_NODE", "1");
  vi.stubEnv("CLAUDE_CONFIG_DIR", path.join(dir, "cli-state"));
  vi.spyOn(harness, "probeLoginStateNow").mockReturnValue("unknown");
  vi.spyOn(harness, "whichBinary").mockReturnValue(process.execPath);
  return dir;
}

/** Puts the package's scripted agent, playing `scenario`, in place of the real CLI. */
export function useScriptedAgent(id: "claude" | "codex", scenario: string) {
  const preset = PRESET_HARNESSES.find((item) => item.id === id)!;
  const original = preset.nativeCommand;
  cleanups.push(() => { preset.nativeCommand = original; });
  preset.nativeCommand = { protocol: id, command: process.execPath, args: [fileURLToPath(new URL(`../../${id}/src/fixtures/agent.mjs`, import.meta.url)), scenario] };
}
