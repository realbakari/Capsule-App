import { expect, it } from "vitest";
import { runRegressions } from "./run-regressions.mjs";

it("keeps approval, question and settings controls safe and recoverable", { timeout: 120_000 }, async () => {
  const styles = ["styles.css", "features/conversation/approval-cards.css", "features/questions/questions.css"];
  const result = await runRegressions("testing/control-regressions", styles, { limit: 100_000 });
  expect(result.code, result.output).toBe(0);
  expect(result.output).toContain("Control regressions passed");
});
