import { spawn } from "node:child_process";
import { mkdtemp, writeFile, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { build } from "esbuild";
import { afterAll, beforeAll, expect, it } from "vitest";
import { resolveElectronBinary, UNATTENDED } from "./electron-path.mjs";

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

let directory, script;
beforeAll(async () => {
  directory = await mkdtemp(path.join(os.tmpdir(), "capsule-renderer-regressions-"));
  const bundle = await build({
    entryPoints: ["apps/desktop/src/renderer/src/testing/renderer-regressions.tsx"],
    bundle: true, write: false, platform: "browser", format: "iife", jsx: "automatic",
    loader: { ".css": "empty" },
    define: { "process.env.NODE_ENV": '"test"' },
    plugins: [{ name: "test-workspace", setup(builder) {
      builder.onResolve({ filter: /(?:\/lib\/workspace|^\.\/workspace)$/ }, () => ({ path: "workspace", namespace: "test" }));
      builder.onLoad({ filter: /.*/, namespace: "test" }, () => ({ contents: `export const useWorkspace = () => window.testWorkspace;`, loader: "js", resolveDir: process.cwd() }));
    } }],
  });
  script = path.join(directory, "test.js");
  await writeFile(script, bundle.outputFiles[0].text);
  const composerStyles = (await readFile("packages/ui/src/tokens.css", "utf8")) + (await readFile("apps/desktop/src/renderer/src/styles.css", "utf8")).replace('@import "@capsule/ui/tokens.css";', "") + (await readFile("apps/desktop/src/renderer/src/features/open-in/open-in.css", "utf8")) + (await readFile("apps/desktop/src/renderer/src/features/channels/channels.css", "utf8")) + (await readFile("apps/desktop/src/renderer/src/features/landing/landing.css", "utf8")) + (await readFile("apps/desktop/src/renderer/src/features/review/review.css", "utf8")) + (await readFile("apps/desktop/src/renderer/src/features/conversation/plan-mode.css", "utf8")) + (await readFile("apps/desktop/src/renderer/src/features/conversation/turn-minimap.css", "utf8")) + (await readFile("apps/desktop/src/renderer/src/features/appearance/backdrop.css", "utf8")) + (await readFile("apps/desktop/src/renderer/src/features/toasts/toasts.css", "utf8"));
  const panelStyles = await Promise.all(["board/board", "conversation/approval-cards", "conversation/stash-panel", "shell/sidebar-project-filter", "landing/stage/stage", "landing/scenes/scenes"].map(name =>
    readFile(`apps/desktop/src/renderer/src/features/${name}.css`, "utf8")));
  await writeFile(path.join(directory, "index.html"), '<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; img-src \'self\' data:"><style id="composer-test-styles" media="not all">' + composerStyles + panelStyles.join("\n") + '</style><div id="root"></div>');
}, 60_000);
afterAll(() => rm(directory, { recursive: true, force: true }));

it.concurrent.each(parts)("keeps renderer interactions recoverable: $covers", { timeout: 170_000 }, async ({ part, reports }) => {
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  const result = await new Promise((resolve, reject) => {
    const child = spawn(resolveElectronBinary(), [`--user-data-dir=${path.join(directory, `profile-${part}`)}`, path.resolve("scripts/renderer-regressions.cjs"), `--renderer-test-bundle=${script}`, `--renderer-test-part=${part}`, ...UNATTENDED], { env, stdio: ["ignore", "pipe", "pipe"] });
    let output = "";
    child.stdout.on("data", (data) => { output += data; });
    child.stderr.on("data", (data) => { output += data; });
    // A wedged renderer can prevent graceful Electron shutdown. This PID
    // belongs to this test and uses its disposable profile. A part takes
    // about a minute on a hosted Mac with the others running. Individual DOM waits still fail in
    // ten seconds, and phase markers identify a stalled section.
    const timer = setTimeout(() => { child.kill("SIGKILL"); }, 150_000);
    child.on("error", (error) => { clearTimeout(timer); reject(error); });
    child.on("exit", (code, signal) => { clearTimeout(timer); resolve({ code, output: `${output}\nExit signal: ${signal ?? "none"}` }); });
  });
  expect(result.code, result.output).toBe(0);
  for (const line of ["Renderer regressions passed", ...reports]) expect(result.output).toContain(line);
});
