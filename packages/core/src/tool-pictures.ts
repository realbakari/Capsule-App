import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pictureShape, readBoundedFileSync } from "@capsule/filesystem";
import { PICTURE_ID, STEP_PICTURES, type ReturnedPicture, type ToolPicture } from "@capsule/shared";

/*
 * Pictures an agent's tools returned or made. The bytes are kept in a folder
 * of the conversation's own, never in the event rows, and go with the
 * conversation. What a file is comes from its own bytes, not from what the
 * agent called it.
 */

const LARGEST = 10 * 1024 * 1024;
const FOLDER = /^[\w-]{1,128}$/u;

function extensionOf(bytes: Buffer): string | undefined {
  if (bytes.toString("latin1", 0, 8) === "\x89PNG\r\n\x1a\n") return "png";
  if (bytes.toString("latin1", 0, 3) === "\xff\xd8\xff") return "jpg";
  if (/^GIF8[79]a/u.test(bytes.toString("latin1", 0, 6))) return "gif";
  if (bytes.toString("latin1", 0, 4) === "RIFF" && bytes.toString("latin1", 8, 12) === "WEBP") return "webp";
  return undefined;
}

export class ToolPictures {
  constructor(readonly root: string, private readonly log: (message: string) => void) {}

  /** Keeps what it can of a step's pictures, and says how many it could not. */
  keep(sessionId: string, returned: readonly ReturnedPicture[]): { pictures: ToolPicture[]; missed: number } {
    const pictures: ToolPicture[] = [];
    let missed = Math.max(0, returned.length - STEP_PICTURES);
    for (const item of returned.slice(0, STEP_PICTURES)) {
      const kept = this.keepOne(sessionId, item);
      if (!kept) missed += 1;
      else if (!pictures.some(({ id }) => id === kept.id)) pictures.push(kept);
    }
    return { pictures, missed };
  }

  private keepOne(sessionId: string, { data, path: file }: ReturnedPicture): ToolPicture | undefined {
    try {
      const bytes = data !== undefined ? data.length <= LARGEST * 4 / 3 + 4 ? Buffer.from(data, "base64") : undefined : file && path.isAbsolute(file) ? readBoundedFileSync(file, LARGEST) : undefined;
      const extension = bytes && extensionOf(bytes);
      const shape = extension && pictureShape(bytes);
      const folder = this.folder(sessionId);
      if (!shape || !shape.width || !shape.height || !folder) return undefined;
      const id = `${createHash("sha256").update(bytes).digest("hex")}.${extension}`;
      mkdirSync(folder, { recursive: true, mode: 0o700 });
      try { writeFileSync(path.join(folder, id), bytes, { flag: "wx", mode: 0o600 }); }
      catch (error) { if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error; }
      return { id, width: shape.width, height: shape.height };
    } catch (error) {
      this.log(`Could not keep a picture an agent returned: ${(error as NodeJS.ErrnoException).code ?? String(error)}`);
      return undefined;
    }
  }

  /** Where a kept picture is. An id says no more than which file of this conversation's. */
  file(sessionId: string, id: string): string | undefined {
    const folder = this.folder(sessionId);
    return folder && PICTURE_ID.test(id) ? path.join(folder, id) : undefined;
  }

  remove(sessionId: string, ids?: readonly string[]): void {
    const files = ids ? ids.map((id) => this.file(sessionId, id)) : [this.folder(sessionId)];
    for (const file of files) if (file) try { rmSync(file, { recursive: !ids, force: true }); }
      catch (error) { this.log(`Could not remove a conversation's pictures: ${(error as NodeJS.ErrnoException).code ?? String(error)}`); }
  }

  /** At startup: folders whose conversation is gone, as a temporary one is once Capsule quits. */
  sweep(exists: (sessionId: string) => boolean): void {
    let folders: string[];
    try { folders = readdirSync(this.root); } catch { return; }
    for (const name of folders) if (FOLDER.test(name) && !exists(name)) this.remove(name);
  }

  private folder(sessionId: string): string | undefined {
    return FOLDER.test(sessionId) ? path.join(this.root, sessionId) : undefined;
  }
}
