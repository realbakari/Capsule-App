const isRemote = (value: string) => /^[a-z][a-z0-9+.-]*:\/\//iu.test(value) || /^[^\s@]+@[^\s:]+:.+/u.test(value);

/** What a pasted clone command names. An option, a folder or a second command after it means more than an address, so it is refused. */
function commandAddress(value: string): string | undefined {
  const command = /^(git\s+clone|gh\s+repo\s+clone)\s+(["']?)([^\s"'`$;&|<>()\\]+)\2$/u.exec(value);
  const address = command?.[3];
  if (!command || !address || address.startsWith("-")) return undefined;
  // Git reads `owner/repo` as a folder on this computer; only gh means GitHub by it.
  return isRemote(address) || command[1]!.startsWith("gh") ? address : undefined;
}

/**
 * What someone means when they name a repository. Git reads `owner/repo` as a
 * local path, so that shorthand is expanded to a GitHub URL. A whole
 * `git clone` or `gh repo clone` command stands for the address in it.
 */
export function normalizeCloneUrl(input: string): string | undefined {
  const typed = input.trim();
  const value = /^(git|gh)\s/u.test(typed) ? commandAddress(typed) : typed;
  if (!value) return undefined;
  if (isRemote(value)) return value;
  const shorthand = /^(?:github\.com\/|gh:)?([\w.-]+)\/([\w.-]+?)(?:\.git)?$/u.exec(value);
  if (!shorthand) return undefined;
  return `https://github.com/${shorthand[1]}/${shorthand[2]}.git`;
}

/** The address as it was typed, without a clone command around it. */
export function cloneAddress(input: string): string | undefined {
  return normalizeCloneUrl(input) && (commandAddress(input.trim()) ?? input.trim());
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
