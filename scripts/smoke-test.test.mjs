import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

const script = path.join(path.dirname(fileURLToPath(import.meta.url)), "smoke-test.mjs");

it("removes the temporary profile when the app or its seed cannot be opened", () => {
  const temp = mkdtempSync(path.join(tmpdir(), "smoke-"));
  const missing = path.join(temp, "missing");
  try {
    for (const seed of [undefined, missing]) {
      const env = { ...process.env, TMPDIR: temp, TMP: temp, TEMP: temp, CAPSULE_SMOKE_EXECUTABLE: missing };
      delete env.CAPSULE_SMOKE_SEED_DATABASE;
      if (seed) env.CAPSULE_SMOKE_SEED_DATABASE = seed;
      const run = spawnSync(process.execPath, [script], { env, encoding: "utf8" });
      expect(run.status, run.stderr).toBe(1);
      expect(readdirSync(temp)).toEqual([]);
    }
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});
