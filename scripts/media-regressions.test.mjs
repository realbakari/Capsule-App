import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { build } from "esbuild";
import { expect, it } from "vitest";
import { bundleRegressions, runElectron } from "./run-regressions.mjs";

it("shows a project’s PDF, sound and video, and nothing outside the folder", { timeout: 70_000 }, async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "capsule-media-regressions-"));
  try {
    const entry = path.join(directory, "test.cjs");
    await build({ entryPoints: ["apps/desktop/src/main/testing/media-regressions.ts"], outfile: entry, bundle: true, platform: "node", format: "cjs", external: ["electron"] });
    const preview = await bundleRegressions(directory, "testing/media-preview-page", []);
    const result = await runElectron(directory, [entry, `--preview=${preview}`], 60_000);
    expect(result.code, result.output).toBe(0);
    expect(result.output).toContain("Media regressions passed");
  } finally { await rm(directory, { recursive: true, force: true }); }
});
