import fs from "node:fs/promises";
import path from "node:path";
import type { ContentHit } from "@capsule/shared";
import { projectFiles } from "./file-index.js";
import { readBoundedFile } from "./bounded-read.js";

const BINARY = /\.(png|jpe?g|gif|webp|ico|pdf|zip|gz|woff2?|ttf|mp4|mov|dylib|so|o)$/i;
const MAX_FILE_BYTES = 400_000;

/** Async, ignore-aware search. Only four files are read at once. */
export async function searchContents(projectRoot: string | undefined, query: string, limit = 60): Promise<ContentHit[]> {
  const needle = query.trim().toLowerCase();
  if (!projectRoot || !needle || limit <= 0) return [];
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
      for (let index = 0; index < lines.length && matches.length < 3; index += 1) {
        const line = lines[index]!;
        const match = line.toLowerCase().indexOf(needle);
        if (match >= 0) {
          // Keep the match near the front even when the dialog clips the preview.
          const start = Math.max(0, match - Math.min(24, Math.max(0, 159 - needle.length)));
          const preview = line.slice(start, start + (start ? 159 : 160)).trim();
          matches.push({ path: relative, line: index + 1, text: start ? `…${preview}` : preview });
        }
      }
      return matches;
    } catch { return []; } // Files may be renamed while the agent works.
  };
  for (let offset = 0; offset < files.length && hits.length < limit; offset += 4) {
    hits.push(...(await Promise.all(files.slice(offset, offset + 4).map(scan))).flat());
  }
  return hits.slice(0, limit);
}
