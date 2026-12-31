import path from "node:path";
import type { PendingTrustItem } from "@capsule/shared";
import { filesBelow, list, record, strings, within, type Found } from "./agent-files.js";
import { readJsonc } from "./jsonc.js";

/*
 * Antigravity starts programs that a repository names: servers, hooks, and
 * sidecars, its word for scripts that stay running. In a terminal it asks before
 * it trusts a folder. Started by an app it does not, so Capsule does.
 *
 * Claude can be pointed at another folder for its settings and Antigravity
 * cannot, so it does not start at all while something here waits.
 */

const FOLDERS = [".agents", ".agent", "_agents", "_agent"];
/** Files that name what runs, by their place in one of those folders. The two lists can point at any other folder. */
const TOP = ["hooks.json", "mcp_config.json", "plugins.json", "sidecars.json"];
const PLUGIN = /^[^\\/]+[\\/](?:(?:hooks|mcp_config|mcp|sidecars)|sidecars[\\/][^\\/]+[\\/]sidecar)\.json$/iu;
const SIDECAR = /^[^\\/]+[\\/]sidecar\.json$/iu;

function programs(file: string): Found[] {
  const item = (kind: PendingTrustItem["kind"], detail: string, whole: unknown): Found => ({ item: { kind, detail: detail.slice(0, 300), path: file, agent: "antigravity" }, whole: JSON.stringify([kind, detail, whole]) });
  const content = readJsonc(file);
  if (content.state === "missing") return [];
  // Compared by where it is, so a branch's copy never counts as the same.
  if (content.state !== "ok") return [item("antigravity-setting", "Capsule could not read this file.", file)];
  const value = record(content.value);
  const line = (program: unknown) => {
    const { command, args, url, serverUrl } = record(program);
    return [command ?? url ?? serverUrl, ...strings(args)].filter(Boolean).join(" ");
  };
  if (/mcp(?:_config)?\.json$/iu.test(file)) return Object.entries(record(value.mcpServers)).map(([name, server]) => item("mcp-server", `${name}: ${line(server)}`, server));
  if (/hooks\.json$/iu.test(file)) {
    const hooks = Object.values(value).flatMap((hook) => Object.entries(record(hook)).flatMap(([event, groups]) => list(groups).flatMap((group) =>
      // Events about a tool wrap their commands in a group with a matcher, and the others list them.
      (record(group).hooks ? list(record(group).hooks) : [group]).map((handler) => item("hook", `${event}: ${line(handler)}`, [record(group).matcher, handler])))));
    // Written in a way not known here, it may still run something.
    if (hooks.length || !Object.keys(value).length) return hooks;
  }
  return [item("antigravity-setting", line(value) || JSON.stringify(value), value)];
}

function found(folder: string): Found[] {
  return within(folder).flatMap((at) => FOLDERS.flatMap((name) => {
    const own = path.join(at, name);
    const below = (part: string, wanted: RegExp): Found[] => {
      const parent = path.join(own, part);
      try {
        const files = filesBelow(parent, wanted);
        return files ? files.flatMap((file) => programs(path.join(parent, file)))
          : [{ item: { kind: "antigravity-setting", detail: "This folder has too many files to check.", path: parent, agent: "antigravity" }, whole: parent }];
      } catch (error) {
        if (["ENOENT", "ENOTDIR"].includes((error as NodeJS.ErrnoException).code ?? "")) return [];
        return [{ item: { kind: "antigravity-setting", detail: "Capsule could not read this folder.", path: parent, agent: "antigravity" }, whole: parent }];
      }
    };
    return [...TOP.flatMap((file) => programs(path.join(own, file))), ...below("plugins", PLUGIN), ...below("sidecars", SIDECAR)];
  }));
}

/** Everything Antigravity would start because a folder's own files name it. */
export function antigravityProjectItems(folder: string): PendingTrustItem[] {
  return found(folder).map(({ item }) => item);
}

/** What still needs a yes before Antigravity works in `cwd`: all of it until the project is trusted, and then only what a worktree's branch has and the project does not. */
export function antigravityHeld({ cwd, project, trusted }: { cwd: string; project: string; trusted: boolean }): PendingTrustItem[] {
  const allowed = new Set((trusted ? found(project) : []).map(({ whole }) => whole));
  return found(cwd).filter(({ whole }) => !allowed.has(whole)).map(({ item }) => item);
}
