import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { INDEX_READ, indexReadEnvironment } from "@capsule/filesystem";
import type { PendingTrustItem } from "@capsule/shared";
import { filesBelow, list, record, strings, within, type Found } from "./agent-files.js";
import { readJsonc } from "./jsonc.js";

/*
 * Claude Code reads a repository's own settings: hooks and helpers it runs,
 * rules that approve work, servers it starts. In a terminal it asks before it
 * trusts a folder with those. Started by an app it does not, so Capsule does.
 */

/** Settings that run nothing, approve nothing and send nothing elsewhere. */
const HARMLESS = new Set(["$schema", "model", "effortLevel", "outputStyle", "language", "attribution", "includeCoAuthoredBy", "alwaysThinkingEnabled", "plansDirectory", "respectGitignore"]);
/** What a command, skill or agent of the repository can carry to the same effect. YAML can write a name in many ways, so its head is only searched. */
const POWERS = /\b(?:hooks|allowed-?tools|mcpServers|permissionMode)\b|\\/iu;
const RUNS = /!`|^\s*`{3,}!/mu;
/** A folder of skills can hold a whole plugin, whose own files name what it runs. */
const PLUGIN = /(?:^|[\\/])(?:plugin|hooks|\.mcp|\.lsp)\.json$/iu;
const WANTED = new RegExp(`\\.md$|${PLUGIN.source}`, "iu");
const DOCUMENTS = ["commands", "skills", "agents"];

/** Folders of skills further down, which Claude takes in once it opens a file near them. Git's own list is used, since it is short and quick to read. */
function skillsBelow(folder: string): string[] {
  try {
    const files = execFileSync("git", [...INDEX_READ, "-z", "--", ":(glob)*/**/.claude/skills/**"], { cwd: folder, env: indexReadEnvironment(), encoding: "utf8", maxBuffer: 16 * 1024 * 1024, timeout: 5_000, stdio: ["ignore", "pipe", "ignore"], windowsHide: true }).split("\0");
    return [...new Set(files.flatMap((file) => /^(.+?\/\.claude\/skills)\//u.exec(file)?.[1] ?? []))].map((below) => path.join(folder, below));
  } catch { return []; }
}

function settingItems(file: string, value: unknown): Found[] {
  const { hooks, permissions, env, ...rest } = record(value);
  const { allow, deny: _deny, ask: _ask, ...looser } = record(permissions);
  const item = (kind: PendingTrustItem["kind"], detail: string, whole: unknown = detail): Found => ({ item: { kind, detail: detail.slice(0, 300), path: file, agent: "claude" }, whole: JSON.stringify([kind, detail, whole]) });
  return [
    ...Object.entries(record(hooks)).flatMap(([event, groups]) => list(groups).flatMap((group) => list(record(group).hooks).map((hook) => {
      const { command, url, prompt, type } = record(hook);
      return item("hook", `${event}: ${String(command ?? url ?? prompt ?? type)}`, [record(group).matcher, hook]);
    }))),
    ...strings(allow).map((rule) => item("permission-allow", rule)),
    ...Object.entries(looser).map(([key, chosen]) => item("permission", `${key}: ${JSON.stringify(chosen)}`)),
    // A value can be a key of the person's own, so only the name is shown.
    ...Object.entries(record(env)).map(([name, set]) => item("environment", name, set)),
    ...Object.entries(rest).filter(([key]) => !HARMLESS.has(key)).map(([key, chosen]) => item("claude-setting", `${key}: ${JSON.stringify(chosen)}`)),
  ];
}

function documentItems(folder: string): Found[] {
  const item = (name: string, whole: string): Found => ({ item: { kind: "claude-setting", detail: path.join(path.basename(folder), name), path: path.join(folder, name), agent: "claude" }, whole: JSON.stringify([name, whole]) });
  try {
    const names = filesBelow(folder, WANTED);
    // Compared by where it is, so a branch's copy never counts as the same.
    if (!names) return [item("", folder)];
    return names.flatMap((name) => {
      const text = readFileSync(path.join(folder, name), "utf8").replace(/^\uFEFF/u, "");
      return PLUGIN.test(name) || POWERS.test(text.split(/^---/mu)[1] ?? "") || RUNS.test(text) ? [item(name, text)] : [];
    });
  } catch (error) { return (error as NodeJS.ErrnoException).code === "ENOENT" ? [] : [item("", folder)]; }
}

function found(folder: string): Found[] {
  return [...skillsBelow(folder).flatMap(documentItems), ...within(folder).flatMap((at) => {
    const claude = path.join(at, ".claude");
    const read = (file: string, items: (value: unknown) => Found[]): Found[] => {
      const content = readJsonc(file);
      if (content.state === "missing") return [];
      return content.state === "ok" ? items(content.value) : [{ item: { kind: "claude-setting", detail: "Capsule could not read this file.", path: file, agent: "claude" }, whole: file }];
    };
    const settings = (name: string) => { const file = path.join(claude, name); return read(file, (value) => settingItems(file, value)); };
    const servers = path.join(at, ".mcp.json");
    return [
      ...settings("settings.json"), ...settings("settings.local.json"),
      ...read(servers, (value) => Object.entries(record(record(value).mcpServers)).map(([name, server]): Found => {
        const { command, args, url } = record(server);
        return { item: { kind: "mcp-server", detail: `${name}: ${[command ?? url, ...strings(args)].filter(Boolean).join(" ")}`, path: servers, agent: "claude" }, whole: JSON.stringify([name, server]) };
      })),
      ...DOCUMENTS.flatMap((name) => documentItems(path.join(claude, name))),
    ];
  })];
}

/** Everything in a folder's Claude files that runs something or approves work. */
export function claudeProjectItems(folder: string): PendingTrustItem[] {
  return found(folder).map(({ item }) => item);
}

/** What still applies from the files that are held: the rules that only make Claude more careful. */
function carefulRules(folder: string): { deny: string[]; ask: string[] } {
  const rules = within(folder).flatMap((at) => ["settings.json", "settings.local.json"].map((name) => {
    const found = readJsonc(path.join(at, ".claude", name));
    return record(found.state === "ok" ? record(found.value).permissions : undefined);
  }));
  return { deny: rules.flatMap(({ deny }) => strings(deny)), ask: rules.flatMap(({ ask }) => strings(ask)) };
}

/**
 * Where Claude takes a project's settings from, when that is not the folder it
 * works in: `empty` while the project is not trusted, and the project itself
 * for a worktree whose branch carries something the project does not.
 */
export function claudeProjectConfig({ cwd, project, trusted, empty }: { cwd: string; project?: string; trusted: boolean; empty: string }): { root: string; deny: string[]; ask: string[] } | undefined {
  const items = found(cwd);
  if (!items.length) return undefined;
  const from = trusted && project ? project : empty;
  if (path.resolve(from) === path.resolve(cwd)) return undefined;
  const own = new Set((from === project ? found(project) : []).map(({ whole }) => whole));
  return items.every(({ whole }) => own.has(whole)) ? undefined : { root: from, ...carefulRules(cwd) };
}
