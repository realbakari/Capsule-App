import { closeSync, fstatSync, openSync, readdirSync, readSync } from "node:fs";
import path from "node:path";
import type { SteerTranscript } from "@capsule/acp";

/** Everything a turn writes after a message sent into it. One that lies further back counts as unread, which is the safe side. */
const TAIL_BYTES = 16 * 1024 * 1024;

/**
 * Which of these messages Claude's own transcript shows it read. Claude names
 * them on the wire only as the turn ends, but saves each as it takes it in: into
 * a running turn as a `queued_command` with the id Capsule sent, or as a user
 * message when it starts a turn. One that only waits is saved without its id.
 */
export function readSteers({ projects, sessionId, ids }: SteerTranscript): Set<string> {
  const wanted = new Set(ids), read = new Set<string>();
  if (!wanted.size || path.basename(sessionId) !== sessionId) return read;
  for (const folder of folders(projects)) {
    for (const line of tail(path.join(projects, folder, `${sessionId}.jsonl`)).split("\n")) {
      if (![...wanted].some((id) => line.includes(id))) continue;
      try {
        const entry = JSON.parse(line) as { type?: unknown; uuid?: unknown; attachment?: { type?: unknown; source_uuid?: unknown } } | null;
        const id = entry?.type === "user" ? entry.uuid : entry?.type === "attachment" && entry.attachment?.type === "queued_command" ? entry.attachment.source_uuid : undefined;
        if (typeof id === "string" && wanted.has(id)) read.add(id);
      } catch { /* Half a line, where the tail begins or Claude stopped writing. */ }
    }
  }
  return read;
}

function folders(projects: string): string[] {
  try { return readdirSync(projects); } catch { return []; }
}

function tail(file: string): string {
  let handle: number;
  try { handle = openSync(file, "r"); } catch { return ""; }
  try {
    const { size } = fstatSync(handle);
    const buffer = Buffer.alloc(Math.min(size, TAIL_BYTES));
    return buffer.toString("utf8", 0, readSync(handle, buffer, 0, buffer.length, size - buffer.length));
  } catch { return ""; }
  finally { closeSync(handle); }
}
