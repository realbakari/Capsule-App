import { expect, it } from "vitest";
import { runRegressions } from "./run-regressions.mjs";

/** The real components against a stand-in workspace, in a hidden window with a profile of its own. */
it("keeps feature screens truthful after errors, polls and theme changes", { timeout: 120_000 }, async () => {
  // In the app's own order: a feature's styles load with it, and styles.css comes last.
  const styles = ["features/settings/keybindings.css", "features/worktree-base/worktree-base.css", "features/harness/agent-store.css", "styles.css"];
  const result = await runRegressions("features/feature-regressions", styles, { limit: 100_000 });
  expect(result.code, result.output).toBe(0);
  expect(result.output).toContain("Feature regressions passed");
});
