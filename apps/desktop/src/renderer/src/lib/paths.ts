/*
 * Path display helpers.
 *
 * Absolute paths are the least useful thing to put in a narrow column: every
 * project on a machine shares the same prefix, so a mid-string truncation
 * ("/Users/realbak…") throws away the basename — the only part that identifies
 * the project — and keeps the part that never varies.
 */

function normalizeSeparators(path: string): string {
  return path.replaceAll("\\", "/");
}

function canonicalizeWindowsDrivePath(path: string): string {
  return /^\/[A-Za-z]:\//.test(path) ? path.slice(1) : path;
}

function trimTrailingSeparators(path: string): string {
  return path.replace(/[\\/]+$/, "");
}

function basenameOf(path: string): string {
  const index = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"));
  return index >= 0 ? path.slice(index + 1) : path;
}

function stripRelativePrefixes(path: string): string {
  return path.replace(/^\.\/+/, "").replace(/^\/+/, "");
}

/**
 * Splits a trailing `:line` or `:line:column` off a path. A Windows drive
 * letter also contains a colon, so only digit runs at the very end count.
 */
export function splitPathAndPosition(value: string): {
  path: string;
  line?: string;
  column?: string;
} {
  const match = /^(.*?):(\d+)(?::(\d+))?$/.exec(value);
  if (!match) return { path: value };
  // Groups 1 and 2 always participate when the pattern matches; the index
  // signature is still optional under noUncheckedIndexedAccess.
  const path = match[1] ?? value;
  const line = match[2];
  const column = match[3];
  if (!line) return { path };
  return column ? { path, line, column } : { path, line };
}

/**
 * Renders a project root for display, abbreviating the user's home directory
 * to `~`. Unlike a file path there is no workspace to be relative to, so the
 * goal is to keep the whole path readable rather than reduce it to a basename.
 *
 * `home` must be the real home directory (window.capsule.homeDir). Guessing it
 * from a `/Users/<name>/` shape would render *another* account's directory as
 * `~`, which is worse than not abbreviating at all.
 */
export function formatProjectRoot(
  path: string | undefined,
  options: { home?: string; fallback?: string } = {},
): string {
  const fallback = options.fallback ?? "not set";
  if (!path?.trim()) return fallback;
  const normalized = trimTrailingSeparators(normalizeSeparators(path.trim()));
  if (!normalized) return fallback;

  const home = options.home?.trim()
    ? trimTrailingSeparators(normalizeSeparators(options.home.trim()))
    : undefined;
  if (!home) return normalized;
  if (normalized === home) return "~";
  // The separator keeps `/Users/me-backup` from matching `/Users/me`.
  return normalized.startsWith(`${home}/`) ? `~${normalized.slice(home.length)}` : normalized;
}

/** The project's own folder name — what a person actually calls the project. */
export function projectFolderName(path: string | undefined): string | undefined {
  if (!path?.trim()) return undefined;
  return basenameOf(trimTrailingSeparators(normalizeSeparators(path.trim()))) || undefined;
}

/**
 * The folder among `roots` that holds an absolute `path`, deepest first.
 * Undefined for a relative path, which its caller resolves against the
 * conversation's own folder; null for an absolute path outside all of them.
 */
export function owningRoot(pathWithPosition: string, roots: readonly string[]): string | undefined | null {
  const path = canonicalizeWindowsDrivePath(normalizeSeparators(splitPathAndPosition(pathWithPosition).path.trim()));
  if (!/^(?:[A-Za-z]:)?\//.test(path)) return undefined;
  const lower = path.toLowerCase();
  const owner = [...roots]
    .map((root) => ({ root, norm: canonicalizeWindowsDrivePath(normalizeSeparators(trimTrailingSeparators(root))).toLowerCase() }))
    .filter(({ norm }) => lower === norm || lower.startsWith(`${norm}/`))
    .sort((a, b) => b.norm.length - a.norm.length)[0];
  return owner ? owner.root : null;
}

/**
 * The path to hand the file reader, given whatever the transcript said.
 *
 * An agent writes paths several ways in the same conversation: absolute,
 * relative to the workspace, prefixed with the workspace's own folder name, or
 * with a `:line` suffix from a stack trace. The reader takes one shape — a
 * path relative to the root — so this is where the others become that.
 */
export function toWorkspaceRelative(
  pathWithPosition: string,
  workspaceRoot: string | undefined,
): string {
  const { path } = splitPathAndPosition(pathWithPosition);
  const normalized = canonicalizeWindowsDrivePath(normalizeSeparators(path.trim()));
  if (!workspaceRoot) return stripRelativePrefixes(normalized);

  const root = canonicalizeWindowsDrivePath(
    normalizeSeparators(trimTrailingSeparators(workspaceRoot)),
  );
  const lower = normalized.toLowerCase();
  const rootLower = root.toLowerCase();
  if (lower === rootLower) return ".";
  if (lower.startsWith(`${rootLower}/`)) return normalized.slice(root.length + 1);

  const relative = stripRelativePrefixes(normalized);
  const label = basenameOf(root);
  // "capsule/src/app.ts" inside a workspace called "capsule" means the file,
  // not a folder of the same name one level down.
  if (relative.toLowerCase().startsWith(`${label.toLowerCase()}/`)) {
    return relative.slice(label.length + 1);
  }
  return relative;
}

/** Whether two paths name one folder, whatever their separators, trailing slash or macOS /private prefix. */
export function sameFolder(left: string | undefined, right: string | undefined): boolean {
  if (!left?.trim() || !right?.trim()) return false;
  const normal = (value: string) => {
    const path = canonicalizeWindowsDrivePath(normalizeSeparators(value.trim())).replace(/\/+$/, "").replace(/^\/private(?=\/)/, "");
    return /^[A-Za-z]:/.test(path) ? path.toLowerCase() : path;
  };
  return normal(left) === normal(right);
}

/** The project that already works in `folder`, so opening it twice does not make a second one. */
export function projectForFolder<T extends { workingDirectory?: string }>(projects: readonly T[], folder: string): T | undefined {
  return projects.find((project) => sameFolder(project.workingDirectory, folder));
}
