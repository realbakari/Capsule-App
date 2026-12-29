import { describe, expect, it } from "vitest";
import { IpcArgumentError } from "@capsule/contracts";
import { automationCreateInput, automationUpdateInput, pluginName, pluginsConfigureInput, pluginsEnabledInput, pluginsInspectInput, pluginsInstallInput, appRestartInput, commandExpandInput, configFileTarget, keybindingEdit, mcpAddInput, mcpEnabledInput, mcpTestInput, permissionRuleEdit, profileCreateInput, setConfigValueInput, themeImportInput } from "./config-args.js";

/** The log line an argument error leaves; the message a person reads never names the channel. */
function detailOf(call: () => unknown): string {
  try { call(); } catch (error) { if (error instanceof IpcArgumentError) return error.detail; throw error; }
  throw new Error("expected an argument error");
}

const CHANNEL = "capsule:config:test";

describe("settings-file channel arguments", () => {
  it("passes a well-formed write through, and a missing value as Reset", () => {
    expect(setConfigValueInput({ key: "diffLayout", value: "unified", scope: "project", projectId: "proj_1" }, CHANNEL, 0))
      .toEqual({ key: "diffLayout", value: "unified", scope: "project", projectId: "proj_1" });
    expect(setConfigValueInput({ key: "diffLayout", scope: "user" }, CHANNEL, 0)).toEqual({ key: "diffLayout", scope: "user" });
  });

  it("rejects a write with no key, an unknown layer or a blank project", () => {
    for (const bad of [undefined, "diffLayout", { scope: "user" }, { key: "diffLayout", scope: "default" }, { key: "diffLayout", scope: "project", projectId: " " }]) {
      expect(detailOf(() => setConfigValueInput(bad, CHANNEL, 0))).toMatch(CHANNEL);
    }
  });

  it("accepts each kind of file target and nothing else", () => {
    expect(configFileTarget({ kind: "keybindings" }, CHANNEL, 0)).toEqual({ kind: "keybindings" });
    expect(configFileTarget({ kind: "settings", scope: "local", projectId: "proj_1" }, CHANNEL, 0)).toEqual({ kind: "settings", scope: "local", projectId: "proj_1" });
    expect(configFileTarget({ kind: "folder", folder: "commands", scope: "user" }, CHANNEL, 0)).toEqual({ kind: "folder", folder: "commands", scope: "user" });
    for (const bad of [{ kind: "shell" }, { kind: "folder", folder: "../etc", scope: "user" }, { kind: "folder", folder: "commands", scope: "local" }, { kind: "settings", scope: "everyone" }]) {
      expect(detailOf(() => configFileTarget(bad, CHANNEL, 0))).toMatch(CHANNEL);
    }
  });

  it("accepts a command to expand and nothing that is not one", () => {
    expect(commandExpandInput({ projectId: "proj_1", sessionId: "ses_1", text: "/review 12" }, CHANNEL, 0)).toEqual({ projectId: "proj_1", sessionId: "ses_1", text: "/review 12" });
    for (const bad of [undefined, { text: "/review" }, { projectId: "proj_1", text: "review" }, { projectId: "proj_1", text: "/x", sessionId: "" }]) {
      expect(detailOf(() => commandExpandInput(bad, CHANNEL, 0))).toMatch(CHANNEL);
    }
  });

  it("restarts into or out of safe mode only on an explicit yes or no", () => {
    expect(appRestartInput({ safeMode: true }, CHANNEL, 0)).toEqual({ safeMode: true });
    expect(appRestartInput({ safeMode: false, extra: 1 }, CHANNEL, 0)).toEqual({ safeMode: false });
    for (const bad of [undefined, true, {}, { safeMode: "true" }, { safeMode: 1 }]) {
      expect(detailOf(() => appRestartInput(bad, CHANNEL, 0))).toMatch(CHANNEL);
    }
  });
});

