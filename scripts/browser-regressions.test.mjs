import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { build } from "esbuild";
import { expect, it } from "vitest";
import { runElectron } from "./run-regressions.mjs";

it("executes browser tools against an isolated Electron page", { timeout: 30_000 }, async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "capsule-browser-regressions-"));
  try {
    const entry = path.join(directory, "test.cjs");
    await build({ entryPoints: ["apps/desktop/src/main/testing/browser-regressions.ts"], outfile: entry, bundle: true, platform: "node", format: "cjs", external: ["electron"] });
    const result = await runElectron(directory, [entry], 25_000);
    expect(result.code, result.output).toBe(0);
    expect(result.output).toContain("Browser regressions passed");
  } finally { await rm(directory, { recursive: true, force: true }); }
});
