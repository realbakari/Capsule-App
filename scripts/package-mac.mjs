import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { readPackageVersion, validateReleaseVersion } from "./check-release-version.mjs";

// Electron reads the desktop manifest; release tags use the root manifest.
// Refuse mismatches before building or replacing any release artifacts.
validateReleaseVersion(undefined, readPackageVersion());

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");
const desktopDir = path.join(repoRoot, "apps/desktop");
const tmpRelease = "/tmp/capsule-release";
const finalRelease = path.join(desktopDir, "release");

console.log("==> Preparing packaging environment outside iCloud FileProvider...");
fs.rmSync(tmpRelease, { recursive: true, force: true });
fs.mkdirSync(tmpRelease, { recursive: true });

// Use the same build entry point as development so native helpers and policy
// pages are prepared before the app bundle is signed.
console.log("==> Building application and native helpers...");
execSync("pnpm build", { cwd: repoRoot, stdio: "inherit" });

// electron-builder only warns about a missing file, and the app would lose its Shortcuts actions.
if (!fs.existsSync(path.join(desktopDir, "native/Metadata.appintents/extract.actionsdata"))) throw new Error("The Shortcuts actions were not built. Packaging needs Xcode, not only its command-line tools.");

// Run electron-builder with output in /tmp/capsule-release to prevent iCloud FileProvider detritus
console.log("==> Running electron-builder with signing and notarization in /tmp...");
execSync(
  `npx electron-builder --mac --arm64 -c.directories.output="${tmpRelease}" --publish never`,
  {
    cwd: desktopDir,
    stdio: "inherit",
  }
);

// Copy final artifacts to apps/desktop/release using ditto to preserve symlinks and code signatures
console.log(`==> Copying release artifacts to ${finalRelease}...`);
fs.mkdirSync(finalRelease, { recursive: true });
const files = fs.readdirSync(tmpRelease);
for (const file of files) {
  const src = path.join(tmpRelease, file);
  const dest = path.join(finalRelease, file);
  fs.rmSync(dest, { recursive: true, force: true });
  execSync(`ditto "${src}" "${dest}"`);
}

console.log("\n===========================================");
console.log("Packaging complete. Verify signing and notarization before distribution.");
console.log(`Artifacts available at: ${finalRelease}`);
console.log("===========================================\n");
