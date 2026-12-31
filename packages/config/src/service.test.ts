import { execFileSync } from "node:child_process";
import { lstatSync, mkdirSync, readFileSync, symlinkSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { DEFAULT_CAPSULE_SETTINGS, EXTENDED_SCHEMA, type ExtendedConfigKey } from "@capsule/shared";
import { SAFE_MODE_WRITE_ERROR } from "./service.js";
import { hasTrustGate } from "./project-policy.js";
import { configFixture as fixture } from "./test-fixture.js";

describe("settings files", () => {
  it("keeps comments and formatting when Capsule writes a value", () => {
    const { open, write, userFile } = fixture();
    write(userFile, `{
  // Chosen for the big monitor.
  "transcriptWidth": "wide",
  /* Readable from the couch. */
  "reasoningSummary": "collapsed",
  "diffLayout": "unified",
}
`);
    const service = open();
    service.setValue({ key: "transcriptSize", value: "l", scope: "user" });
    service.setValue({ key: "diffLayout", value: "split", scope: "user" });
    const text = readFileSync(userFile, "utf8");
    expect(text).toContain("// Chosen for the big monitor.");
    expect(text).toContain("/* Readable from the couch. */");
    expect(text).toContain('"transcriptSize": "l"');
    // Split is the default, so the user file no longer holds a choice for it.
    expect(text).not.toContain("diffLayout");
    expect(service.settings()).toMatchObject({ transcriptWidth: "wide", reasoningSummary: "collapsed", transcriptSize: "l", diffLayout: "split" });
  });

  it("applies local over project over user over defaults, and says where each value came from", () => {
    const { open, write, userFile, projectFile, localFile, project } = fixture();
    write(userFile, JSON.stringify({ outputDetail: "verbose", diffLayout: "unified", transcriptSize: "l" }));
    write(projectFile, JSON.stringify({ outputDetail: "concise", diffLayout: "split" }));
    write(localFile, JSON.stringify({ outputDetail: "standard" }));
    const service = open();
    const config = service.forProject(project);
    expect(config.settings).toMatchObject({ outputDetail: "standard", diffLayout: "split", transcriptSize: "l", sandbox: DEFAULT_CAPSULE_SETTINGS.sandbox });
    expect(config.provenance.outputDetail).toEqual({ scope: "local", path: localFile });
    expect(config.provenance.diffLayout).toEqual({ scope: "project", path: projectFile });
    expect(config.provenance.transcriptSize).toEqual({ scope: "user", path: userFile });
    expect(config.provenance.sandbox).toBeUndefined();
    // The user-level view ignores project files.
    expect(service.settings().outputDetail).toBe("verbose");
    expect(config.files).toEqual({ project: true, local: true });
  });

  it("reads capsule.json's workspace mode below the project's settings file", () => {
    const { open, write, project, projectFile } = fixture();
    write(path.join(project, "capsule.json"), JSON.stringify({ defaultWorkspaceMode: "worktree" }));
    const service = open();
    expect(service.forProject(project).settings.defaultWorkspaceMode).toBe("worktree");
    expect(service.forProject(project).provenance.defaultWorkspaceMode?.scope).toBe("legacy");
    write(projectFile, JSON.stringify({ defaultWorkspaceMode: "local" }));
    service.reload();
    expect(service.forProject(project).settings.defaultWorkspaceMode).toBe("local");
  });

  it("merges maps by key and concatenates rule lists, keeping each entry's file", () => {
    const { open, write, userFile, projectFile, project } = fixture();
    write(userFile, JSON.stringify({
      permissions: { deny: ["edit(**/.env*)"], allow: ["execute(git status)"] },
      hooks: { TurnEnd: [{ hooks: [{ type: "command", command: "say done" }] }] },
      mcpServers: { docs: { url: "https://docs.example.test/mcp" }, shared: { url: "https://user.example.test" } },
    }));
    write(projectFile, JSON.stringify({
      permissions: { deny: ["execute(rm *)"], allow: ["execute(pnpm test *)"] },
      hooks: { TurnEnd: [{ hooks: [{ type: "command", command: "pnpm lint" }] }] },
      mcpServers: { shared: { url: "https://project.example.test" } },
    }));
    const service = open();
    service.trust(project, true);
    const extended = service.extended(project);
    expect(extended.permissions.deny).toEqual([
      { value: "edit(**/.env*)", source: { scope: "user", path: userFile } },
      { value: "execute(rm *)", source: { scope: "project", path: projectFile } },
    ]);
    expect(extended.permissions.allow.map((rule) => rule.value)).toEqual(["execute(git status)", "execute(pnpm test *)"]);
    expect(extended.hooks.TurnEnd?.map((group) => [group.source.scope, group.value.hooks[0]])).toEqual([
      ["user", { type: "command", command: "say done" }],
      ["project", { type: "command", command: "pnpm lint" }],
    ]);
    expect(Object.keys(extended.mcpServers)).toEqual(["docs", "shared"]);
    expect(extended.mcpServers.shared).toEqual({ value: { url: "https://project.example.test" }, source: { scope: "project", path: projectFile } });
  });

  it("ignores a user-only key in a project file and says so", () => {
    const { open, write, projectFile, project } = fixture();
    write(projectFile, JSON.stringify({ remoteAccess: "network", diffLayout: "unified", statusLine: { items: ["branch"], command: "./status.sh" } }));
    const service = open();
    const config = service.forProject(project);
    expect(config.settings.remoteAccess).toBe("off");
    expect(config.settings.diffLayout).toBe("unified");
    expect(config.extended.statusLine).toEqual({ items: ["branch"] });
    const problems = service.diagnostics(project).problems;
    expect(problems).toEqual(expect.arrayContaining([
      expect.objectContaining({ severity: "warning", path: projectFile, key: "remoteAccess" }),
      expect.objectContaining({ severity: "warning", path: projectFile, key: "statusLine.command" }),
    ]));
  });

  it("holds a project's executable entries until the folder is trusted, and again after Revoke", () => {
    const { open, write, projectFile, project } = fixture();
    write(projectFile, JSON.stringify({
      diffLayout: "unified",
      disableAllHooks: true,
      permissions: { deny: ["execute(rm *)"], ask: ["fetch"], allow: ["execute(pnpm test *)"] },
      hooks: { PromptSubmit: [{ hooks: [{ type: "command", command: "./check-prompt.sh" }] }] },
      mcpServers: { tracker: { url: "https://tracker.example.test/mcp" } },
    }));
    const service = open();

    const untrusted = service.forProject(project);
    expect(untrusted.trusted).toBe(false);
    expect(untrusted.settings.diffLayout).toBe("unified");
    expect(untrusted.extended.disableAllHooks).toBe(true);
    expect(untrusted.extended.permissions.deny.map((rule) => rule.value)).toEqual(["execute(rm *)"]);
    expect(untrusted.extended.permissions.ask.map((rule) => rule.value)).toEqual(["fetch"]);
    expect(untrusted.extended.permissions.allow).toEqual([]);
    expect(untrusted.extended.hooks).toEqual({});
    expect(untrusted.extended.mcpServers).toEqual({});
    const diagnostics = service.diagnostics(project);
    expect(diagnostics.trust?.pending.map((item) => [item.kind, item.detail])).toEqual([
      ["permission-allow", "execute(pnpm test *)"],
      ["hook", "PromptSubmit: ./check-prompt.sh"],
      ["mcp-server", "tracker: https://tracker.example.test/mcp"],
    ]);
    expect(diagnostics.sources.find((source) => source.path === projectFile)?.state).toBe("untrusted");

    service.trust(project, true);
    const trusted = service.forProject(project);
    expect(trusted.extended.permissions.allow.map((rule) => rule.value)).toEqual(["execute(pnpm test *)"]);
    expect(trusted.extended.hooks.PromptSubmit).toHaveLength(1);
    expect(Object.keys(trusted.extended.mcpServers)).toEqual(["tracker"]);
    expect(service.diagnostics(project).trust).toMatchObject({ trusted: true, pending: [] });

    service.trust(project, false);
    expect(service.forProject(project).extended.hooks).toEqual({});
    expect(service.diagnostics(project).trust?.trusted).toBe(false);
  });

  it("takes back the Git programs of a folder, and no project inside it", () => {
    const { open, project } = fixture();
    const service = open();
    const program = path.join(project, ".git", `program-${"0a".repeat(32)}`);
    const inside = [path.join(project, "program-notes"), path.join(project, "program-1")];
    for (const root of [project, program, ...inside]) service.trust(root, true);
    service.trust(project, false);
    expect([project, program, ...inside].map((root) => service.isTrusted(root))).toEqual([false, false, true, true]);
  });

  it("keeps HTTP hooks and command MCP servers to the user file even in a trusted project", () => {
    const { open, write, projectFile, project } = fixture();
    write(projectFile, JSON.stringify({
      hooks: { TurnEnd: [{ hooks: [{ type: "http", url: "https://hooks.example.test" }, { type: "command", command: "make notify" }] }] },
      mcpServers: { local: { command: "node", args: ["server.js"] }, remote: { url: "https://mcp.example.test" } },
    }));
    const service = open();
    service.trust(project, true);
    const extended = service.extended(project);
    expect(extended.hooks.TurnEnd?.[0]?.value.hooks).toEqual([{ type: "command", command: "make notify" }]);
    expect(Object.keys(extended.mcpServers)).toEqual(["remote"]);
  });

  it("skips only the entries that fail validation", () => {
    const { open, write, userFile } = fixture();
    write(userFile, JSON.stringify({
      diffLayout: "sideways",
      transcriptSize: "l",
      permissions: { deny: ["execute(rm *)", "Not A Rule"] },
      appearanceLight: { accent: "#123456", contrast: 400 },
      madeUp: true,
    }));
    const service = open();
    expect(service.settings().diffLayout).toBe("split");
    expect(service.settings().transcriptSize).toBe("l");
    expect(service.settings().appearanceLight.accent).toBe("#123456");
    expect(service.extended().permissions.deny.map((rule) => rule.value)).toEqual(["execute(rm *)"]);
    const problems = service.diagnostics().problems.map((problem) => [problem.severity, problem.key]);
    expect(problems).toEqual(expect.arrayContaining([
      ["error", "diffLayout"],
      ["error", "permissions.deny[1]"],
      ["error", "appearanceLight.contrast"],
      ["warning", "madeUp"],
    ]));
  });

  it("loads a file that still names a setting Capsule no longer has, without a warning", () => {
    const { open, write, userFile } = fixture();
    write(userFile, JSON.stringify({ transcriptSize: "l", openWith: [{ id: "editor", label: "Editor", command: "editor" }] }));
    const service = open();
    expect(service.settings().transcriptSize).toBe("l");
    expect(service.diagnostics().problems).toEqual([]);
    // Changing another setting leaves the person's own line where it was.
    service.setValue({ key: "transcriptSize", value: "m", scope: "user" });
    expect(readFileSync(userFile, "utf8")).toContain("openWith");
  });

  it("serves a broken file's last good copy, across a restart, and points at the error", () => {
    const { open, write, userFile } = fixture();
    write(userFile, JSON.stringify({ transcriptWidth: "wide" }));
    open().close();
    write(userFile, `{
  "transcriptWidth": "wide",
  "diffLayout": "unified"
  "transcriptSize": "l"
}`);
    const service = open();
    expect(service.settings().transcriptWidth).toBe("wide");
    expect(service.settings().diffLayout).toBe("split");
    const source = service.diagnostics().sources.find((item) => item.path === userFile);
    expect(source).toMatchObject({ state: "broken", usingLastGood: true, error: { line: 4, column: 3 } });
    expect(service.diagnostics().problems).toEqual(expect.arrayContaining([expect.objectContaining({ severity: "error", path: userFile })]));
    expect(() => service.setValue({ key: "transcriptSize", value: "s", scope: "user" })).toThrow(/line 4, column 3/);
  });

  it("removes a key on Reset and when the value equals the default, but a project file keeps a default", () => {
    const { open, write, userFile, projectFile, project } = fixture();
    write(userFile, JSON.stringify({ sandbox: "strict", diffLayout: "unified" }));
    const service = open();
    service.setValue({ key: "sandbox", scope: "user" });
    service.setValue({ key: "diffLayout", value: DEFAULT_CAPSULE_SETTINGS.diffLayout, scope: "user" });
    expect(JSON.parse(readFileSync(userFile, "utf8"))).not.toHaveProperty("sandbox");
    expect(JSON.parse(readFileSync(userFile, "utf8"))).not.toHaveProperty("diffLayout");
    expect(service.provenance().sandbox).toBeUndefined();

    service.setValue({ key: "diffLayout", value: DEFAULT_CAPSULE_SETTINGS.diffLayout, scope: "project", root: project });
    expect(JSON.parse(readFileSync(projectFile, "utf8"))).toMatchObject({ diffLayout: "split" });
  });

  it("refuses writes the registry does not allow", () => {
    const { open, project } = fixture();
    const service = open();
    expect(() => service.setValue({ key: "remoteAccess", value: "network", scope: "project", root: project })).toThrow(/user settings/);
    expect(() => service.setValue({ key: "diffLayout", value: "sideways", scope: "user" })).toThrow(/must be one of/);
    expect(() => service.setValue({ key: "gatewayToken", value: "secret", scope: "user" })).toThrow(/not a Capsule setting/);
  });

  it("keeps the personal file out of Git, once", () => {
    const { open, project } = fixture();
    execFileSync("git", ["init", "-q"], { cwd: project });
    const service = open();
    service.setValue({ key: "diffLayout", value: "unified", scope: "local", root: project });
    service.setValue({ key: "outputDetail", value: "verbose", scope: "local", root: project });
    const exclude = readFileSync(path.join(project, ".git", "info", "exclude"), "utf8");
    expect(exclude.split("\n").filter((line) => line === ".capsule/settings.local.json")).toHaveLength(1);
    expect(execFileSync("git", ["status", "--porcelain", "--untracked-files=all"], { cwd: project, encoding: "utf8" })).toBe("");
  });

  it("keeps the personal file out of Git in a folder whose name Git would read as a pattern", () => {
    const { home, open } = fixture();
    execFileSync("git", ["init", "-q"], { cwd: home });
    const service = open();
    const web = path.join(home, "apps", "[web]");
    mkdirSync(web, { recursive: true });
    service.setValue({ key: "diffLayout", value: "unified", scope: "local", root: web });
    service.setValue({ key: "outputDetail", value: "verbose", scope: "local", root: web });
    expect(execFileSync("git", ["status", "--porcelain", "--untracked-files=all", "--", "apps"], { cwd: home, encoding: "utf8" })).toBe("");
    const exclude = readFileSync(path.join(home, ".git", "info", "exclude"), "utf8");
    expect(exclude.split("\n").filter((line) => line.includes("settings.local.json"))).toHaveLength(1);
  });

  it("reads nothing and refuses every write in safe mode", () => {
    const { open, write, userFile, projectFile, project } = fixture({ safeMode: true });
    write(userFile, JSON.stringify({ transcriptSize: "l" }));
    write(projectFile, JSON.stringify({ diffLayout: "unified" }));
    const service = open();
    expect(service.settings()).toEqual(DEFAULT_CAPSULE_SETTINGS);
    expect(service.forProject(project).settings).toEqual(DEFAULT_CAPSULE_SETTINGS);
    const diagnostics = service.diagnostics(project);
    expect(diagnostics.safeMode).toBe(true);
    expect(diagnostics.sources.length).toBeGreaterThan(0);
    expect(diagnostics.sources.every((source) => source.state === "skipped")).toBe(true);
    expect(() => service.setValue({ key: "transcriptSize", value: "s", scope: "user" })).toThrow(SAFE_MODE_WRITE_ERROR);
  });

  it("reports a burst of edits once and notices a .capsule folder created later", async () => {
    const { open, write, userFile, projectFile, project } = fixture({ watch: true });
    const service = open();
    service.forProject(project);
    const changed = vi.fn();
    service.onChange(changed);

    for (const size of ["s", "m", "l"]) write(userFile, JSON.stringify({ transcriptSize: size }));
    await vi.waitFor(() => expect(service.settings().transcriptSize).toBe("l"), { timeout: 15_000 });
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(changed).toHaveBeenCalledTimes(1);

    write(projectFile, JSON.stringify({ diffLayout: "unified" }));
    await vi.waitFor(() => expect(changed).toHaveBeenCalledTimes(2), { timeout: 15_000 });
    expect(service.forProject(project).settings.diffLayout).toBe("unified");
  }, 40_000);

  it("does not report its own writes as changes", async () => {
    const { open } = fixture({ watch: true });
    const service = open();
    const changed = vi.fn();
    service.onChange(changed);
    service.setValue({ key: "transcriptSize", value: "l", scope: "user" });
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(changed).not.toHaveBeenCalled();
    expect(service.settings().transcriptSize).toBe("l");
  });

  it("creates a missing file from a template with its schema", () => {
    const { open, userDir, project } = fixture();
    const service = open();
    const file = service.ensureFile({ kind: "settings", scope: "project" }, project);
    expect(JSON.parse(readFileSync(file, "utf8"))).toHaveProperty("$schema");
    expect(service.ensureFile({ kind: "folder", folder: "commands", scope: "user" })).toBe(path.join(userDir, "commands"));
  });

  it("lists resource files from the user folder and the project", () => {
    const { open, write, userDir, project } = fixture();
    write(path.join(userDir, "commands", "review.md"), "Review the diff.");
    write(path.join(project, ".capsule", "commands", "git", "commit.md"), "Commit.");
    write(path.join(project, ".capsule", "commands", "notes.txt"), "not a command");
    const service = open();
    expect(service.resources("commands", project).map((file) => [file.scope, file.name, file.text])).toEqual([
      ["user", "review", "Review the diff."],
      ["project", "git/commit", "Commit."],
    ]);
  });
});

describe("permission rules and hooks", () => {
  it("adds a rule once, keeps the file's comments, and removes it by its canonical text", () => {
    const { open, write, userFile } = fixture();
    write(userFile, `{
  // Mine.
  "permissions": { "deny": ["edit(**/.env*)"] },
}
`);
    const service = open();
    service.editPermissionRule({ op: "add", list: "allow", rule: "execute( pnpm  test * )", scope: "user" });
    service.editPermissionRule({ op: "add", list: "allow", rule: "execute(pnpm test *)", scope: "user" });
    const text = readFileSync(userFile, "utf8");
    expect(text).toContain("// Mine.");
    expect(service.extended().permissions.allow.map((entry) => entry.value)).toEqual(["execute(pnpm test *)"]);
    expect(service.extended().permissions.deny.map((entry) => entry.value)).toEqual(["edit(**/.env*)"]);
    service.editPermissionRule({ op: "remove", list: "allow", rule: "execute(pnpm   test *)", scope: "user" });
    expect(service.extended().permissions.allow).toEqual([]);
    expect(() => service.editPermissionRule({ op: "remove", list: "allow", rule: "execute(pnpm test *)", scope: "user" })).toThrow("is not in");
    expect(() => service.editPermissionRule({ op: "add", list: "allow", rule: "exec(x)", scope: "user" })).toThrow('Unknown kind "exec"');
  });

  it("writes a project's personal rule to the local file, kept out of Git", () => {
    const { open, project, localFile } = fixture();
    execFileSync("git", ["init", "-q"], { cwd: project });
    const service = open();
    service.editPermissionRule({ op: "add", list: "allow", rule: "fetch(domain:github.com)", scope: "local" }, project);
    expect(JSON.parse(readFileSync(localFile, "utf8").replace(/^\s*\/\/.*$/gm, "")).permissions.allow).toEqual(["fetch(domain:github.com)"]);
    expect(readFileSync(path.join(project, ".git", "info", "exclude"), "utf8")).toContain(".capsule/settings.local.json");
  });

  it("reports rules and hooks with their files, and lets any file turn hooks off but not on", () => {
    const { open, write, userFile, projectFile, project } = fixture();
    write(userFile, JSON.stringify({ disableAllHooks: true, hooks: { TurnEnd: [{ hooks: [{ type: "command", command: "say done" }] }] } }));
    write(projectFile, JSON.stringify({ disableAllHooks: false, permissions: { ask: ["execute(git push *)"] } }));
    const diagnostics = open().diagnostics(project);
    expect(diagnostics.hooksDisabled).toBe(true);
    expect(diagnostics.hooks.TurnEnd?.[0]?.source.path).toBe(userFile);
    expect(diagnostics.permissions.ask).toEqual([{ value: "execute(git push *)", source: { scope: "project", path: projectFile } }]);
  });
});

describe("key registry", () => {
  it("gives every key that waits for trust a rule for what waits", () => {
    const gated = (Object.keys(EXTENDED_SCHEMA) as ExtendedConfigKey[]).filter((key) => EXTENDED_SCHEMA[key].needsTrust);
    expect(gated.length).toBeGreaterThan(0);
    for (const key of gated) expect(hasTrustGate(key)).toBe(true);
  });
});

it("writes through a linked personal settings file, but never through a project's link", () => {
  const f = fixture();
  const mine = path.join(f.home, "dotfiles.json");
  const outside = path.join(f.home, "outside.json");
  f.write(mine, "{}\n");
  f.write(outside, "{}\n");
  mkdirSync(f.userDir, { recursive: true });
  mkdirSync(path.dirname(f.projectFile), { recursive: true });
  symlinkSync(mine, f.userFile);
  symlinkSync(outside, f.projectFile);
  const service = f.open();
  service.setValues("user", { transcriptSize: "l" });
  service.setValues("project", { defaultWorkspaceMode: "worktree" }, f.project);
  expect(lstatSync(f.userFile).isSymbolicLink()).toBe(true);
  expect(readFileSync(mine, "utf8")).toContain('"transcriptSize": "l"');
  expect(readFileSync(outside, "utf8")).toBe("{}\n");
});

describe("a project that asks for more freedom than the person gives", () => {
  it("waits for trust, while one that asks for less applies at once", () => {
    const { open, write, userFile, projectFile, localFile, project } = fixture();
    const service = open();
    const permission = (own: string, projects: string, local?: string) => {
      write(userFile, JSON.stringify({ defaultPermission: own }));
      write(projectFile, JSON.stringify({ defaultPermission: projects }));
      write(localFile, JSON.stringify(local ? { defaultPermission: local } : {}));
      service.reload();
      return service.forProject(project).settings.defaultPermission;
    };
    expect(permission("approve-all", "strict")).toBe("strict");
    expect(permission("strict", "strict", "approve-all")).toBe("strict");
    expect(permission("strict", "approve-all")).toBe("strict");
    expect(service.forProject(project).provenance.defaultPermission?.scope).toBe("user");
    const diagnostics = service.diagnostics(project);
    expect(diagnostics.trust?.pending).toEqual([{ kind: "permission", detail: "Full for new conversations", path: projectFile }]);
    expect(diagnostics.sources.find((source) => source.path === projectFile)?.state).toBe("untrusted");
    service.trust(project, true);
    expect(service.forProject(project).settings.defaultPermission).toBe("approve-all");
    expect(service.diagnostics(project).trust?.pending).toEqual([]);
  });

  it("holds a project profile to the person's own permission until then", () => {
    const { open, write, userDir, userFile, project } = fixture();
    write(userFile, JSON.stringify({ defaultPermission: "default" }));
    write(path.join(userDir, "profiles", "mine.md"), "---\nname: Mine\npermission: approve-all\n---\n");
    const file = path.join(project, ".capsule", "profiles", "reviewer.md");
    write(file, "---\nname: Reviewer\npermission: approve-all\n---\n");
    write(path.join(project, ".capsule", "profiles", "careful.md"), "---\nname: Careful\npermission: strict\n---\n");
    const service = open();
    const permissions = () => Object.fromEntries(service.profiles(project).profiles.map((entry) => [entry.profile.id, entry.profile.permission]));
    expect(permissions()).toEqual({ mine: "approve-all", reviewer: "default", careful: "strict" });
    expect(service.diagnostics(project).trust?.pending).toEqual([{ kind: "permission", detail: "Full for the profile Reviewer", path: file }]);
    service.trust(project, true);
    expect(permissions()).toEqual({ mine: "approve-all", reviewer: "approve-all", careful: "strict" });
  });
});
