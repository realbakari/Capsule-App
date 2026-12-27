import { expect, it } from "vitest";
import { runRegressions } from "./run-regressions.mjs";

it("keeps the whole app's everyday paths working", { timeout: 120_000 }, async () => {
  const result = await runRegressions("testing/app-regressions", ["styles.css"], { limit: 100_000, wholeApp: true });
  expect(result.code, result.output).toBe(0);
  expect(result.output).toContain("App regressions passed");
});
