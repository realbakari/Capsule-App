import { execFile } from "node:child_process";
import { stat } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { windowsPowerShell } from "@capsule/terminal";

export interface FileClipboard {
  platform: string;
  writeBuffer(format: string, value: Buffer): void;
  run(command: string, args: string[], options: { env: NodeJS.ProcessEnv; timeout: number; windowsHide: boolean }): Promise<unknown>;
}

export const runQuietly: FileClipboard["run"] = promisify(execFile);

/**
 * Puts a file itself on the clipboard, so a file manager or a mail app pastes
 * the file. The engine has already confined `location` to the project.
 *
 * Electron can only register a new format by name on Windows, never write the
 * system's own list of copied files, so the shell that ships with it does.
 */
export async function copyFileToClipboard(location: string, system: FileClipboard): Promise<void> {
  const found = await stat(location).catch(() => undefined);
  if (!found) throw new Error("That file is no longer there.");
  if (!found.isFile()) throw new Error("Only a file can be copied.");
  if (system.platform === "darwin") {
    system.writeBuffer("public.file-url", Buffer.from(pathToFileURL(location).href, "utf8"));
    return;
  }
  if (system.platform !== "win32") throw new Error("Files can be copied on macOS and Windows.");
  try {
    // The path travels in the environment: a file name must never be read as a command.
    await system.run(windowsPowerShell(), ["-NoLogo", "-NoProfile", "-NonInteractive", "-Command", "$ErrorActionPreference = 'Stop'; Set-Clipboard -LiteralPath $env:CAPSULE_COPY_FILE"],
      { env: { ...process.env, CAPSULE_COPY_FILE: location }, timeout: 15_000, windowsHide: true });
  } catch {
    throw new Error(`Windows could not copy ${path.basename(location)}. Try again.`);
  }
}
