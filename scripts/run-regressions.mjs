import { spawn } from "node:child_process";
import { mkdtemp, writeFile, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { build } from "esbuild";
import { resolveElectronBinary, UNATTENDED } from "./electron-path.mjs";

const source = "apps/desktop/src/renderer/src";

/** Runs Electron with a profile of its own in `directory`, for at most `limit` milliseconds. */
export function runElectron(directory, args, limit, profile = "profile") {
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  return new Promise((resolve, reject) => {
    const child = spawn(resolveElectronBinary(), [`--user-data-dir=${path.join(directory, profile)}`, ...args, ...UNATTENDED], { env, stdio: ["ignore", "pipe", "pipe"] });
    let output = "";
    child.stdout.on("data", (data) => { output += data; });
    child.stderr.on("data", (data) => { output += data; });
    // A wedged renderer can prevent graceful Electron shutdown. This PID
    // belongs to this test and uses its disposable profile.
    const timer = setTimeout(() => { child.kill("SIGKILL"); }, limit);
    child.on("error", (error) => { clearTimeout(timer); reject(error); });
    child.on("exit", (code, signal) => { clearTimeout(timer); resolve({ code, output: `${output}\nExit signal: ${signal ?? "none"}` }); });
  });
}

/** Bundles <name>.tsx from the renderer and a page with these renderer stylesheets into `directory`. Returns the bundle. With `wholeApp`, components read the real workspace, not `window.testWorkspace`. */
export async function bundleRegressions(directory, name, styles, styleAttributes = "", wholeApp = false) {
  const bundle = await build({
    entryPoints: [`${source}/${name}.tsx`],
    bundle: true, write: false, platform: "browser", format: "iife", jsx: "automatic",
    loader: { ".css": "empty" },
    define: { "process.env.NODE_ENV": '"test"' },
    plugins: wholeApp ? [] : [{ name: "test-workspace", setup(builder) {
      builder.onResolve({ filter: /(?:\/lib\/workspace|^\.\/workspace)$/ }, () => ({ path: "workspace", namespace: "test" }));
      builder.onLoad({ filter: /.*/, namespace: "test" }, () => ({ contents: "export const useWorkspace = () => window.testWorkspace; export const useComposerDraft = useWorkspace;", loader: "js", resolveDir: process.cwd() }));
    } }],
  });
  const bundlePath = path.join(directory, "test.js");
  await writeFile(bundlePath, bundle.outputFiles[0].text);
  const css = await Promise.all(["packages/ui/src/tokens.css", ...styles.map((file) => `${source}/${file}`)].map((file) => readFile(file, "utf8")));
  await writeFile(path.join(directory, "index.html"), `<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:"><style${styleAttributes}>${css.join("\n").replace('@import "@capsule/ui/tokens.css";', "")}</style><div id="root"></div>`);
  return bundlePath;
}

/** Bundles <name>.tsx from the renderer with these renderer stylesheets and runs it in a hidden Electron. */
export async function runRegressions(name, styles, { limit, wholeApp }) {
  const directory = await mkdtemp(path.join(os.tmpdir(), `capsule-${path.basename(name)}-`));
  try {
    const bundle = await bundleRegressions(directory, name, styles, "", wholeApp);
    return await runElectron(directory, [path.resolve("scripts/control-regressions.cjs"), `--renderer-test-bundle=${bundle}`], limit);
  } finally { await rm(directory, { recursive: true, force: true }); }
}
