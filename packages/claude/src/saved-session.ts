import { createReadStream, realpathSync } from "node:fs";
import { readdir } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { createInterface } from "node:readline";
import { getSessionInfo } from "@anthropic-ai/claude-agent-sdk";

/** A transcript names its folder near the top; this bounds the read when one does not. */
const HEAD_BYTES = 8 * 1024 * 1024;

/**
 * Whether Claude can resume `id` in `cwd`. The SDK looks only in the config
 * folder of the process calling it, so a CLI launched with another one, such
 * as a second account's, is looked up here.
 */
export async function hasSavedSession(id: string, cwd: string, env: NodeJS.ProcessEnv): Promise<boolean> {
  const folder = configFolder(env, cwd);
  if (folder === configFolder(process.env, process.cwd())) {
    const saved = await getSessionInfo(id, { dir: cwd });
    if (saved) return !saved.cwd || sameFolder(saved.cwd, cwd);
  }
  // The SDK leaves out a session it finds no title for, such as one whose only message opens with a tag.
  return hasTranscript(path.join(folder, "projects"), id, cwd);
}

export function configFolder(env: NodeJS.ProcessEnv, cwd: string): string {
  const home = env[process.platform === "win32" ? "USERPROFILE" : "HOME"] || homedir();
  return path.resolve(cwd, env.CLAUDE_CONFIG_DIR ?? path.join(home, ".claude"));
}

/** The id is unique, so every project folder is tried rather than guessing how the CLI names them. */
async function hasTranscript(projects: string, id: string, cwd: string): Promise<boolean> {
  const folders = await readdir(projects).catch(() => []);
  for (const folder of folders) {
    const recorded = await recordedFolder(path.join(projects, folder, `${id}.jsonl`));
    if (recorded && sameFolder(recorded, cwd)) return true;
  }
  return false;
}

async function recordedFolder(file: string): Promise<string | undefined> {
  const stream = createReadStream(file, { end: HEAD_BYTES });
  try {
    for await (const line of createInterface({ input: stream, crlfDelay: Infinity })) {
      try {
        const entry = JSON.parse(line) as { cwd?: unknown } | null;
        if (typeof entry?.cwd === "string") return entry.cwd;
      } catch { /* A partial or foreign line says nothing about the folder. */ }
    }
  } catch { /* Not in this project folder, or unreadable. */ }
  finally { stream.destroy(); }
  return undefined;
}

function sameFolder(left: string, right: string): boolean {
  try { return realpathSync(left) === realpathSync(right); }
  catch { return false; }
}
