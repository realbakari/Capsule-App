import { mkdtemp, readFile, writeFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { build } from "esbuild";
import { expect, it } from "vitest";
import { runElectron } from "./run-regressions.mjs";

it("loads the public showcase without leaking desktop controls or overflowing mobile", { timeout: 100_000 }, async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "capsule-showcase-"));
  try {
    await build({
      entryPoints: ["apps/desktop/src/renderer/src/main.tsx"], outdir: directory,
      bundle: true, platform: "browser", format: "esm", jsx: "automatic",
      define: { "process.env.NODE_ENV": '"test"' },
      loader: { ".woff2": "file", ".woff": "file", ".ttf": "file", ".png": "file" },
    });
    const shell = await readFile("apps/desktop/src/renderer/index.html", "utf8");
    await writeFile(path.join(directory, "index.html"), shell
      .replace('src="./src/main.tsx"', 'src="/main.js"')
      .replace("</head>", '<link rel="stylesheet" href="/main.css"></head>'));
    const result = await runElectron(directory, [
      // As the macOS build machines are set, so a pass here means a pass there.
      "--force-prefers-reduced-motion",
      path.resolve("scripts/showcase-regressions.cjs"), `--showcase-root=${directory}`,
    ], 90_000);
    expect(result.code, result.output).toBe(0);
    expect(result.output).toContain("Showcase regressions passed");
  } finally { await rm(directory, { recursive: true, force: true }); }
});
