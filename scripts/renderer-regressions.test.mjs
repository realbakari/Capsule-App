import { expect, it } from "vitest";
import { runRegressions } from "./run-regressions.mjs";

it("keeps renderer interactions recoverable", { timeout: 180_000 }, async () => {
  const features = ["open-in/open-in", "channels/channels", "landing/landing", "review/review", "conversation/plan-mode", "conversation/turn-minimap", "appearance/backdrop", "toasts/toasts",
    "board/board", "conversation/approval-cards", "conversation/stash-panel", "shell/sidebar-project-filter", "landing/stage/stage", "landing/scenes/scenes"];
  const result = await runRegressions("renderer-regressions", ["styles.css", ...features.map((name) => `features/${name}.css`)], {
    script: "renderer-regressions.cjs",
    styleAttributes: ' id="composer-test-styles" media="not all"',
    // This runs all interaction, theme and narrow-screen suites. Hosted
    // runners can spend 37 seconds on interactions alone; leave room for
    // the remaining layout matrix, now with the board, Review hunk and
    // composer context phases. Individual DOM waits still fail in
    // 3–4 seconds, and phase markers identify a stalled section.
    limit: 150_000,
  });
  expect(result.code, result.output).toBe(0);
  expect(result.output).toContain("Board regressions passed");
  expect(result.output).toContain("Best-of-N regressions passed");
  expect(result.output).toContain("Feature review regressions passed");
  expect(result.output).toContain("Project action regressions passed");
  expect(result.output).toContain("Renderer regressions passed");
});
