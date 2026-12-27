import { stat } from "node:fs/promises";
import { readBoundedFile, readBoundedStart, FileTooLargeError } from "./bounded-read.js";
import type { FilePreview } from "@capsule/shared";
import {
  localTimings,
  fileContentRevision,
  imageMimeFromFilename,
  languageFromFilename,
  mediaMimeFromFilename,
  previewKindFromFilename,
} from "@capsule/shared";

/** Read whole up to here. Past it the start is shown, and the file cannot be edited. */
const TEXT_BYTES = 1_000_000;
const IMAGE_LIMIT = 6_000_000;

function looksLikeText(bytes: Buffer): boolean {
  const sample = bytes.subarray(0, Math.min(bytes.length, 8_192));
  if (sample.includes(0)) return false;
  let odd = 0;
  for (const byte of sample) {
    if (byte < 7 || (byte > 13 && byte < 32)) odd += 1;
  }
  return odd / Math.max(sample.length, 1) < 0.08;
}

/** `cut` allows for a character split by the end of what was read. */
function decodeUtf8(bytes: Buffer, cut: boolean): string | undefined {
  try { return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes, { stream: cut }); }
  catch { return undefined; }
}

/** `size` is the file's own, when `bytes` is only its start. */
export function previewFromBytes(path: string, bytes: Buffer, size = bytes.length): FilePreview {
  const named = previewKindFromFilename(path);
  const imageMime = imageMimeFromFilename(path);
  const language = languageFromFilename(path);

  if (imageMime) {
    if (size > IMAGE_LIMIT) {
      return {
        path,
        kind: "binary",
        mime: imageMime,
        truncated: true,
        size,
        detail: "Image is too large to preview in Capsule.",
      };
    }
    return {
      path,
      kind: "image",
      mime: imageMime,
      dataUrl: `data:${imageMime};base64,${bytes.toString("base64")}`,
      truncated: false,
      size,
    };
  }

  if (named === "binary" || !looksLikeText(bytes)) {
    return {
      path,
      kind: "binary",
      language,
      truncated: false,
      size,
      detail: "This file isn’t text or an image Capsule can show.",
    };
  }

  const truncated = size > bytes.length;
  const decoded = decodeUtf8(bytes, truncated);
  const contents = decoded ?? bytes.toString("utf8");
  return {
    path,
    kind: "text",
    language,
    contents,
    truncated,
    // No revision, no editing: saving would replace what was not read, or every character that did not decode.
    ...(decoded === undefined ? { detail: "This file is not UTF-8 text, so it can be read here but not edited." }
      : truncated ? { detail: "This file is over 1 MB, so only its start is shown and it cannot be edited here." }
      : { revision: fileContentRevision(contents) }),
    size,
  };
}

export async function readPreviewFile(absolutePath: string, relative: string, projectRoot?: string): Promise<FilePreview> {
  const end = localTimings.start("preview.read");
  try { const result = await readPreview(absolutePath, relative, projectRoot); end(); return result; }
  catch (error) { end(true); throw error; }
}

async function readPreview(absolutePath: string, relative: string, projectRoot?: string): Promise<FilePreview> {
  const kind = previewKindFromFilename(relative);
  const mime = mediaMimeFromFilename(relative);
  if (mime) {
    // Named, not read: the window streams it. The revision says when to start again.
    const { size, mtimeMs } = await stat(absolutePath);
    return { path: relative, kind: "binary", mime, truncated: false, size, revision: `${Math.round(mtimeMs)}-${size}`, detail: "Open this file in Capsule on the computer to see it." };
  }
  const limit = kind === "image" ? IMAGE_LIMIT : TEXT_BYTES;
  try {
    return previewFromBytes(relative, await readBoundedFile(absolutePath, limit, projectRoot));
  } catch (error) {
    if (error instanceof FileTooLargeError) {
      if (kind === "image" || kind === "binary") return { path: relative, kind: "binary", truncated: true, size: error.size, detail: "File is too large to preview." };
      const { bytes, size } = await readBoundedStart(absolutePath, TEXT_BYTES, projectRoot);
      return previewFromBytes(relative, bytes, size);
    }
    throw error;
  }
}
