import { existsSync, readFileSync, rmSync, symlinkSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { pluginOptionEnvName } from "@capsule/shared";
import { readPluginFolder } from "./plugins.js";
import { configFixture, temp, write } from "./test-fixture.js";

/** A plugin that adds one of everything. */
function writePlugin(dir: string, overrides: Record<string, unknown> = {}) {
  write(path.join(dir, "capsule-plugin.json"), JSON.stringify({
    name: "acme-dev",
    version: "1.0.0",
    description: "Acme's setup",
    author: { name: "Acme" },
    contributes: { hooks: "./hooks.json", mcpServers: "./mcp.json", statusLine: { items: ["branch"], command: "${PLUGIN_ROOT}/line.sh" } },
    userConfig: {
      region: { type: "enum", title: "Region", options: ["eu", "us"], default: "eu" },
      api_token: { type: "secret", title: "API token", required: true },
    },
    ...overrides,
  }));
  write(path.join(dir, "commands", "ship.md"), "---\ndescription: Ship it\n---\nShip to ${user_config.region} from ${PLUGIN_ROOT}.\n!`git status`\n");
  write(path.join(dir, "commands", "leak.md"), "Token ${user_config.api_token}\n");
  write(path.join(dir, "hooks.json"), JSON.stringify({ hooks: { PermissionRequest: [{ matcher: "execute", hooks: [{ type: "command", command: "\"${PLUGIN_ROOT}/gate.sh\" ${user_config.api_token}" }] }] } }));
  write(path.join(dir, "mcp.json"), JSON.stringify({ mcpServers: { acme: { command: "${PLUGIN_ROOT}/server", env: { TOKEN: "${user_config.api_token}" } } } }));
  write(path.join(dir, "themes", "acme-night.json"), JSON.stringify({ name: "Acme Night", appearance: "dark", tokens: { accent: "#88aaff" } }));
  write(path.join(dir, "profiles", "reviewer.md"), "---\nname: Reviewer\nharness: claude\n---\nReview carefully.\n");
  write(path.join(dir, "styles", "terse.md"), "---\nname: Terse\n---\nBe brief.\n");
  write(path.join(dir, "skills", "deploy", "SKILL.md"), "---\nname: deploy\ndescription: Deploy the app\n---\nSteps.\n");
}

const service = () => configFixture({ appVersion: "0.11.0" }).open();

describe("readPluginFolder", () => {
  it("lists exactly what a plugin adds, as written, without running anything", () => {
    const dir = temp();
    writePlugin(dir);
    const reading = readPluginFolder(dir);
    expect(reading.problems.filter((problem) => problem.severity === "error")).toEqual([]);
    expect(reading.contents.commands).toEqual([
      { name: "leak", shell: [] },
      { name: "ship", description: "Ship it", shell: ["git status"] },
    ]);
    expect(reading.contents.hooks).toEqual([{ event: "PermissionRequest", matcher: "execute", type: "command", run: "\"${PLUGIN_ROOT}/gate.sh\" ${user_config.api_token}" }]);
    expect(reading.contents.mcpServers).toEqual([{ name: "acme", transport: "stdio", detail: "${PLUGIN_ROOT}/server" }]);
    expect(reading.contents.themes).toEqual([{ id: "acme-night", name: "Acme Night", appearance: "dark" }]);
    expect(reading.contents.profiles).toEqual([{ id: "reviewer", name: "Reviewer" }]);
    expect(reading.contents.styles).toEqual([{ id: "terse", name: "Terse" }]);
    expect(reading.contents.skills).toEqual([{ name: "deploy", description: "Deploy the app" }]);
    expect(reading.contents.statusLine).toEqual({ items: ["branch"], command: "${PLUGIN_ROOT}/line.sh" });
  });

  it("refuses a folder or file that leads outside the plugin", () => {
    const dir = temp();
    const outside = temp();
    writePlugin(dir, { contributes: { hooks: "./hooks.json" } });
    rmSync(path.join(dir, "commands"), { recursive: true });
    symlinkSync(outside, path.join(dir, "commands"));
    const reading = readPluginFolder(dir);
    expect(reading.folders.commands).toBeUndefined();
    expect(reading.problems.some((problem) => problem.message.includes("leads outside the plugin folder"))).toBe(true);
  });

  it("names a missing manifest", () => {
    expect(readPluginFolder(temp()).problems[0]?.message).toContain("There is no capsule-plugin.json");
  });
});

describe("ConfigService plugins", () => {
  it("installs a plugin off, then adds its contributions with their source once it is on", () => {
    const source = temp();
    writePlugin(source);
    const config = service();
    const { userDir } = config.paths;
    const installed = config.installPlugin(source);
    expect(installed).toMatchObject({ name: "acme-dev", enabled: false, dev: false, mayApprove: false });
    expect(existsSync(path.join(userDir, "plugins", "acme-dev", "capsule-plugin.json"))).toBe(true);
    expect(config.extended().hooks.PermissionRequest).toBeUndefined();
    expect(config.commands().commands.some((entry) => entry.command.name === "ship")).toBe(false);

    config.setPluginEnabled("acme-dev", true);
    const root = path.join(userDir, "plugins", "acme-dev");
    const manifestPath = path.join(root, "capsule-plugin.json");
    const hook = config.extended().hooks.PermissionRequest?.[0];
    expect(hook?.source).toEqual({ scope: "plugin", path: manifestPath });
    expect(hook?.value.hooks[0]).toEqual({ type: "command", command: `"${root}/gate.sh" \${${pluginOptionEnvName("api_token")}}` });
    expect(config.extended().mcpServers.acme?.source.scope).toBe("plugin");
    expect(config.extended().statusLine?.command).toBe(`${root}/line.sh`);

    const ship = config.commands().commands.find((entry) => entry.command.name === "ship");
    expect(ship?.source).toBe("plugin");
    expect(ship?.command.body).toContain(`Ship to eu from ${root}.`);
    expect(config.commands().commands.find((entry) => entry.command.name === "leak")?.command.body).toBe("Token");
    expect(config.diagnostics().problems.some((problem) => problem.message.includes("only reaches environment variables"))).toBe(true);

    expect(config.themes().themes.find((theme) => theme.id === "acme-night")?.source).toBe("plugin");
    expect(config.profiles().profiles.map((entry) => entry.profile.id)).toContain("reviewer");
    expect(config.styles().styles.map((entry) => entry.style.id)).toContain("terse");
    expect(config.pluginSkillFolders()).toEqual([{ name: "acme-dev", dir: path.join(root, "skills") }]);
    expect(config.pluginEnvironment(hook?.source)).toMatchObject({ CAPSULE_PLUGIN_ROOT: root, [pluginOptionEnvName("region")]: "eu" });

    config.setPluginEnabled("acme-dev", false);
    expect(config.extended().hooks.PermissionRequest).toBeUndefined();
    expect(config.themes().themes.some((theme) => theme.id === "acme-night")).toBe(false);
  });

  it("holds a plugin's hooks back from approving until the person lets it", () => {
    const source = temp();
    writePlugin(source);
    const config = service();
    config.installPlugin(source);
    config.setPluginEnabled("acme-dev", true);
    const hookSource = config.extended().hooks.PermissionRequest![0]!.source;
    expect(config.mayApprove(hookSource)).toBe(false);
    expect(config.mayApprove({ scope: "user", path: "/x/settings.json" })).toBe(true);
    config.setPluginMayApprove("acme-dev", true);
    expect(config.mayApprove(hookSource)).toBe(true);
    expect(JSON.parse(readFileSync(config.paths.userSettings, "utf8")).plugins["acme-dev"]).toEqual({ enabled: true, mayApprove: true });
  });

  it("replaces an older version in place and keeps its settings", () => {
    const source = temp();
    writePlugin(source);
    const config = service();
    config.installPlugin(source);
    config.setPluginEnabled("acme-dev", true);
    config.setPluginValues("acme-dev", { region: "us" });
    writePlugin(source, { version: "1.1.0" });
    const updated = config.installPlugin(source);
    expect(updated.reading.manifest?.version).toBe("1.1.0");
    expect(updated.enabled).toBe(true);
    expect(updated.values).toEqual({ region: "us" });
  });

  it("refuses an option value of the wrong type and a secret outside the Keychain", () => {
    const source = temp();
    writePlugin(source);
    const config = service();
    config.installPlugin(source);
    expect(() => config.setPluginValues("acme-dev", { region: "mars" })).toThrow("Region must be one of eu, us.");
    expect(() => config.setPluginValues("acme-dev", { api_token: "x" })).toThrow("kept in the Keychain");
  });

  it("loads a development folder in place, picks up edits on reload, and never deletes it", () => {
    const dir = temp();
    writePlugin(dir);
    const config = service();
    const loaded = config.registerDevPlugin(dir);
    expect(loaded).toMatchObject({ name: "acme-dev", dev: true, root: dir });
    config.setPluginEnabled("acme-dev", true);
    write(path.join(dir, "commands", "fresh.md"), "New command\n");
    config.reload();
    expect(config.commands().commands.some((entry) => entry.command.name === "fresh")).toBe(true);
    config.uninstallPlugin("acme-dev");
    expect(existsSync(path.join(dir, "capsule-plugin.json"))).toBe(true);
    expect(config.plugins()).toEqual([]);
  });

  it("uninstalls a copy with its folder, option values and settings entry", () => {
    const source = temp();
    writePlugin(source);
    const config = service();
    config.installPlugin(source);
    config.setPluginValues("acme-dev", { region: "us" });
    config.uninstallPlugin("acme-dev");
    expect(existsSync(path.join(config.pluginsDir, "acme-dev"))).toBe(false);
    expect(existsSync(config.pluginDataDir("acme-dev"))).toBe(false);
    expect(JSON.parse(readFileSync(config.paths.userSettings, "utf8")).plugins).toBeUndefined();
  });

  it("asks again before a newly installed plugin may approve, whatever an old entry of its name says", () => {
    const source = temp();
    writePlugin(source);
    const { open, userFile } = configFixture({ appVersion: "0.11.0" });
    write(userFile, JSON.stringify({ plugins: { "acme-dev": { enabled: true, mayApprove: true } } }));
    const config = open();
    expect(config.installPlugin(source)).toMatchObject({ enabled: false, mayApprove: false });
    config.setPluginEnabled("acme-dev", true);
    expect(config.mayApprove(config.extended().hooks.PermissionRequest![0]!.source)).toBe(false);
  });

  it("asks again when an update comes from another place, and only then", () => {
    const source = temp();
    writePlugin(source);
    const config = service();
    const place = "https://example.com/team/setup.git";
    config.installPlugin(source, place);
    config.setPluginEnabled("acme-dev", true);
    config.setPluginMayApprove("acme-dev", true);
    expect(config.installPlugin(source, place)).toMatchObject({ enabled: true, mayApprove: true, from: place });
    expect(config.installPlugin(source, "https://example.org/other.git")).toMatchObject({ enabled: true, mayApprove: false, from: "https://example.org/other.git" });
    expect(config.installPlugin(source).from).toBeUndefined();
  });

  it("installs and uninstalls nothing while the settings file cannot be written", () => {
    const source = temp();
    writePlugin(source);
    const { open, userFile } = configFixture({ appVersion: "0.11.0" });
    const config = open();
    config.installPlugin(source);
    config.setPluginEnabled("acme-dev", true);
    config.setPluginValues("acme-dev", { region: "us" });
    const other = temp();
    writePlugin(other, { name: "other-tools" });
    const good = readFileSync(userFile, "utf8");
    write(userFile, "{ broken");
    config.reload();
    expect(() => config.uninstallPlugin("acme-dev")).toThrow(/has an error at line/);
    expect(existsSync(path.join(config.pluginsDir, "acme-dev", "capsule-plugin.json"))).toBe(true);
    expect(existsSync(config.pluginDataDir("acme-dev"))).toBe(true);
    expect(() => config.installPlugin(other)).toThrow(/has an error at line/);
    expect(existsSync(path.join(config.pluginsDir, "other-tools"))).toBe(false);
    // Once the file is fixed, uninstalling works.
    write(userFile, good);
    config.reload();
    config.uninstallPlugin("acme-dev");
    expect(config.plugins()).toEqual([]);
    expect(existsSync(path.join(config.pluginsDir, "acme-dev"))).toBe(false);
  });

  it("lists each problem in a plugin's files once", () => {
    const source = temp();
    writePlugin(source);
    write(path.join(source, "commands", "later.md"), "---\nsend: later\n---\nGo\n");
    write(path.join(source, "styles", "odd.md"), "---\nname: Odd\nsurprise: yes\n---\nBe odd.\n");
    const config = service();
    config.installPlugin(source);
    config.setPluginEnabled("acme-dev", true);
    const { problems } = config.diagnostics();
    const lines = problems.map((problem) => `${problem.path} ${problem.message}`);
    expect(lines.filter((line) => line.includes("send must be"))).toHaveLength(1);
    expect(new Set(lines).size).toBe(lines.length);
  });

  it("refuses to install a folder with errors", () => {
    const source = temp();
    writePlugin(source, { name: "capsule-tools" });
    const config = service();
    expect(() => config.installPlugin(source)).toThrow("reserved for Capsule");
  });
});
