import { readdir } from "node:fs/promises";
import { expect, it } from "vitest";
import { runRegressions } from "./run-regressions.mjs";

it("keeps the sidebar, panel bar, launcher, Review order and palette quiet and reachable", { timeout: 240_000 }, async () => {
  // The app imports feature stylesheets before styles.css, so they load in that order here too.
  const features = [];
  for (const folder of ["shell", "triage", "threads", "review", "best-of-n", "open-in", "apply"]) {
    for (const name of await readdir(`apps/desktop/src/renderer/src/features/${folder}`)) if (name.endsWith(".css")) features.push(`features/${folder}/${name}`);
  }
  const result = await runRegressions("testing/shell-chrome-regressions", [...features, "styles.css"], { limit: 200_000 });
  expect(result.code, result.output).toBe(0);
  expect(result.output).toContain("Shell chrome regressions passed");
});
