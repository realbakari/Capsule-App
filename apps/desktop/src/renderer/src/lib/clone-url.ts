/**
 * What someone means when they name a repository. Git reads `owner/repo` as a
 * local path, so that shorthand is expanded to a GitHub URL.
 */
export function normalizeCloneUrl(input: string): string | undefined {
  const value = input.trim();
  if (!value) return undefined;
  // Already a URL, or scp-style git@host:owner/repo.
  if (/^[a-z][a-z0-9+.-]*:\/\//iu.test(value) || /^[^\s@]+@[^\s:]+:.+/u.test(value)) return value;
  const shorthand = /^(?:github\.com\/|gh:)?([\w.-]+)\/([\w.-]+?)(?:\.git)?$/u.exec(value);
  if (!shorthand) return undefined;
  return `https://github.com/${shorthand[1]}/${shorthand[2]}.git`;
}

/** The folder name a clone URL would produce. */
export function cloneFolderName(url: string): string | undefined {
  const trimmed = url.trim().replace(/\/+$/u, "").replace(/\/+\.git$/u, "").replace(/\.git$/u, "");
  const last = trimmed.split(/[/:]/u).pop();
  return last && /[\w.-]/u.test(last) ? last : undefined;
}

/** The folder a clone will create, named the way the clone itself names it. */
export function cloneTargetName(url: string, name = ""): string | undefined {
  const folder = (name.trim() || cloneFolderName(url) || "").replace(/[^a-zA-Z0-9._-]+/gu, "-").replace(/^-+|-+$/gu, "").slice(0, 120);
  return folder || undefined;
}
