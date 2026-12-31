import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";

import type { FileEntry, Skill } from "@capsule/shared";
import { parseSkillDoc } from "./github.js";

export interface GlobalSkillRoot {
  provider?: Skill["provider"];
  id: string;
  label: string;
  directory: string;
}

const MAX_SKILL_BYTES = 1_000_000;
const MAX_SCAN_DEPTH = 6;

function isWithin(root: string, target: string): boolean {
  const relative = path.relative(root, target);
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
}

/**
 * Resolve a path inside a discovered skill folder. Both the lexical path and
 * the real path are checked, so a symlink inside a skill cannot escape to an
 * unrelated part of the machine.
 */
export function resolveGlobalSkillFile(location: string, relative = "."): string {
  const root = fs.realpathSync(path.dirname(location));
  const lexical = path.resolve(root, relative);
  if (!isWithin(root, lexical)) throw new Error("Path is outside the skill folder");
  const resolved = fs.realpathSync(lexical);
  if (!isWithin(root, resolved)) throw new Error("Path is outside the skill folder");
  return resolved;
}

/** List one level of a discovered skill folder without following escapes. */
export function listGlobalSkillFiles(location: string, relative = "."): FileEntry[] {
  const root = fs.realpathSync(path.dirname(location));
  const directory = resolveGlobalSkillFile(location, relative);
  if (!fs.statSync(directory).isDirectory()) throw new Error("Skill path is not a folder");
  const prefix = relative === "." ? "" : relative.replaceAll("\\", "/").replace(/^\.\//, "");
  const files: FileEntry[] = [];
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    if (entry.name === ".DS_Store") continue;
    const child = path.join(directory, entry.name);
    try {
      const resolved = fs.realpathSync(child);
      if (!isWithin(root, resolved)) continue;
      const stat = fs.statSync(resolved);
      if (!stat.isDirectory() && !stat.isFile()) continue;
      files.push({
        name: entry.name,
        path: prefix ? `${prefix}/${entry.name}` : entry.name,
        type: stat.isDirectory() ? "directory" : "file",
      });
    } catch {
      // A broken or unreadable entry should not hide the rest of the folder.
    }
  }
  return files.sort((left, right) => {
    if (left.type !== right.type) return left.type === "directory" ? -1 : 1;
    return left.name.localeCompare(right.name);
  });
}

/**
 * Where a project keeps skills of its own.
 *
 * Claude Code reads `<cwd>/.claude/skills` alongside the user's, and a skill
 * checked into a repository is the one case where everybody working on it has
 * the same skill without installing anything. Capsule attaches a selected
 * document by identity, so equal names from different roots remain distinct.
 */
export function projectSkillRoots(workingDirectory: string | undefined): GlobalSkillRoot[] {
  if (!workingDirectory) return [];
  return [
    capsuleSkillRoot(path.join(workingDirectory, ".capsule"), "project"),
    {
      id: "project-claude",
      label: "This project",
      directory: path.join(workingDirectory, ".claude", "skills"),
    },
    {
      id: "project-agents",
      label: "This project",
      directory: path.join(workingDirectory, ".agents", "skills"),
    },
    {
      id: "project-opencode",
      label: "This project",
      directory: path.join(workingDirectory, ".opencode", "skills"),
    },
    { id: "project-cline", label: "This project", directory: path.join(workingDirectory, ".cline", "skills") },
  ];
}

// Only image files within the install. Render SVG as an image, never as HTML.
function localLogo(directory: string, name: unknown): string | undefined {
  if (typeof name !== "string" || !/^(?:\.\/)?(?:assets\/)?logo\.(png|svg)$/i.test(name)) return;
  try {
    const file = resolveGlobalSkillFile(path.join(directory, "plugin.json"), name);
    const stat = fs.statSync(file);
    if (!stat.isFile() || stat.size > 65536) return;
    const bytes = fs.readFileSync(file);
    const png = name.toLowerCase().endsWith(".png");
    if (png ? !bytes.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex"))
      : !/<svg\b/i.test(bytes.toString("utf8", 0, 512))) return;
    return `data:image/${png ? "png" : "svg+xml"};base64,${bytes.toString("base64")}`;
  } catch { return; }
}

