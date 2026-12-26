import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach } from "vitest";
import { ConfigService, type ConfigServiceOptions } from "./service.js";
import { createTrustStore } from "./trust.js";

const cleanups: Array<() => void> = [];
afterEach(() => {
  for (const cleanup of cleanups.splice(0).reverse()) cleanup();
});

export function temp(): string {
  const dir = mkdtempSync(path.join(tmpdir(), "capsule-config-"));
  cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

export function write(file: string, text: string | Buffer) {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text);
}

/** A temporary home with a user folder and a project. Every service it opens shares one trust store. */
export function configFixture({ watch, ...options }: Pick<ConfigServiceOptions, "safeMode" | "appVersion"> & { watch?: boolean } = {}) {
  const home = temp();
  const userDir = path.join(home, ".capsule");
  const project = path.join(home, "project");
  mkdirSync(project);
  let trusted: string | undefined;
  const trust = createTrustStore({ read: () => trusted, write: (value) => { trusted = value; } });
  const open = () => {
    const service = new ConfigService({ userDir, homeDir: home, lastGoodDir: path.join(home, "last-good"), trust, watch: watch ? { debounceMs: 40, pollMs: 25 } : false, ...options });
    service.load();
    cleanups.push(() => service.close());
    return service;
  };
  return {
    home,
    userDir,
    project,
    open,
    write,
    userFile: path.join(userDir, "settings.json"),
    projectFile: path.join(project, ".capsule", "settings.json"),
    localFile: path.join(project, ".capsule", "settings.local.json"),
  };
}
