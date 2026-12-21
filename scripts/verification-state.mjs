import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, readdirSync, realpathSync, writeFileSync, renameSync } from "node:fs";
import { homedir } from "node:os";
import { join, relative } from "node:path";

const digest = value => createHash("sha256").update(value).digest("hex");
const omitted = new Set(["node_modules", ".git", ".cache", "DerivedData", ".vercel", "out", "dist", "release",
  "coverage", "xcuserdata", ".vite", "worktrees", ".turbo", ".capsule"]);
const source = /\.(?:[cm]?[jt]sx?|css|html|json|ya?ml|swift|plist|entitlements|pbxproj|xcscheme|xcstrings|md|sh|py|sql|svg|png|webp|woff2)$/i;

// Hash only project inputs. Never traverse a symlink into another workspace.
export function snapshot(root) {
  const hash = createHash("sha256");
  function walk(dir) {
    for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a,b) => a.name.localeCompare(b.name))) {
      const name = entry.name;
      if (omitted.has(name) || name.startsWith(".env") || name === "settings.local.json" || name === "vite-env.d.ts") continue;
      const file = join(dir, name);
      if (entry.isDirectory()) {
        if (dir !== root || ["apps", "packages", "scripts", "docs", "schemas", "assets", ".github", ".agents", ".claude", "patches"].includes(name)) walk(file);
      } else if (entry.isFile() && (source.test(name) || name.endsWith(".patch"))) {
        hash.update(JSON.stringify([relative(root, file), digest(readFileSync(file))]));
      }
    }
  }
  walk(root);
  return hash.digest("hex");
}

export function stateDirectory(root) {
  return join(homedir(), ".cache", "capsule-verify", digest(realpathSync(root)).slice(0, 24));
}

export function save(file, value) {
  const temporary = file + "." + process.pid;
  writeFileSync(temporary, JSON.stringify(value), { mode: 0o600, flag: "wx" });
  renameSync(temporary, file);
}

export function record(root, scope, fingerprint) {
  const dir = stateDirectory(root);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  save(join(dir, scope + ".json"), { fingerprint, at: Date.now() });
}
