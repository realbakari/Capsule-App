import { resolve } from "node:path";
import { defineConfig, externalizeDepsPlugin } from "electron-vite";
import react from "@vitejs/plugin-react";
import type { Plugin } from "vite";
import { dependencies } from "./package.json";

const DEV_CSP =
  "default-src 'self'; script-src 'self' 'unsafe-eval' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; connect-src 'self' ws: wss: http://127.0.0.1:* http://localhost:*; img-src 'self' data: capsule-backdrop:; media-src 'self' capsule-media:; object-src 'none'; base-uri 'self';";
const PROD_CSP =
  "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self' ws: wss: http://127.0.0.1:* http://localhost:*; img-src 'self' data: capsule-backdrop:; media-src 'self' capsule-media:; object-src 'none'; base-uri 'self';";

function contentSecurityPolicy(): Plugin {
  return {
    name: "capsule-csp",
    transformIndexHtml(html, ctx) {
      const policy = ctx.server ? DEV_CSP : PROD_CSP;
      return html.replace(/content="default-src[^"]*"/, `content="${policy}"`);
    },
  };
}

export default defineConfig({
  main: {
    // The app, and the program behind the `capsule` command, which the app's executable runs as plain Node.
    build: { rollupOptions: { input: { index: resolve(import.meta.dirname, "src/main/index.ts"), cli: resolve(import.meta.dirname, "src/cli/index.ts") } } },
    plugins: [
      externalizeDepsPlugin({
        /* Workspace packages are TypeScript source, so they are bundled. Every other
           dependency stays outside, and native modules have to: bundling them rewrites
           the dynamic require that loads the .node binary, and the app dies at startup. */
        exclude: Object.keys(dependencies).filter((name) => name.startsWith("@capsule/")),
      }),
    ],
  },
  preload: {
    plugins: [
      externalizeDepsPlugin({
        exclude: ["@capsule/shared"],
      }),
    ],
    build: {
      rollupOptions: {
        output: {
          format: "cjs",
          entryFileNames: "[name].cjs",
        },
      },
    },
  },
  renderer: {
    plugins: [react(), contentSecurityPolicy()],
    build: { rollupOptions: { input: { index: resolve(import.meta.dirname, "src/renderer/index.html"), "menu-bar": resolve(import.meta.dirname, "src/renderer/menu-bar.html"), "quick-task": resolve(import.meta.dirname, "src/renderer/quick-task.html") } } },
  },
});
