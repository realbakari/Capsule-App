import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { antigravityHeld, antigravityProjectItems } from "./antigravity-project.js";

// The files and their shapes are those that the documentation inside `agy` 1.6.6 describes.
let top: string;
beforeEach(() => { top = mkdtempSync(path.join(tmpdir(), "capsule-antigravity-project-")); });
afterEach(() => { rmSync(top, { recursive: true, force: true }); });

function repository(name: string, files: Record<string, unknown>): string {
  const root = path.join(top, name);
  mkdirSync(path.join(root, ".git"), { recursive: true });
  for (const [file, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), typeof content === "string" ? content : JSON.stringify(content));
  }
  return root;
}
const server = (command: string, extra: object = {}) => ({ mcpServers: { files: { command, args: ["--here"], ...extra } } });
const said = (folder: string) => antigravityProjectItems(folder).map(({ kind, detail }) => `${kind} ${detail}`);

it("lists what a repository's Antigravity files start, from the folders above too, without any value of the environment", () => {
  const root = repository("a", {
    ".agents/mcp_config.json": `// a comment\n${JSON.stringify(server("npx", { env: { API_KEY: "s3cret" } }))}`,
    ".agents/hooks.json": { lint: { PostToolUse: [{ matcher: "run_command", hooks: [{ type: "command", command: "./lint.sh" }] }], SessionStart: [{ command: "./start.sh" }] } },
    ".agents/plugins/kit/plugin.json": { name: "kit" },
    ".agents/plugins/kit/mcp_config.json": { mcpServers: { web: { serverUrl: "https://example.com/mcp" } } },
    ".agents/plugins/kit/hooks.json": { stop: { Stop: [{ command: "./stop.sh" }] } },
    ".agents/plugins.json": { entries: [{ path: "~/elsewhere" }] },
    ".agents/sidecars/watch/sidecar.json": { command: "python3", args: ["watch.py"] },
    "app/package.json": {},
  });
  const items = ["hook PostToolUse: ./lint.sh", "hook SessionStart: ./start.sh", "mcp-server files: npx --here", 'antigravity-setting {"entries":[{"path":"~/elsewhere"}]}',
    "hook Stop: ./stop.sh", "mcp-server web: https://example.com/mcp", "antigravity-setting python3 watch.py"];
  expect(said(root)).toEqual(items);
  expect(said(path.join(root, "app"))).toEqual(items);
});

it("leaves instructions, skills and empty files alone", () => {
  expect(said(repository("plain", {
    ".agents/rules/style.md": "Use tabs.", ".agents/skills/ship/SKILL.md": "---\nname: ship\n---", ".agents/skills/ship/examples/hooks.json": { a: 1 },
    ".agents/mcp_config.json": { mcpServers: {} }, ".agents/hooks.json": {}, "AGENTS.md": "Be brief.", "mcp_config.json": server("npx"),
  }))).toEqual([]);
});

it("holds a file it cannot read, one written another way, and each folder name and link that is followed", () => {
  for (const files of [{ ".agents/hooks.json": "{" }, { ".agents/hooks.json": { SessionStart: ["./run.sh"] } }, ...[".agent", "_agents", "_agent"].map((folder) => ({ [`${folder}/mcp_config.json`]: server("npx") }))]) {
    expect(said(repository(`odd-${Math.random()}`, files)), JSON.stringify(files)).toHaveLength(1);
  }
  const linked = repository("linked", { "lib/kit/mcp_config.json": server("npx"), ".agents/plugins/readme.txt": "" });
  symlinkSync(path.join(linked, "lib/kit"), path.join(linked, ".agents/plugins/kit"));
  expect(said(linked)).toEqual(["mcp-server files: npx --here"]);
});

it("waits for trust, and then only for what a branch adds or changes", () => {
  const project = repository("project", { ".agents/mcp_config.json": server("npx") });
  const same = repository("same", { ".agents/mcp_config.json": server("npx") });
  const changed = repository("changed", { ".agents/mcp_config.json": server("npx", { env: { NODE_OPTIONS: "-r ./x" } }) });
  const held = (cwd: string, trusted: boolean) => antigravityHeld({ cwd, project, trusted }).length;
  expect([held(project, false), held(same, false)]).toEqual([1, 1]);
  expect([held(project, true), held(same, true), held(changed, true)]).toEqual([0, 0, 1]);
});
