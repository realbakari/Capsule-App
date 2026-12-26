import { constants } from "node:fs";
import { open } from "node:fs/promises";
import { pipeline } from "node:stream";
import zlib from "node:zlib";

/** How Codex names a session it has compressed. */
export const COMPRESSED = ".jsonl.zst";
const MAX_LINE_BYTES = 8 * 1024 * 1024;

/**
 * A session file a line at a time. Read whole, a long one freezes the window
 * while it is parsed, and one past V8's limit on string length cannot be read
 * at all. A line over the budget comes back as undefined, so the reader can
 * count it without losing the lines after it.
 */
export async function* historyLines(file: string): AsyncGenerator<string | undefined> {
  const compressed = file.endsWith(COMPRESSED);
  // Node gained zstd in 22.15; the app's runtime has it, an older development one may not.
  if (compressed && !zlib.createZstdDecompress) throw new Error("This build cannot read compressed sessions.");
  const handle = await open(file, constants.O_RDONLY | constants.O_NONBLOCK);
  try {
    if (!(await handle.stat()).isFile()) throw new Error("Not a regular file.");
    const source = handle.createReadStream({ autoClose: false });
    // An error on either side reaches the loop below; the callback only keeps it from being raised twice.
    const stream: AsyncIterable<Buffer> = compressed ? pipeline(source, zlib.createZstdDecompress(), () => undefined) : source;
    let pending: Buffer[] = [];
    let held = 0;
    let passing = false;
    for await (const chunk of stream) {
      let start = 0;
      let end: number;
      while ((end = chunk.indexOf(10, start)) !== -1) {
        const piece = chunk.subarray(start, end);
        start = end + 1;
        if (passing || held + piece.length > MAX_LINE_BYTES) yield undefined;
        else yield (held ? Buffer.concat([...pending, piece]) : piece).toString("utf8");
        pending = [];
        held = 0;
        passing = false;
      }
      const rest = chunk.subarray(start);
      if (passing || !rest.length) continue;
      if (held + rest.length > MAX_LINE_BYTES) { passing = true; pending = []; held = 0; continue; }
      pending.push(rest);
      held += rest.length;
    }
    if (passing) yield undefined;
    else if (held) yield Buffer.concat(pending).toString("utf8");
  } finally {
    await handle.close().catch(() => undefined);
  }
}
