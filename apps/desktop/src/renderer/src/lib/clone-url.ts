const isRemote = (value: string) => /^[a-z][a-z0-9+.-]*:\/\//iu.test(value) || /^[^\s@]+@[^\s:]+:.+/u.test(value);

/** GitHub's own pages, where a repository's owner would stand. */
const GITHUB_PAGES = new Set(["about", "account", "apps", "codespaces", "collections", "contact", "customer-stories", "dashboard", "enterprise", "events", "explore", "features", "issues", "login", "marketplace", "new", "notifications", "organizations", "orgs", "pulls", "resources", "search", "settings", "solutions", "sponsors", "stars", "topics", "trending", "users"]);

/**
 * The repository a web address is in. On GitHub what follows `owner/repo` is a
 * page of it. Another host's path is left whole, since its groups can nest.
 */
function withoutPage(value: string): string | undefined {
  const web = /^(https?:\/\/)?((?:[^\s/@]+@)?([^\s/?#]+))([^\s?#]*)/iu.exec(value);
  const github = /^(?:www\.)?github\.com$/iu.test(web?.[3] ?? "");
  if (!web || !(web[1] || github)) return value;
  if (!github) return web[0];
  const [owner, name] = web[4]!.split("/").filter(Boolean);
  return owner && name && !GITHUB_PAGES.has(owner.toLowerCase()) ? `${web[1] ?? ""}${web[2]}/${owner}/${name}` : undefined;
}

/** What a pasted clone command names. An option, a folder or a second command after it means more than an address, so it is refused. */
function commandAddress(value: string): string | undefined {
  const command = /^(git\s+clone|gh\s+repo\s+clone)\s+(["']?)([^\s"'`$;&|<>()\\]+)\2$/u.exec(value);
  const address = command?.[3];
  if (!command || !address || address.startsWith("-")) return undefined;
  // Git reads `owner/repo` as a folder on this computer; only gh means GitHub by it.
  return isRemote(address) || command[1]!.startsWith("gh") ? address : undefined;
}

/** The address as it was typed, without a clone command around it or a page after it. */
function typedAddress(input: string): string | undefined {
  const typed = input.trim();
  const value = /^(git|gh)\s/u.test(typed) ? commandAddress(typed) : typed;
  return value && withoutPage(value);
}

/**
 * What someone means when they name a repository. Git reads `owner/repo` as a
 * local path, so that shorthand is expanded to a GitHub URL. A whole
 * `git clone` or `gh repo clone` command stands for the address in it, and a
 * page on GitHub for its repository.
 */
export function normalizeCloneUrl(input: string): string | undefined {
  const value = typedAddress(input);
  if (!value) return undefined;
  if (isRemote(value)) return value;
  const shorthand = /^(?:(?:www\.)?github\.com\/|gh:)?([\w.-]+)\/([\w.-]+?)(?:\.git)?$/iu.exec(value);
  if (!shorthand || GITHUB_PAGES.has(shorthand[1]!.toLowerCase())) return undefined;
  return `https://github.com/${shorthand[1]}/${shorthand[2]}.git`;
}

/** The same address, short as it was typed. */
export function cloneAddress(input: string): string | undefined {
  return normalizeCloneUrl(input) && typedAddress(input);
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
