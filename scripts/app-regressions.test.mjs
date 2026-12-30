import { expect, it } from "vitest";
import { runRegressions } from "./run-regressions.mjs";

it("keeps the whole app's everyday paths working", { timeout: 120_000 }, async () => {
  // In the app's own order: a feature's styles load with it, and styles.css comes last.
  const styles = ["features/conversation/message-tools.css", "features/conversation/quote-selection.css", "styles.css"];
  const result = await runRegressions("testing/app-regressions", styles, { limit: 100_000, wholeApp: true });
  expect(result.code, result.output).toBe(0);
  expect(result.output).toContain("App regressions passed");
});
