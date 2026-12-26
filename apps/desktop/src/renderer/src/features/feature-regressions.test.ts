import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { build } from "esbuild";
import { expect, it } from "vitest";
// @ts-expect-error The test runners are plain JavaScript.
import { runElectron } from "../../../../../../scripts/run-regressions.mjs";

const source = "apps/desktop/src/renderer/src";
/* In the app's own order: a feature's styles load with it, and styles.css comes last. */
const STYLES = ["packages/ui/src/tokens.css", `${source}/features/settings/keybindings.css`, `${source}/features/worktree-base/worktree-base.css`,
  `${source}/features/harness/agent-store.css`, `${source}/styles.css`];

/** The real components against a stand-in workspace, in a hidden window with a profile of its own. */
it("keeps feature screens truthful after errors, polls and theme changes", { timeout: 120_000 }, async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "features-"));
  try {
    const bundle = await build({
      entryPoints: [`${source}/features/feature-regressions.tsx`],
      bundle: true, write: false, platform: "browser", format: "iife", jsx: "automatic",
      loader: { ".css": "empty" },
      define: { "process.env.NODE_ENV": '"test"' },
      plugins: [{ name: "test-workspace", setup(builder) {
        builder.onResolve({ filter: /(?:\/lib\/workspace|^\.\/workspace)$/ }, () => ({ path: "workspace", namespace: "test" }));
        builder.onLoad({ filter: /.*/, namespace: "test" }, () => ({ contents: "export const useWorkspace = () => window.testWorkspace;", loader: "js", resolveDir: process.cwd() }));
      } }],
    });
    const bundlePath = path.join(directory, "test.js");
    await writeFile(bundlePath, bundle.outputFiles[0]!.text);
    const css = await Promise.all(STYLES.map((file) => readFile(file, "utf8")));
    await writeFile(path.join(directory, "index.html"), `<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:"><style>${css.join("\n")}</style><div id="root"></div>`);
    const result = await runElectron(directory, [path.resolve("scripts/control-regressions.cjs"), `--renderer-test-bundle=${bundlePath}`], 100_000) as { code: number | null; output: string };
    expect(result.code, result.output).toBe(0);
    expect(result.output).toContain("Feature regressions passed");
  } finally { await rm(directory, { recursive: true, force: true }); }
});
