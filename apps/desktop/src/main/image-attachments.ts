import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

export async function saveImageAttachment(directory: string, png: Uint8Array): Promise<string> {
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const file = path.join(directory, `Pasted image ${randomUUID()}.png`);
  await writeFile(file, png, { flag: "wx", mode: 0o600 });
  return file;
}

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const PNG_LIMIT = 25 * 1024 * 1024;

/** PNG bytes from the renderer, or undefined for anything else. */
export function readPngBytes(value: unknown): Uint8Array | undefined {
  if (!(value instanceof Uint8Array) || value.byteLength < PNG_SIGNATURE.length || value.byteLength > PNG_LIMIT) return undefined;
  return PNG_SIGNATURE.every((byte, index) => value[index] === byte) ? value : undefined;
}

/** A decoded picture, as much of one as fitting it needs. */
export interface Picture {
  width: number;
  height: number;
  jpeg(quality: number): Buffer;
  resized(width: number, height: number): Picture;
}

/* Text in a screenshot survives a lower quality better than fewer pixels, so the size goes last. */
const QUALITIES = [90, 80, 70];
const SMALLEST_USEFUL_SIDE = 640;

/** The picture as a JPEG of at most `limit` bytes, or undefined when it would no longer be readable. */
export function fitPicture(picture: Picture, limit: number): Buffer | undefined {
  if (limit <= 0 || !picture.width || !picture.height) return undefined;
  let bytes: Buffer | undefined;
  for (const quality of QUALITIES) {
    bytes = picture.jpeg(quality);
    if (bytes.length <= limit) return bytes;
  }
  let { width, height } = picture;
  for (let attempt = 0; attempt < 6 && bytes; attempt++) {
    // Bytes follow the area, so one step usually lands; a little under allows for detail that does not shrink with it.
    const scale = Math.min(0.9, Math.sqrt(limit / bytes.length) * 0.95);
    width = Math.max(1, Math.round(width * scale));
    height = Math.max(1, Math.round(height * scale));
    if (Math.max(width, height) < SMALLEST_USEFUL_SIDE) return undefined;
    bytes = picture.resized(width, height).jpeg(QUALITIES.at(-1)!);
    if (bytes.length <= limit) return bytes;
  }
  return undefined;
}

/** Lays premultiplied BGRA pixels on white: a JPEG has no transparency and would turn it black. True when any pixel needed it. */
export function layOnWhite(pixels: Uint8Array): boolean {
  let changed = false;
  for (let index = 3; index < pixels.length; index += 4) {
    const rest = 255 - pixels[index]!;
    if (!rest) continue;
    changed = true;
    pixels[index - 3] = Math.min(255, pixels[index - 3]! + rest);
    pixels[index - 2] = Math.min(255, pixels[index - 2]! + rest);
    pixels[index - 1] = Math.min(255, pixels[index - 1]! + rest);
    pixels[index] = 255;
  }
  return changed;
}
