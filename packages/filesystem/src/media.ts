import fs from "node:fs";
import { open } from "node:fs/promises";
import { Readable } from "node:stream";
import { mediaMimeFromFilename } from "@capsule/shared";
import { resolveProjectPath, validateOpenedFile } from "./contained-path.js";

/** One stretch of a request, or nothing when it asks for what the file does not have. */
export function byteRange(header: string | null, size: number): { start: number; end: number } | "whole" | undefined {
  if (!header) return "whole";
  // Several ranges at once are answered with the whole file, which the standard allows.
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!match || (!match[1] && !match[2])) return "whole";
  const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
  const end = match[1] && match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
  return start <= end && start < size ? { start, end } : undefined;
}

/**
 * A project's PDF, sound or video, for the window to show. Read only, only those
 * kinds, and checked against the project folder each time it is asked for.
 */
export async function serveMediaFile(projectRoot: string, relative: string, request: Request): Promise<Response> {
  const type = mediaMimeFromFilename(relative);
  if (!type) return new Response(null, { status: 404 });
  if (request.method !== "GET" && request.method !== "HEAD") return new Response(null, { status: 405 });
  const file = resolveProjectPath(projectRoot, relative);
  const handle = await open(file, fs.constants.O_RDONLY | fs.constants.O_NONBLOCK | fs.constants.O_NOFOLLOW);
  let streaming = false;
  try {
    const stat = await handle.stat();
    if (!stat.isFile()) return new Response(null, { status: 404 });
    validateOpenedFile(file, stat, projectRoot);
    const range = byteRange(request.headers.get("range"), stat.size);
    const headers: Record<string, string> = { "content-type": type, "accept-ranges": "bytes", "cache-control": "no-store", "x-content-type-options": "nosniff" };
    if (!range) return new Response(null, { status: 416, headers: { ...headers, "content-range": `bytes */${stat.size}` } });
    const { start, end } = range === "whole" ? { start: 0, end: stat.size - 1 } : range;
    headers["content-length"] = String(end - start + 1);
    if (range !== "whole") headers["content-range"] = `bytes ${start}-${end}/${stat.size}`;
    const status = range === "whole" ? 200 : 206;
    if (request.method === "HEAD" || end < start) return new Response(null, { status, headers });
    // The stream closes the file, at its end or when the player lets go of it.
    const stream = handle.createReadStream({ start, end });
    streaming = true;
    return new Response(Readable.toWeb(stream) as unknown as ReadableStream, { status, headers });
  } finally { if (!streaming) await handle.close(); }
}
