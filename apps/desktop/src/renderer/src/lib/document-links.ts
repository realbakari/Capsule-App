import { owningRoot, toWorkspaceRelative } from "./paths";

/*
 * Where a path written in a Markdown file leads. A reply's paths start at the
 * conversation's folder; a document's start beside the document, and one with
 * a leading slash starts at the project, as code hosts read it.
 */
export function documentTarget(path: string, document: string, root: string): string {
  // A heading is not part of the name. `notes#1.md` is a name.
  const wanted = path.replace(/^(.*\.[a-z\d]+)#[^/\\]*$/i, "$1").replaceAll("\\", "/");
  const base = root.replaceAll("\\", "/").replace(/\/+$/, "");
  if (owningRoot(wanted, [root]) || /^[a-z]:\//i.test(wanted)) return wanted;
  const parts = base.split("/");
  const folder = wanted.startsWith("/") ? [] : document.replaceAll("\\", "/").split("/").slice(0, -1);
  for (const part of [...folder, ...wanted.split("/")]) {
    if (part === "..") { if (parts.length > 1) parts.pop(); }
    else if (part && part !== ".") parts.push(part);
  }
  return parts.join("/");
}

/** The same path inside the project folder, or undefined when it leads out of it. */
export function documentFile(path: string, document: string, root: string): string | undefined {
  const target = documentTarget(path, document, root);
  return owningRoot(target, [root]) ? toWorkspaceRelative(target, root) : undefined;
}
