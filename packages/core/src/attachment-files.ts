import { lstat, realpath, rmdir, unlink } from "node:fs/promises";
import path from "node:path";
import type { CapsuleRepositories } from "@capsule/database";

export interface AttachmentFilesOptions {
  /** Where Capsule saves pasted and uploaded files. Nothing outside it is ever removed. */
  directory: string;
  /** Whether an unsent draft uses a file. Drafts live in the window, not the database. */
  usedByDraft(token: string): Promise<boolean>;
}

/** The paths attached to an agent's questions, from the record of the answers. */
function answeredFiles(data: Record<string, unknown>): string[] {
  return (Array.isArray(data.questions) ? data.questions as Array<{ files?: Array<{ path?: unknown }> }> : [])
    .flatMap((row) => (Array.isArray(row?.files) ? row.files : []).flatMap((file) => typeof file?.path === "string" ? [file.path] : []));
}

/** Every file Capsule saves carries a random id, in its name or its folder's. It is what a reference is found by. */
const TOKEN = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/iu;

/**
 * Pasted images, long pasted text and phone uploads are copies Capsule made,
 * so they go with the last conversation or channel that shows them.
 */
export class AttachmentFiles {
  constructor(private readonly repos: CapsuleRepositories, private readonly options: AttachmentFilesOptions | undefined, private readonly log: (message: string) => void) {}

  /** The files these conversations use, read before their rows go. */
  usedBy(sessionIds: readonly string[]): string[] {
    if (!this.options) return [];
    const paths = sessionIds.flatMap((id) => [
      ...this.repos.listMessages(id).flatMap((message) => message.attachments ?? []).map((attachment) => attachment.path),
      ...this.repos.listSessionEventData(id, "question.answered").flatMap(answeredFiles),
      ...this.repos.listRestorePoints(id).flatMap((point) => JSON.stringify(point.parkedRows).match(new RegExp(`[^"\\\\]*${TOKEN.source}[^"\\\\]*`, "giu")) ?? []),
    ]);
    return this.saved(paths);
  }

  /** Of these paths, the files Capsule made. */
  saved(paths: readonly unknown[]): string[] {
    return [...new Set(paths)].filter((file): file is string => typeof file === "string" && this.tokenOf(file) !== undefined);
  }

  /** Remove the ones nothing refers to any more. A file that cannot be checked stays. */
  async removeUnused(files: readonly string[]): Promise<void> {
    for (const file of files) {
      const token = this.tokenOf(file);
      try {
        if (!token || this.repos.attachmentReferences(token).length) continue;
        let drafted: boolean;
        try { drafted = await this.options!.usedByDraft(token); }
        catch (error) {
          this.log(`Kept the attachments of something deleted: ${error instanceof Error ? error.message : String(error)}`);
          return;
        }
        // Asked again: something may have been sent with it in the meantime.
        if (drafted || this.repos.attachmentReferences(token).length) continue;
        await this.remove(file);
      } catch (error) {
        if ((error as NodeJS.ErrnoException)?.code !== "ENOENT") this.log(`Could not remove an attachment of something deleted: ${(error as NodeJS.ErrnoException)?.code ?? String(error)}`);
      }
    }
  }

  private tokenOf(file: string): string | undefined {
    if (!this.options || !path.isAbsolute(file)) return undefined;
    const relative = path.relative(this.options.directory, file);
    if (!relative || relative.startsWith("..") || path.isAbsolute(relative)) return undefined;
    return TOKEN.exec(relative.split(path.sep).slice(-2).join(path.sep))?.[0];
  }

  private async remove(file: string): Promise<void> {
    const root = await realpath(this.options!.directory);
    const folder = await realpath(path.dirname(file));
    // A link inside the folder must not lead out of it.
    const expected = path.join(root, path.relative(this.options!.directory, path.dirname(file)));
    if (folder !== expected || !(await lstat(file)).isFile()) return;
    await unlink(file);
    // A named text file has a folder of its own. One that still holds something refuses to go.
    if (folder !== root) await rmdir(folder).catch(() => undefined);
  }
}
