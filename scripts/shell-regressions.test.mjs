import { expect, it } from "vitest";
import { runRegressions } from "./run-regressions.mjs";

/** The real components against a stand-in workspace, in a hidden window with a profile of its own. */
it("keeps the shell and conversation controls doing what they say", { timeout: 120_000 }, async () => {
  // In the app's own order: a feature's styles load with it, and styles.css comes last.
  const styles = ["features/shell/folder-drop.css", "features/shell/file-tree.css", "styles.css"];
  const result = await runRegressions("features/shell/shell-regressions", styles, { limit: 100_000 });
  expect(result.code, result.output).toBe(0);
  expect(result.output).toContain("Shell regressions passed");
});
