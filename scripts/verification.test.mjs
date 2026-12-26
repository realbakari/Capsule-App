import { mkdtempSync, rmSync, writeFileSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { verificationEvent } from "./verification-hook.mjs";
import { snapshot } from "./verification-state.mjs";
import { plan, simulator } from "./verify.mjs";

describe("project verification", () => {
  let root, state;
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "verify-root-"));
    state = mkdtempSync(join(tmpdir(), "verify-state-"));
  });
  afterEach(() => {
    for (const dir of [root, state]) rmSync(dir, { recursive: true, force: true });
  });
  const hook = (path, session = "first", retry = false) => verificationEvent({
    session_id: session, cwd: root, hook_event_name: path ? "PostToolUse" : "Stop",
    tool_input: { file_path: path }, stop_hook_active: retry,
  }, root, state, 100);
  const receipt = (scope, at = 100) => writeFileSync(join(state, scope + ".json"), JSON.stringify({ fingerprint: snapshot(root), at }));

  it("leaves audits, unrelated edits and other sessions alone", () => {
    hook("../apps/file.ts");
    hook("docs/notes.md");
    expect(hook()).toBeUndefined();
    hook("apps/desktop/app.ts");
    expect(hook(null, "other")).toBeUndefined();
    expect(hook().blocked).toBe(true);
    expect(hook(null, "first", true).blocked).toBe(false);
  });

  it("checks the edited platforms and rejects stale results", () => {
    hook("apps/ios/View.swift");
    hook("packages/shared/app.ts");
    receipt("full", 99);
    expect(hook().message).toContain("verify:ios");
    receipt("ios");
    expect(hook().message).not.toContain("verify:ios");
    receipt("quick");
    writeFileSync(join(root, "new.ts"), "changed");
    expect(hook().blocked).toBe(true);
    receipt("full");
    expect(hook()).toBeUndefined();
  });

  it("requires UI checks for renderer edits and clears cancelled work on the next request", () => {
    hook("apps/desktop/src/renderer/src/App.tsx");
    receipt("quick");
    expect(hook().message).toContain("verify:desktop");
    receipt("desktop");
    expect(hook()).toBeUndefined();
    hook("package.json");
    verificationEvent({ session_id: "first", cwd: root, hook_event_name: "UserPromptSubmit" }, root, state, 101);
    expect(hook()).toBeUndefined();
  });

  it("covers every agent transport in the agents check", () => {
    const [[, , ...filters]] = plan("agents");
    for (const transport of ["codex", "claude", "acp", "muse", "openclaw", "harness"]) expect(filters).toContain(`packages/${transport}`);
  });

  it("stops after three repair attempts even with further edits", () => {
    for (let i = 0; i < 4; i++) {
      hook("scripts/tool.mjs");
      writeFileSync(join(root, "new.ts"), String(i));
      expect(hook().blocked).toBe(i < 3);
    }
    expect(hook()).toBeUndefined();
  });

  it("skips secrets and directory links", () => {
    const before = snapshot(root);
    writeFileSync(join(root, ".env.local"), "stub");
    symlinkSync(state, join(root, "packages"), "junction");
    writeFileSync(join(state, "private.json"), "{}");
    expect(snapshot(root)).toBe(before);
  });

  it("requires an unambiguous booted device and preserves full checks", () => {
    const phone = { name: "iPhone 17", state: "Booted", isAvailable: true, udid: "A" };
    const devices = { "runtime.iOS-26": [phone, { ...phone, udid: "B" }] };
    expect(() => simulator(devices)).toThrow();
    expect(simulator(devices, "B")).toBe("B");
    expect(() => simulator(devices, "C")).toThrow();
    expect(plan("full").map(args => args[1] ?? args[0])).toEqual(["typecheck", "lint", "scripts/test.mjs", "build", "scripts/smoke-test.mjs", "xcodebuild"]);
    expect(() => plan("deploy")).toThrow();
  });
});
