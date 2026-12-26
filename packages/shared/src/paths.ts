/** POSIX containment after resolving `.` and `..`; a relative path is read against the folder. */
export function isInsideFolder(candidate: string, folder: string): boolean {
  if (!folder.startsWith("/")) return false;
  const root = normalizePath(folder);
  const target = normalizePath(candidate.startsWith("/") ? candidate : `${root}/${candidate}`);
  return target === root || target.startsWith(root === "/" ? "/" : `${root}/`);
}

export function normalizePath(value: string): string {
  const parts: string[] = [];
  for (const part of value.split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") parts.pop();
    else parts.push(part);
  }
  return `/${parts.join("/")}`;
}
