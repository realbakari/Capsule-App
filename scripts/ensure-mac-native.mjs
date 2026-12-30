import { spawnSync } from "node:child_process";
import { mkdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/* The Mac's own parts, written in Swift: the dictation helper, and the add-on for Services, Shortcuts and Siri. */
if (process.platform === "darwin") {
  const native = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../apps/desktop/native");
  const cache = path.resolve(native, "../../../.cache/swift");
  const at = (name) => path.join(native, name);
  const target = `${process.arch === "arm64" ? "arm64" : "x86_64"}-apple-macos12.0`;
  const xcrun = (args, message) => {
    const result = spawnSync("xcrun", args, { stdio: "inherit" });
    if (result.error || result.status !== 0) throw new Error(message);
  };
  const current = (made, ...sources) => {
    try { return statSync(made).mtimeMs > Math.max(...[...sources, fileURLToPath(import.meta.url)].map((file) => statSync(file).mtimeMs)); } catch { return false; /* First build. */ }
  };
  const swiftc = ["swiftc", "-swift-version", "5", "-target", target, "-module-cache-path", cache, "-O"];
  mkdirSync(cache, { recursive: true });

  if (!current(at("capsule-voice"), at("Voice.swift"), at("Voice-Info.plist"))) {
    xcrun([...swiftc, at("Voice.swift"), "-o", at("capsule-voice"), "-Xlinker", "-sectcreate", "-Xlinker", "__TEXT", "-Xlinker", "__info_plist", "-Xlinker", at("Voice-Info.plist")],
      "Could not build the dictation helper. Install the macOS command-line developer tools.");
  }

  const find = (args) => spawnSync(args[0], args.slice(1), { encoding: "utf8" }).stdout?.trim() ?? "";
  const xcode = () => /Build version (\S+)/u.exec(find(["xcodebuild", "-version"]))?.[1];
  const described = current(at("Metadata.appintents/extract.actionsdata"), at("Mac.swift"));
  if (!current(at("capsule-mac.node"), at("Mac.swift"), at("node-api.h")) || !described && xcode()) {
    const made = (name, text) => { const file = path.join(cache, name); writeFileSync(file, text); return file; };
    const values = path.join(cache, "Mac.swiftconstvalues");
    // Node-API comes from the app that loads the add-on, so its symbols are found then.
    xcrun([...swiftc, "-wmo", "-module-name", "CapsuleMac", "-emit-library", "-import-objc-header", at("node-api.h"), at("Mac.swift"), "-o", at("capsule-mac.node"), "-Xlinker", "-undefined", "-Xlinker", "dynamic_lookup",
      "-emit-const-values-path", values, "-Xfrontend", "-const-gather-protocols-file", "-Xfrontend",
      made("protocols.json", JSON.stringify(["AppIntent", "EntityQuery", "AppEntity", "AppShortcutsProvider"]))],
    "Could not build the Mac add-on. Install the macOS command-line developer tools.");
    // macOS reads the actions from this folder without starting Capsule. The tool that writes it comes with Xcode alone.
    rmSync(at("Metadata.appintents"), { recursive: true, force: true });
    const version = xcode();
    if (version) xcrun(["appintentsmetadataprocessor", "--output", native, "--module-name", "CapsuleMac", "--toolchain-dir", path.resolve(find(["xcrun", "--find", "swiftc"]), "../../.."),
      "--sdk-root", find(["xcrun", "--show-sdk-path"]), "--xcode-version", version, "--platform-family", "macOS", "--deployment-target", "12.0", "--target-triple", target,
      "--source-file-list", made("sources.txt", `${at("Mac.swift")}\n`), "--swift-const-vals-list", made("values.txt", `${values}\n`), "--no-app-shortcuts-localization", "--quiet-warnings", "--force"],
    "Could not describe the Shortcuts actions.");
    else console.warn("Shortcuts actions are left out of this build: they need Xcode, not only its command-line tools.");
  }
}