function pluginProvider(directory: string): Skill["provider"] {
  try {
    const file = path.join(directory, "plugin.json");
    const stat = fs.lstatSync(file);
    if (!stat.isFile() || stat.size > 65536) return;
    const manifest = JSON.parse(fs.readFileSync(file, "utf8"));
    const name = manifest.displayName;
    if (typeof name !== "string" || !name.trim() || name.length > 100) return;
    return { name: name.trim(), logo: localLogo(directory, manifest.logo) };
  } catch { return; }
}

/** The skills in a `.capsule` folder. No agent looks there by itself, so Capsule tells them. */
export function capsuleSkillRoot(directory: string, scope: "personal" | "project"): GlobalSkillRoot {
  return { id: `${scope}-capsule`, label: scope === "project" ? "This project" : "Capsule · personal", directory: path.join(directory, "skills") };
}

/** Roots used by the shared skills CLI and the supported coding agents. */
export function defaultGlobalSkillRoots(
  home = os.homedir(),
  environment: NodeJS.ProcessEnv = process.env,
): GlobalSkillRoot[] {
  const config = path.join(home, ".gemini", "config");
  const local = path.join(home, ".gemini", "antigravity");
  const cli = path.join(home, ".gemini", "antigravity-cli");
  // The app and the CLI each keep a copy of the same built-in skills. One is enough.
  const builtin = path.join([cli, local].find((folder) => fs.existsSync(path.join(folder, "builtin", "skills"))) ?? local, "builtin");
  const plugins = path.join(config, "plugins");
  const pluginRoots: GlobalSkillRoot[] = [];
  try {
    for (const entry of fs.readdirSync(plugins, { withFileTypes: true })) {
      if (!entry.isDirectory() || entry.name.startsWith(".")) continue;
      pluginRoots.push({
        provider: pluginProvider(path.join(plugins, entry.name)),
        id: `gemini-plugin-${encodeURIComponent(entry.name)}`,
        label: `Antigravity · ${entry.name}`,
        directory: path.join(plugins, entry.name, "skills"),
      });
    }
  } catch {
    // Optional plugin directory.
  }
  const claudeConfig = environment.CLAUDE_CONFIG_DIR?.trim();
  const claudeRoot = claudeConfig
    ? path.resolve(claudeConfig.replace(/^~(?=$|[\\/])/, home))
    : path.join(home, ".claude");
  return [
    { id: "agents", label: "Agent Skills", directory: path.join(home, ".agents", "skills") },
    { id: "codex", label: "Codex", directory: path.join(home, ".codex", "skills") },
    { id: "claude", label: "Claude Code", directory: path.join(claudeRoot, "skills") },
    {
      id: "opencode",
      label: "OpenCode",
      directory: path.join(home, ".config", "opencode", "skills"),
    },
    { id: "cline", label: "Cline", directory: path.join(home, ".cline", "skills") },
    { id: "agy-user", label: "Antigravity", directory: path.join(local, "global_skills") },
    { id: "agy-cli", label: "Antigravity", directory: path.join(cli, "skills") },
    { id: "gemini", label: "Gemini", directory: path.join(home, ".gemini", "skills") },
    { id: "agy-config", label: "Antigravity · personal", directory: path.join(config, "skills") },
    { id: "agy-builtin", label: "Antigravity · built-in", directory: path.join(builtin, "skills") },
    { id: "agy-contrib", label: "Antigravity · contributed", directory: path.join(builtin, "contrib", "skills") },
    ...pluginRoots,
  ];
}

/**
 * Whether a person can invoke this skill at all. A skill marked otherwise is
 * for the agent to reach on its own, and listing it in the picker offers
 * something that will come back as an unknown command.
 *
 * These files are written in YAML 1.1, where `no`, `off` and `0` all mean
 * false. Reading only `false` would offer a skill the agent itself refuses to
 * run.
 */
