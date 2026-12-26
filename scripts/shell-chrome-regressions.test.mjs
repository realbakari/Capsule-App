import { spawn } from "node:child_process";
import { mkdtemp, writeFile, readFile, readdir, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { build } from "esbuild";
import { expect, it } from "vitest";
import { resolveElectronBinary, UNATTENDED } from "./electron-path.mjs";

const source = "apps/desktop/src/renderer/src";

it("keeps the sidebar, panel bar, launcher, Review order and palette quiet and reachable", { timeout: 240_000 }, async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "capsule-shell-chrome-regressions-"));
  try {
    const bundle = await build({
      entryPoints: [`${source}/testing/shell-chrome-regressions.tsx`],
      bundle: true, write: false, platform: "browser", format: "iife", jsx: "automatic",
      loader: { ".css": "empty" },
      define: { "process.env.NODE_ENV": '"test"' },
      plugins: [{ name: "test-workspace", setup(builder) {
        builder.onResolve({ filter: /(?:\/lib\/workspace|^\.\/workspace)$/ }, () => ({ path: "workspace", namespace: "test" }));
        builder.onLoad({ filter: /.*/, namespace: "test" }, () => ({ contents: "export const useWorkspace = () => window.testWorkspace;", loader: "js", resolveDir: process.cwd() }));
      } }],
    });
    const script = path.join(directory, "test.js");
    await writeFile(script, bundle.outputFiles[0].text);
    // The app imports feature stylesheets before styles.css, so they load in that order here too.
    const features = [];
    for (const folder of ["shell", "triage", "threads", "review", "best-of-n"]) {
      for (const name of await readdir(`${source}/features/${folder}`)) if (name.endsWith(".css")) features.push(`${source}/features/${folder}/${name}`);
    }
    const styles = await Promise.all(["packages/ui/src/tokens.css", ...features, `${source}/styles.css`].map((file) => readFile(file, "utf8")));
    await writeFile(path.join(directory, "index.html"), `<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:"><style>${styles.join("\n").replace('@import "@capsule/ui/tokens.css";', "")}</style><div id="root"></div>`);
    const env = { ...process.env };
    delete env.ELECTRON_RUN_AS_NODE;
    const result = await new Promise((resolve, reject) => {
      const child = spawn(resolveElectronBinary(), [`--user-data-dir=${path.join(directory, "profile")}`, path.resolve("scripts/control-regressions.cjs"), `--renderer-test-bundle=${script}`, ...UNATTENDED], { env, stdio: ["ignore", "pipe", "pipe"] });
      let output = "";
      child.stdout.on("data", (data) => { output += data; });
      child.stderr.on("data", (data) => { output += data; });
      // This PID belongs to this test and uses its disposable profile.
      const timer = setTimeout(() => { child.kill("SIGKILL"); }, 200_000);
      child.on("error", (error) => { clearTimeout(timer); reject(error); });
      child.on("exit", (code, signal) => { clearTimeout(timer); resolve({ code, output: `${output}\nExit signal: ${signal ?? "none"}` }); });
    });
    expect(result.code, result.output).toBe(0);
    expect(result.output).toContain("Shell chrome regressions passed");
  } finally { await rm(directory, { recursive: true, force: true }); }
});
