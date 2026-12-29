import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { execFile } from "node:child_process";
import { tmpdir } from "node:os";
import path from "node:path";
import { parseUnifiedDiff } from "@capsule/shared";
import { readBoundedFile } from "./bounded-read.js";
import { CANONICAL_PATCH_FLAGS } from "./git-output.js";
import { git } from "./git-process.js";

/*
 * Git calls a UTF-16 file binary, because half of its bytes are zero. Review
 * reads such a file itself and adds the lines Git would have shown after
 * Git's own "Binary files differ". The two together mean "converted": the
 * lines are for reading, and no part of them can be applied to the file.
 */

/** Each side of a file, and how many binary files one diff looks into. */
const SIDE_BYTES = 1_000_000;
const FILE_LIMIT = 50;

/** The text of a UTF-16 file with a byte order mark, or undefined. */
export function decodeUtf16(bytes: Buffer): string | undefined {
  const little = bytes[0] === 0xff && bytes[1] === 0xfe;
  if ((!little && !(bytes[0] === 0xfe && bytes[1] === 0xff)) || bytes.length % 2) return undefined;
  const text = (little ? bytes : Buffer.from(bytes).swap16()).toString("utf16le", 2);
  // Also how a UTF-32 file reads here.
  return text.includes("\0") ? undefined : text;
}

interface Section { text: string; before: string; after: string; path: string }

/** Every blob that is here and small enough, read by one process. */
async function readBlobs(cwd: string, ids: string[]): Promise<Map<string, Buffer>> {
  const blobs = new Map<string, Buffer>();
  const sizes = await git(cwd, ["cat-file", "--batch-check=%(objectname) %(objecttype) %(objectsize)"], process.env, 10_000, ids.map((id) => `${id}\n`).join(""));
  const wanted = sizes.stdout.split("\n").flatMap((line, index) => {
    const [, type, size] = line.split(" ");
    return type === "blob" && Number(size) <= SIDE_BYTES ? [ids[index]!] : [];
  });
  if (!wanted.length) return blobs;
  const out = await new Promise<Buffer>((resolve, reject) => {
    const child = execFile("git", ["cat-file", "--batch=%(objectsize)"], { cwd, encoding: "buffer", timeout: 10_000, maxBuffer: wanted.length * (SIDE_BYTES + 100) }, (error, stdout) => error ? reject(error) : resolve(stdout));
    child.stdin?.on("error", () => undefined);
    child.stdin?.end(wanted.map((id) => `${id}\n`).join(""));
  });
  let at = 0;
  for (const id of wanted) {
    const start = out.indexOf("\n", at) + 1;
    const end = start + Number(out.toString("latin1", at, start - 1));
    blobs.set(id, out.subarray(start, end));
    at = end + 1;
  }
  return blobs;
}

/** `patch` with the lines of its UTF-16 files added. Anything that cannot be read stays as Git gave it. */
export async function withUtf16Text(root: string, patch: string, ignoreWhitespace = false): Promise<string> {
  if (!/\nBinary files .+ differ(?:\n|$)/.test(patch)) return patch;
  const parts = patch.split(/(?<=\n)(?=diff --git )/);
  const sections = new Map<number, Section>();
  parts.forEach((text, index) => {
    const ids = /\nindex ([0-9a-f]+)\.\.([0-9a-f]+)/.exec(text);
    if (sections.size >= FILE_LIMIT || !ids || text.includes("\n@@ ") || !/\nBinary files .+ differ\n?$/.test(text)) return;
    sections.set(index, { text, before: ids[1]!, after: ids[2]!, path: parseUnifiedDiff(text)[0]?.path ?? "" });
  });
  if (!sections.size) return patch;
  const none = /^0+$/;
  const blobs = await readBlobs(root, [...new Set([...sections.values()].flatMap(({ before, after }) => [before, after]))].filter((id) => !none.test(id))).catch(() => undefined);
  if (!blobs) return patch;
  const folder = await mkdtemp(path.join(tmpdir(), "capsule-utf16-diff-"));
  try {
    for (const [index, { text, before, after, path: name }] of sections) {
      // A change that is not in the index yet has no blob, only its file.
      const bytes = [blobs.get(before), blobs.get(after) ?? (none.test(after) || !name ? undefined : await readBoundedFile(path.join(root, name), SIDE_BYTES, root).catch(() => undefined))];
      const sides = bytes.map((side, at) => side ? decodeUtf16(side) ?? (side.includes(0) ? undefined : side.toString("utf8")) : none.test(at ? after : before) ? "" : undefined);
      if (sides.includes(undefined) || !bytes.some((side) => side && decodeUtf16(side) !== undefined)) continue;
      await Promise.all(["a", "b"].map((side, at) => writeFile(path.join(folder, side), sides[at]!)));
      const lines = (await git(folder, ["diff", "--no-index", "--text", "--no-ext-diff", "--no-textconv", ...CANONICAL_PATCH_FLAGS, ...(ignoreWhitespace ? ["-w"] : []), "--", "a", "b"], process.env, 10_000)).stdout;
      const hunks = lines.indexOf("\n@@ ");
      if (hunks >= 0) parts[index] = `${text.replace(/\n?$/, "\n")}${lines.slice(hunks + 1)}`;
    }
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
  return parts.join("");
}