describe("automation arguments", () => {
  it("takes a written draft and where it goes, keeping only the draft's fields", () => {
    const draft = { name: "Triage", schedule: "RRULE:FREQ=DAILY;BYHOUR=9;BYMINUTE=0", prompt: "Go.", workspace: "worktree", extra: true };
    expect(automationCreateInput({ draft, scope: "local", projectId: "proj_1" }, CHANNEL, 0))
      .toEqual({ draft: { name: "Triage", schedule: draft.schedule, prompt: "Go.", workspace: "worktree" }, scope: "local", projectId: "proj_1" });
    for (const bad of [{ template: "triage", scope: "user" }, { draft: { ...draft, prompt: 3 }, scope: "user" }, { draft: { ...draft, workspace: "local" }, scope: "user" }, { draft, scope: "local" }, { draft, scope: "project", projectId: "proj_1" }]) {
      expect(detailOf(() => automationCreateInput(bad, CHANNEL, 0))).toMatch(CHANNEL);
    }
  });

  it("takes only the fields an edit names", () => {
    expect(automationUpdateInput({ key: "proj_1:triage", projectId: "proj_1", change: { name: "Triage", worktree: false, extra: true }, enabled: false }, CHANNEL, 0))
      .toEqual({ key: "proj_1:triage", projectId: "proj_1", change: { name: "Triage", worktree: false } });
    for (const bad of [{ key: "../triage", change: { name: "Triage" } }, { key: "user:triage" }, { key: "user:triage", change: {} }, { key: "user:triage", change: { prompt: 3 } }, { key: "user:triage", change: { worktree: "yes" } }]) {
      expect(detailOf(() => automationUpdateInput(bad, CHANNEL, 0))).toMatch(CHANNEL);
    }
  });
});

describe("permission rule edits", () => {
  it("passes an add or remove to your own files and nothing else", () => {
    expect(permissionRuleEdit({ op: "add", list: "allow", rule: "execute(pnpm test *)", scope: "local", projectId: "proj_1" }, CHANNEL, 0))
      .toEqual({ op: "add", list: "allow", rule: "execute(pnpm test *)", scope: "local", projectId: "proj_1" });
    for (const bad of [
      { op: "replace", list: "allow", rule: "edit", scope: "user" },
      { op: "add", list: "always", rule: "edit", scope: "user" },
      { op: "add", list: "allow", rule: "edit", scope: "project", projectId: "proj_1" },
      { op: "add", list: "allow", rule: " ", scope: "user" },
      { op: "add", list: "allow", rule: "edit", scope: "local" },
    ]) expect(detailOf(() => permissionRuleEdit(bad, CHANNEL, 0))).toMatch(CHANNEL);
  });
});

describe("keybinding and theme import inputs", () => {
  it("accepts each keybinding edit and keeps only its fields", () => {
    expect(keybindingEdit({ op: "bind", action: "toggle-sidebar", context: "global", sequence: "cmd+e", extra: 1 }, CHANNEL, 0))
      .toEqual({ op: "bind", action: "toggle-sidebar", context: "global", sequence: "cmd+e" });
    expect(keybindingEdit({ op: "unbind", context: "composer", sequence: "alt+r" }, CHANNEL, 0)).toEqual({ op: "unbind", context: "composer", sequence: "alt+r" });
    expect(keybindingEdit({ op: "reset", action: "x", context: "panel" }, CHANNEL, 0)).toEqual({ op: "reset", action: "x", context: "panel" });
    for (const bad of [null, { op: "bind", context: "global", sequence: "cmd+e" }, { op: "unbind", context: "window", sequence: "x" }, { op: "delete", context: "global" }, { op: "bind", action: "a".repeat(201), context: "global", sequence: "x" }]) {
      expect(detailOf(() => keybindingEdit(bad, CHANNEL, 0))).toMatch(CHANNEL);
    }
  });

  it("accepts a share string or a file pick, never a path", () => {
    expect(themeImportInput({ from: "file", path: "/etc/passwd" }, CHANNEL, 0)).toEqual({ from: "file" });
    expect(themeImportInput({ from: "share", text: "capsule-theme:abc" }, CHANNEL, 0)).toEqual({ from: "share", text: "capsule-theme:abc" });
    expect(themeImportInput({ from: "dropped", text: "{}", name: "dusk.json", path: "/etc/passwd" }, CHANNEL, 0)).toEqual({ from: "dropped", text: "{}", name: "dusk.json" });
    for (const bad of [{ from: "share", text: "" }, { from: "share", text: "x".repeat(33 * 1024) }, { from: "url", text: "https://x" },
      { from: "dropped", text: "{}", name: "../../theme.json" }, { from: "dropped", text: "{}", name: "theme.png" }, { from: "dropped", text: "x".repeat(257 * 1024), name: "a.json" }]) {
      expect(detailOf(() => themeImportInput(bad, CHANNEL, 0))).toMatch(CHANNEL);
    }
  });
});

