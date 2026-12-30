import type { GitChange } from "@capsule/shared";

/** Machine-read patches must not inherit terminal colors, custom prefixes or a prose form for submodules. */
export const CANONICAL_PATCH_FLAGS = ["--no-color", "--src-prefix=a/", "--dst-prefix=b/", "--submodule=short"];

/** The flags for the ways Review can ask for a patch. */
export const patchFlags = (options: { ignoreWhitespace?: boolean; whole?: boolean }): string[] =>
  [...CANONICAL_PATCH_FLAGS, ...(options.ignoreWhitespace ? ["-w"] : []), ...(options.whole ? ["--unified=1000000"] : [])];

/** Porcelain v1 -z: renamed destination first, then original name. */
export function parsePorcelain(text: string): GitChange[] {
  const fields = text.split("\0");
  const result: GitChange[] = [];
  for (let i = 0; i < fields.length; i++) {
    const record = fields[i]!;
    if (record.length < 4) continue;
    const status = record.slice(0, 2);
    // Both columns: the first is the index, so a staged change reads differently from an unstaged one.
    result.push({ path: record.slice(3), code: status });
    if (/[RC]/.test(status)) i++;
  }
  return result;
}

export function parseNumstat(text: string): Array<{ path: string; added?: number; removed?: number }> {
  const fields = text.split("\0");
  const result: Array<{ path: string; added?: number; removed?: number }> = [];
  for (let i = 0; i < fields.length; i++) {
    const match = /^(\d+|-)\t(\d+|-)\t([\s\S]*)$/.exec(fields[i]!);
    if (!match) continue;
    let name = match[3]!;
    if (!name) { i++; name = fields[++i] ?? ""; } // rename: old NUL new
    if (!name) continue;
    result.push({ path: name, ...(match[1] === "-" ? {} : { added: Number(match[1]), removed: Number(match[2]) }) });
  }
  return result;
}
