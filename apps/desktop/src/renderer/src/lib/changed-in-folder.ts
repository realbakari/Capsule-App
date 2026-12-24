import type { GitStatus } from "@capsule/shared";

/** Changed files that still exist, named from the conversation's folder rather than the repository's root. */
export function filesInFolder(git: Pick<GitStatus, "files" | "prefix"> | undefined): string[] {
  const prefix = git?.prefix ?? "";
  return (git?.files ?? [])
    .filter((file) => !file.code.includes("D") && !file.path.endsWith("/") && file.path.startsWith(prefix))
    .map((file) => file.path.slice(prefix.length));
}

/** A dropped folder's path inside the project, ending in a slash; nothing for one outside it. */
export function relativeFolder(path: string, root: string | undefined): string | undefined {
  if (!root) return undefined;
  const clean = (value: string) => value.replaceAll("\\", "/").replace(/\/+$/, "");
  const [inside, base] = [clean(path), clean(root)];
  return inside.startsWith(`${base}/`) ? `${inside.slice(base.length + 1)}/` : undefined;
}
