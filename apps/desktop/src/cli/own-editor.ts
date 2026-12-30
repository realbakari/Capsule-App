import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

/** Opens `text` in the person's own editor and returns what they saved. The file is theirs alone, and never stays behind. */
export async function editInOwnEditor(text: string, editor = process.env.VISUAL || process.env.EDITOR): Promise<string> {
  if (!editor) throw new Error("Set VISUAL or EDITOR to the editor you use, such as vim or code -w");
  const folder = await mkdtemp(path.join(tmpdir(), "capsule-message-"));
  try {
    const file = path.join(folder, "message.md");
    await writeFile(file, text, { mode: 0o600 });
    // The shell splits "code -w" as it does everywhere else these variables are read.
    const [code] = await once(spawn("/bin/sh", ["-c", `${editor} "$1"`, "sh", file], { stdio: "inherit" }), "exit") as [number | null];
    if (code !== 0) throw new Error("The editor closed with an error, so your message is as it was");
    return (await readFile(file, "utf8")).trimEnd();
  } finally { await rm(folder, { recursive: true, force: true }); }
}
