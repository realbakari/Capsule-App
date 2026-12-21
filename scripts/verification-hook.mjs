// Install a reviewed copy outside the repository. The hook never runs project commands.
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, realpathSync } from "node:fs";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { save, snapshot, stateDirectory } from "./verification-state.mjs";

function read(file) {
  try { return JSON.parse(readFileSync(file, "utf8")); }
  catch (error) { if (error.code === "ENOENT") return undefined; throw error; }
}

export function verificationEvent(event, root, dir = stateDirectory(root), now = Date.now()) {
  if (!event.session_id || !event.cwd || realpathSync(event.cwd) !== realpathSync(root)) return;
  const key = createHash("sha256").update(event.session_id).digest("hex");
  const file = join(dir, "session-" + key + ".json");
  const state = read(file);
  const active = state && now - state.started < 24 * 60 * 60 * 1000 && !state.finished;
  if (event.hook_event_name === "UserPromptSubmit") {
    // A cancelled edit must not force verification on a later read-only request.
    if (active) save(file, { ...state, finished: true });
    return;
  }
  if (event.hook_event_name === "PostToolUse") {
    const path = event.tool_input?.file_path;
    if (!path) return;
    const name = relative(root, resolve(root, path)).split(sep).join("/");
    if (isAbsolute(name) || name.startsWith("../") ||
      !/^(?:(?:apps|packages|scripts|schemas)\/|(?:package\.json|pnpm-lock\.yaml|tsconfig(?:\.base)?\.json|vitest\.config\.ts|eslint\.config\.js)$)/.test(name)) return;
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    const next = active ? state : { started: now, attempts: 0 };
    if (name.startsWith("apps/ios/")) next.ios = true;
    else next.web = true;
    if (name.startsWith("apps/desktop/src/renderer/")) next.desktop = true;
    save(file, next);
    return;
  }
  if (event.hook_event_name !== "Stop" || !active) return;
  const fingerprint = snapshot(root);
  const passed = scope => {
    const receipt = read(join(dir, scope + ".json"));
    return receipt?.fingerprint === fingerprint && receipt.at >= state.started && receipt.at <= now;
  };
  const missing = [];
  if (!passed("full")) {
    if (state.web && !passed("quick")) missing.push("quick");
    if (state.desktop && !passed("desktop") && !passed("e2e")) missing.push("desktop");
    if (state.ios && !passed("ios") && !passed("e2e")) missing.push("ios");
  }
  if (!missing.length || state.attempts >= 3 || state.previous === fingerprint && event.stop_hook_active) {
    save(file, { ...state, finished: true });
    return missing.length ? { blocked: false, message: "Verification remains incomplete. Report the unresolved check." } : undefined;
  }
  save(file, { ...state, previous: fingerprint, attempts: state.attempts + 1 });
  return { blocked: true, message: "Missing current verification. Run " + missing.map(s => "pnpm verify:" + s).join(" and ") +
    " in the approved workspace. Diagnose and repair failures, then recheck. If blocked, report the blocker. Preserve permissions and tests." };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const result = verificationEvent(JSON.parse(readFileSync(0, "utf8")), process.argv[2]);
  if (result) {
    console.error(result.message);
    if (result.blocked) process.exitCode = 2;
  }
}
