import fs from "node:fs/promises";
import path from "node:path";
import vm from "node:vm";
import type { ContentHit, ContentSearchOptions, ContentSearchResult } from "@capsule/shared";
import { isPathContained } from "./contained-path.js";
import { projectFiles } from "./file-index.js";
import { FileTooLargeError, readBoundedFile } from "./bounded-read.js";

const BINARY = /\.(png|jpe?g|gif|webp|ico|pdf|zip|gz|woff2?|ttf|mp4|mov|dylib|so|o)$/i;
const MAX_FILE_BYTES = 400_000;
/** Lines listed for one file, so a common word in one file does not hide the rest. */
const FILE_LIMIT = 3;
/** Lines listed for a file whose every match was asked for. */
const WHOLE_FILE_LIMIT = 1_000;
/** A pattern can take longer than anyone will wait on one unlucky line. It runs on the app's own thread, so it is stopped. */
const PATTERN_MS = 250;

interface Place { line: number; at: number; length: number }
/** Every matching line of a text, at its first match. */
type Finder = (text: string) => Place[];

class PatternError extends Error {}

const LETTER = "[\\p{L}\\p{N}_]";

function plainFinder(query: string, matchCase: boolean): Finder {
  const fold = (text: string) => matchCase ? text : text.toLowerCase();
  const needle = fold(query.trim());
  return (text) => text.split("\n").flatMap((line, index) => { const at = fold(line).indexOf(needle); return at < 0 ? [] : [{ line: index, at, length: needle.length }]; });
}

function patternFinder(source: string, matchCase: boolean, wholeWord: boolean): Finder {
  const whole = wholeWord ? `(?<!${LETTER})(?:${source})(?!${LETTER})` : source;
  const flags = matchCase ? "u" : "iu";
  try { new RegExp(whole, flags); }
  catch (error) { throw new PatternError(`That pattern can’t be read: ${(error instanceof Error ? error.message : String(error)).replace(/^Invalid regular expression: /, "")}.`); }
  // A context of its own only for its time limit. It is handed text and gives back text.
  const context = vm.createContext({ text: "" });
  const script = new vm.Script(`(() => {
    const pattern = new RegExp(${JSON.stringify(whole)}, ${JSON.stringify(flags)}), found = [];
    text.split("\\n").forEach((line, index) => { const match = pattern.exec(line); if (match && match[0]) found.push([index, match.index, match[0].length]); });
    return JSON.stringify(found);
  })()`);
  return (text) => {
    context.text = text;
    try { return (JSON.parse(String(script.runInContext(context, { timeout: PATTERN_MS }))) as Array<[number, number, number]>).map(([line, at, length]) => ({ line, at, length })); }
    catch { throw new PatternError("That pattern takes too long to match. Make it simpler."); }
  };
}

/** The line around its match: kept near the front, because the dialog clips the end. */
function preview(line: string, { at, length }: Place): Pick<ContentHit, "text" | "match"> {
  const start = Math.max(0, at - Math.min(24, Math.max(0, 159 - length)));
  const piece = line.slice(start, start + (start ? 159 : 160));
  const text = `${start ? "…" : ""}${piece.trim()}`;
  const offset = at - start - (piece.length - piece.trimStart().length) + (start ? 1 : 0);
  return { text, match: { start: Math.max(0, offset), length: Math.min(length, Math.max(0, text.length - offset)) } };
}

/** Async, ignore-aware search. Only four files are read at once. Says what it left out. */
export async function searchContents(projectRoot: string | undefined, query: string, { limit = 60, matchCase = false, wholeWord = false, pattern = false, whole = [] }: ContentSearchOptions = {}): Promise<ContentSearchResult> {
  const more: Record<string, number> = {};
  let tooLarge = 0;
  if (!projectRoot || !query.trim() || limit <= 0) return { hits: [], more, tooLarge, cut: false };
  let find: Finder;
  try {
    find = pattern ? patternFinder(query, matchCase, wholeWord)
      : wholeWord ? patternFinder(query.trim().replace(/[.*+?^${}()|[\]\\/]/g, "\\$&"), matchCase, true) : plainFinder(query, matchCase);
  } catch (error) { return { hits: [], more, tooLarge, cut: false, problem: error instanceof Error ? error.message : String(error) }; }
  const root = await fs.realpath(projectRoot);
  const files = await projectFiles(root);
  const hits: ContentHit[] = [];
  const scan = async (relative: string): Promise<ContentHit[]> => {
    if (BINARY.test(relative)) return [];
    try {
      const full = await fs.realpath(path.resolve(root, relative));
      if (!isPathContained(root, full)) return [];
      const text = (await readBoundedFile(full, MAX_FILE_BYTES, root)).toString("utf8");
      if (text.includes("\0")) return [];
      const found = find(text);
      if (!found.length) return [];
      const lines = text.split("\n");
      const listed = found.slice(0, whole.includes(relative) ? WHOLE_FILE_LIMIT : FILE_LIMIT);
      if (found.length > listed.length) more[relative] = found.length - listed.length;
      return listed.map((place) => ({ path: relative, line: place.line + 1, ...preview(lines[place.line]!, place) }));
    } catch (error) {
      if (error instanceof PatternError) throw error;
      if (error instanceof FileTooLargeError) tooLarge++;
      return []; // Files may be renamed while the agent works.
    }
  };
  // A file listed in full counts for no more than the others, so asking for it does not push them out.
  let listed = 0, offset = 0, cut = false, problem: string | undefined;
  for (; offset < files.length && listed < limit; offset += 4) {
    let found: ContentHit[][];
    try { found = await Promise.all(files.slice(offset, offset + 4).map(scan)); }
    catch (error) { problem = error instanceof Error ? error.message : String(error); break; }
    for (const rows of found) {
      const room = limit - listed;
      const counts = Math.min(rows.length, FILE_LIMIT);
      if (counts > room) cut = true;
      hits.push(...(counts > room ? rows.slice(0, room) : rows));
      listed += Math.min(counts, room);
    }
  }
  return { hits, more, tooLarge, cut: cut || Boolean(problem) || offset < files.length, ...(problem ? { problem } : {}) };
}
