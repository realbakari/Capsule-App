import { build } from "esbuild";

/**
 * Bundles TypeScript in memory and imports it. The packages' imports name `.js`
 * files, which Node's type stripping cannot resolve.
 */
export async function importTypeScript(contents, resolveDir, options) {
  const bundle = await build({
    stdin: { contents, resolveDir, loader: "ts" },
    bundle: true,
    write: false,
    format: "esm",
    platform: "node",
    logLevel: "silent",
    ...options,
  });
  return import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString("base64")}`);
}