describe("MCP and profile arguments", () => {
  it("takes a server name, a switch with where it applies, and a profile to create or copy", () => {
    expect(mcpTestInput({ name: "docs", projectId: "p" }, "mcpTest", 0)).toEqual({ name: "docs", projectId: "p" });
    expect(detailOf(() => mcpTestInput({ name: "../x" }, "mcpTest", 0))).toMatch(/MCP server name/);
    expect(mcpEnabledInput({ name: "docs", enabled: false, where: "project", projectId: "p" }, "mcpSetEnabled", 0)).toEqual({ name: "docs", enabled: false, where: "project", projectId: "p" });
    expect(detailOf(() => mcpEnabledInput({ name: "docs", enabled: false, where: "project" }, "mcpSetEnabled", 0))).toMatch(/needs a projectId/);
    expect(mcpAddInput({ name: "docs", server: { command: "npx", args: ["-y", "docs"], env: { T: "${env:T}" }, cwd: "/", enabled: false } }, "mcpAdd", 0)).toEqual({ name: "docs", server: { command: "npx", args: ["-y", "docs"], env: { T: "${env:T}" } } });
    expect(mcpAddInput({ name: "docs", server: { url: "https://mcp.example.com" } }, "mcpAdd", 0)).toEqual({ name: "docs", server: { url: "https://mcp.example.com" } });
    for (const bad of [{ name: "../x", server: { command: "x" } }, { name: "docs", server: {} }, { name: "docs", server: { command: "x", url: "https://x.test" } }, { name: "docs", server: { command: " " } },
      { name: "docs", server: { url: "file:///etc/passwd" } }, { name: "docs", server: { command: "x", args: [1] } }, { name: "docs", server: { command: "x", env: { A: 1 } } }]) expect(detailOf(() => mcpAddInput(bad, "mcpAdd", 0))).toMatch(/mcpAdd/);
    expect(profileCreateInput({ scope: "user", from: "reviewer" }, "profilesCreate", 0)).toEqual({ scope: "user", from: "reviewer" });
    expect(detailOf(() => profileCreateInput({ scope: "user", from: "../x" }, "profilesCreate", 0))).toMatch(/profile id/);
    expect(configFileTarget({ kind: "resource", folder: "profiles", scope: "user", name: "team:reviewer" }, "configOpenFile", 0)).toEqual({ kind: "resource", folder: "profiles", scope: "user", name: "team:reviewer" });
    expect(detailOf(() => configFileTarget({ kind: "resource", folder: "profiles", scope: "user", name: "../../etc" }, "configOpenFile", 0))).toMatch(/profile or style id/);
  });
});

describe("plugin arguments", () => {
  it("takes a source the renderer cannot point at a path, a token, a name and option values", () => {
    expect(pluginsInspectInput({ from: "folder", path: "/etc" }, "pluginsInspect", 0)).toEqual({ from: "folder" });
    expect(pluginsInspectInput({ from: "git", url: " https://example.com/team/setup.git " }, "pluginsInspect", 0)).toEqual({ from: "git", url: "https://example.com/team/setup.git" });
    expect(detailOf(() => pluginsInspectInput({ from: "git" }, "pluginsInspect", 0))).toMatch(/repository address/);
    expect(detailOf(() => pluginsInspectInput({ from: "url" }, "pluginsInspect", 0))).toMatch(/from must be/);
    const token = "0b2f6a1e-1c1d-4e1f-9a7b-1234567890ab";
    expect(pluginsInstallInput({ token, values: { region: "eu", retries: 2, verbose: true } }, "pluginsInstall", 0)).toEqual({ token, values: { region: "eu", retries: 2, verbose: true } });
    expect(detailOf(() => pluginsInstallInput({ token: "../x" }, "pluginsInstall", 0))).toMatch(/install token/);
    expect(detailOf(() => pluginName("../etc", "pluginsUninstall", 0))).toMatch(/plugin name/);
    expect(pluginsConfigureInput({ name: "acme-dev", values: { token: null }, mayApprove: true }, "pluginsConfigure", 0)).toEqual({ name: "acme-dev", values: { token: null }, mayApprove: true });
    expect(detailOf(() => pluginsConfigureInput({ name: "acme-dev", values: { token: { nested: 1 } } }, "pluginsConfigure", 0))).toMatch(/values must be/);
    expect(pluginsEnabledInput({ name: "acme-dev", enabled: false }, "pluginsSetEnabled", 0)).toEqual({ name: "acme-dev", enabled: false });
  });
});
