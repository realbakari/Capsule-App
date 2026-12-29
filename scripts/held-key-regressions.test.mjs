import { expect, it } from "vitest";
import { runRegressions } from "./run-regressions.mjs";

/** Real key presses held down in a hidden window, with a profile of its own. */
it("makes one press of Enter or Escape do one thing", { timeout: 120_000 }, async () => {
  const result = await runRegressions("testing/held-key-regressions", ["styles.css"], { limit: 100_000 });
  expect(result.code, result.output).toBe(0);
  expect(result.output).toContain("Held key regressions passed");
});
