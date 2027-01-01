import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { bundleRegressions, runElectron } from "./run-regressions.mjs";

// The checks mostly wait for the page, so the parts run side by side in windows of their own.
const PARTS = [
  { part: 1, covers: "the composer, ownership and panels", reports: ["Surface regressions passed (system)"] },
  { part: 2, covers: "the sidebar, follow-ups, recovery and the board", reports: ["Board regressions passed", "Best-of-N regressions passed", "Team, memory and second opinion regressions passed"] },
  { part: 3, covers: "activity, project actions and the composer's layout", reports: ["Feature review regressions passed", "Project action regressions passed"] },
  { part: 4, covers: "settings, previews, files and Markdown", reports: [] },
];
// A small machine cannot draw four windows at once in good time, so CI gives each of its Macs two: "1,4".
const wanted = process.env.CAPSULE_INTERFACE_PARTS?.split(",").map(Number) ?? PARTS.map(({ part }) => part);
const parts = PARTS.filter(({ part }) => wanted.includes(part));
if (parts.length !== wanted.length) throw new Error(`CAPSULE_INTERFACE_PARTS names a part that does not exist: ${process.env.CAPSULE_INTERFACE_PARTS}`);

const features = ["open-in/open-in", "teams/teams", "channels/channels", "review/review", "conversation/plan-mode", "conversation/turn-minimap", "appearance/backdrop", "toasts/toasts",
  "board/board", "conversation/approval-cards", "conversation/stash-panel", "conversation/composer-context", "conversation/dictation", "shell/sidebar-project-filter", "shell/sidebar-rows", "conversation/quotes", "conversation/options", "side-chat/side-chat", "onboarding/onboarding"];

let directory, bundle;
beforeAll(async () => {
  directory = await mkdtemp(path.join(os.tmpdir(), "capsule-renderer-regressions-"));
  bundle = await bundleRegressions(directory, "testing/renderer-regressions", ["styles.css", ...features.map((name) => `features/${name}.css`)], ' id="composer-test-styles" media="not all"');
}, 60_000);
afterAll(() => rm(directory, { recursive: true, force: true }));

it.concurrent.each(parts)("keeps renderer interactions recoverable: $covers", { timeout: 170_000 }, async ({ part, reports }) => {
  // A part takes about a minute on a hosted Mac with the others running. Individual DOM waits still fail
  // in ten seconds, and phase markers identify a stalled section.
  const result = await runElectron(directory, [path.resolve("scripts/renderer-regressions.cjs"), `--renderer-test-bundle=${bundle}`, `--renderer-test-part=${part}`], 150_000, `profile-${part}`);
  expect(result.code, result.output).toBe(0);
  for (const line of ["Renderer regressions passed", ...reports]) expect(result.output).toContain(line);
});
