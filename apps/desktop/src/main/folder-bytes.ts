import { readdir, stat } from "node:fs/promises";
import path from "node:path";

/** The size of the files in a folder and below. One that is missing, or disappears meanwhile, counts as nothing. */
export async function folderBytes(folder: string): Promise<number> {
  const files = await readdir(folder, { recursive: true, withFileTypes: true }).catch(() => []);
  let total = 0;
  for (const file of files) {
    if (file.isFile()) total += (await stat(path.join(file.parentPath, file.name)).catch(() => undefined))?.size ?? 0;
  }
  return total;
}