export function isUserInvocable(markdown: string): boolean {
  const is = (key: string, ...values: string[]) => values.includes(frontmatterValue(markdown, key)?.toLowerCase() ?? "");
  // Claude Code and Antigravity each have their own name for it.
  return !is("user-invocable", "false", "no", "off", "0") && !is("disable-slash-command", "true", "yes", "on", "1");
}

function frontmatterValue(markdown: string, key: string): string | undefined {
  const block = /^---\r?\n([\s\S]*?)\r?\n---/.exec(markdown)?.[1];
  if (!block) return undefined;
  const match = new RegExp(`^${key}:\\s*(.+)$`, "m").exec(block);
  if (!match?.[1]) return undefined;
  const value = match[1].trim();
  // Text after a space and # is a comment, unless it is inside the quotes.
  const quoted = /^(['"])([\s\S]*?)\1(?:\s+#.*)?$/.exec(value);
  return (quoted?.[2] ?? value.replace(/(?:^|\s+)#.*$/, "")).trim() || undefined;
}

function globalSkillId(root: GlobalSkillRoot, relativeDirectory: string): string {
  const suffix = relativeDirectory
    .replaceAll("\\", "/")
    .replace(/[^a-zA-Z0-9._/-]+/g, "-")
    .replaceAll("/", ":");
  // Project paths are part of a document's identity. Reusing a relative name
  // after switching worktrees must not silently attach another SKILL.md.
  const projectScope = root.id.startsWith("project-")
    ? `:${createHash("sha256").update(fs.realpathSync(root.directory)).digest("hex").slice(0, 16)}`
    : "";
  return `global:${root.id}${projectScope}:${suffix}`;
}

/**
 * Discover installed skills without importing an agent's runtime. The scan is
 * best-effort and read-only: unreadable folders and invalid documents are
 * skipped, and symlinked installs are deduplicated by their canonical path.
 */
export function discoverGlobalSkills(
  roots: GlobalSkillRoot[] = defaultGlobalSkillRoots(),
): Skill[] {
  const found: Skill[] = [];
  const seenDocuments = new Set<string>();

  const walk = (root: GlobalSkillRoot, directory: string, depth: number): void => {
    if (depth > MAX_SCAN_DEPTH) return;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(directory, { withFileTypes: true });
    } catch {
      return;
    }

    const document = entries.find(
      (entry) => (entry.isFile() || entry.isSymbolicLink()) && entry.name === "SKILL.md",
    );
    if (document) {
      const location = path.join(directory, document.name);
      let canonical = location;
      let content: string;
      try {
        canonical = fs.realpathSync(location);
        if (seenDocuments.has(canonical)) return;
        const stat = fs.statSync(canonical);
        if (!stat.isFile() || stat.size > MAX_SKILL_BYTES) return;
        content = fs.readFileSync(canonical, "utf8");
      } catch {
        return;
      }
      seenDocuments.add(canonical);
      // A skill only the agent may reach is not a skill anyone can pick.
      if (!isUserInvocable(content)) return;
      const relativeDirectory = path.relative(root.directory, directory) || path.basename(directory);
      const fallbackName = path.basename(directory);
      const logo = root.id === "agy-builtin" ? localLogo(directory, "logo.svg") : undefined;
      found.push({
        provider: root.provider ?? (logo ? { name: fallbackName, logo } : undefined),
        id: globalSkillId(root, relativeDirectory),
        name: frontmatterValue(content, "name") ?? fallbackName,
        description: parseSkillDoc(content).description ?? "",
        source: root.label,
        status: "installed",
        requirements: [],
        permissions: { filesystem: "approval" },
        content,
        tags: ["global", root.id],
        location,
        managedExternally: true,
      });
      // Some plugin roots are themselves a skill and also contain subskills.
      if (depth !== 0 || !root.id.startsWith("gemini-plugin-")) return;
    }

    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      if (!(entry.isDirectory() || entry.isSymbolicLink())) continue;
      walk(root, path.join(directory, entry.name), depth + 1);
    }
  };

  for (const root of roots) walk(root, root.directory, 0);
  return found.sort((a, b) => a.name.localeCompare(b.name) || a.source.localeCompare(b.source));
}
