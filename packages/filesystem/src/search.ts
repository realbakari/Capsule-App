import fs from "node:fs/promises";
import path from "node:path";
import type { ContentHit, ContentSearchResult } from "@capsule/shared";
import { projectFiles } from "./file-index.js";
import { FileTooLargeError, readBoundedFile } from "./bounded-read.js";

const BINARY = /\.(png|jpe?g|gif|webp|ico|pdf|zip|gz|woff2?|ttf|mp4|mov|dylib|so|o)$/i;
const MAX_FILE_BYTES = 400_000;
/** Lines listed for one file, so a common word in one file does not hide the rest. */
const FILE_LIMIT = 3;

/** Async, ignore-aware search. Only four files are read at once. Says what it left out. */
export async function searchContents(projectRoot: string | undefined, query: string, { limit = 60, matchCase = false }: { limit?: number; matchCase?: boolean } = {}): Promise<ContentSearchResult> {
  const fold = (text: string) => matchCase ? text : text.toLowerCase();
  const needle = fold(query.trim());
  const more: Record<string, number> = {};
  let tooLarge = 0;
  if (!projectRoot || !needle || limit <= 0) return { hits: [], more, tooLarge, cut: false };
  const root = await fs.realpath(projectRoot);
  const files = await projectFiles(root);
  const hits: ContentHit[] = [];
  const scan = async (relative: string): Promise<ContentHit[]> => {
    if (BINARY.test(relative)) return [];
    try {
      const full = await fs.realpath(path.resolve(root, relative));
      const inside = path.relative(root, full);
      if (inside === ".." || inside.startsWith(`..${path.sep}`) || path.isAbsolute(inside)) return [];
      const text = (await readBoundedFile(full, MAX_FILE_BYTES, root)).toString("utf8");
      if (text.includes("\0")) return [];
      const matches: ContentHit[] = [];
      const lines = text.split("\n");
      let found = 0;
      for (let index = 0; index < lines.length; index += 1) {
        const line = lines[index]!;
        const match = fold(line).indexOf(needle);
        if (match >= 0 && ++found <= FILE_LIMIT) {
          // Keep the match near the front even when the dialog clips the preview.
          const start = Math.max(0, match - Math.min(24, Math.max(0, 159 - needle.length)));
          const preview = line.slice(start, start + (start ? 159 : 160)).trim();
          matches.push({ path: relative, line: index + 1, text: start ? `…${preview}` : preview });
        }
      }
      if (found > matches.length) more[relative] = found - matches.length;
      return matches;
    } catch (error) {
      if (error instanceof FileTooLargeError) tooLarge++;
      return []; // Files may be renamed while the agent works.
    }
  };
  let offset = 0;
  for (; offset < files.length && hits.length < limit; offset += 4) {
    hits.push(...(await Promise.all(files.slice(offset, offset + 4).map(scan))).flat());
  }
  return { hits: hits.slice(0, limit), more, tooLarge, cut: hits.length > limit || offset < files.length };
}
