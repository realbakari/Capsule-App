import { execFileSync, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { record, snapshot } from "./verification-state.mjs";

export function plan(scope) {
  const checks = [["pnpm", "typecheck"], ["pnpm", "lint"]];
  const tests = (...filters) => ["node", "scripts/test.mjs", "--maxWorkers=2", "--minWorkers=1", ...filters];
  const build = [["pnpm", "build"], ["node", "scripts/smoke-test.mjs"]];
  const ios = [["xcodebuild"]];
  const flows = ["apps/desktop/src/main/remote-flow.test.ts", "packages/core/src/engine.test.ts",
    "scripts/renderer-regressions.test.mjs", "scripts/showcase-regressions.test.mjs", "scripts/browser-regressions.test.mjs"];
  switch (scope) {
    case "quick": return [...checks, tests("scripts/verification.test.mjs", "scripts/renderer-boundary.test.mjs", "packages/shared/src/ipc-scopes.test.ts",
      "apps/desktop/src/renderer/src/lib/thread-announcement.test.ts", "apps/desktop/src/renderer/src/lib/turn-timeline.test.ts")];
    case "agents": return [tests("packages/codex", "packages/acp", "packages/harness", "packages/claude", "packages/muse", "packages/openclaw",
      "packages/core/src/codex-flow.test.ts", "packages/core/src/muse-flow.test.ts", "packages/core/src/local-startup.test.ts",
      "packages/shared/src/ipc-scopes.test.ts", "apps/desktop/src/main/remote-control.test.ts")];
    // Focused, repeatable privacy and remote-control gate. All profiles are disposable.
    case "web-access": return [tests("packages/remote", "packages/shared/src/ipc-scopes.test.ts",
      "apps/desktop/src/main/remote-control.test.ts", "apps/desktop/src/main/remote-flow.test.ts", "apps/desktop/src/main/analytics.test.ts",
      "apps/desktop/src/renderer/src/lib/remote-bridge.test.ts", "scripts/renderer-regressions.test.mjs")];
    case "desktop": return [tests(...flows), ...build];
    case "ios": return ios;
    case "e2e": return [tests(...flows), ...build, ...ios];
    case "full": return [...checks, tests(), ...build, ...ios];
    default: throw new Error("Choose quick, desktop, ios, agents, web-access, e2e or full");
  }
}

export function simulator(devices, selected) {
  const phones = Object.entries(devices).filter(([key]) => key.includes(".iOS-"))
    .flatMap(([, list]) => list).filter(device => device.isAvailable && device.state === "Booted" && device.name.startsWith("iPhone"));
  const match = selected ? phones.find(d => d.udid === selected) : phones.length === 1 && phones[0];
  if (!match) throw new Error("Select one available, booted iPhone with CAPSULE_SIMULATOR_ID. No device was started or stopped.");
  return match.udid;
}

function iosArguments() {
  if (process.platform !== "darwin") throw new Error("Native verification requires macOS and Xcode.");
  const { devices } = JSON.parse(execFileSync("xcrun", ["simctl", "list", "devices", "-j"], { encoding: "utf8" }));
  const id = simulator(devices, process.env.CAPSULE_SIMULATOR_ID);
  return ["test", "-project", "apps/ios/Capsule.xcodeproj", "-scheme", "Capsule", "-destination",
    "platform=iOS Simulator,id=" + id, "-parallel-testing-enabled", "NO", "-jobs", "2"];
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const scope = process.argv[2];
  const jobs = plan(scope);
  const start = snapshot(process.cwd());
  for (const [command, ...args] of jobs) {
    if (command === "xcodebuild") args.push(...iosArguments());
    console.log("Checking", command, ...args);
    const result = spawnSync(command === "node" ? process.execPath : command, args, {
      stdio: "inherit", shell: process.platform === "win32" && command === "pnpm",
    });
    if (result.error) throw result.error;
    if (result.status !== 0) process.exit(result.status ?? 1);
  }
  const end = snapshot(process.cwd());
  if (start !== end) throw new Error("Sources changed during verification. Check the changes and rerun.");
  record(process.cwd(), scope, end);
  console.log("Passed", scope, end.slice(0, 12));
}
