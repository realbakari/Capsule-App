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

export interface PictureShape { width: number; height: number; /** Turned by its metadata, which a plain decode ignores. */ turned: boolean }

function exifOrientation(data: Buffer): number {
  // "Exif\0\0", then a TIFF header whose offsets count from its own start.
  if (data.length < 14 || data.toString("latin1", 0, 4) !== "Exif") return 1;
  const tiff = data.subarray(6);
  const little = tiff.toString("latin1", 0, 2) === "II";
  const short = (at: number) => at + 2 <= tiff.length ? little ? tiff.readUInt16LE(at) : tiff.readUInt16BE(at) : 0;
  const first = little ? tiff.readUInt32LE(4) : tiff.readUInt32BE(4);
  for (let index = 0, count = Math.min(512, short(first)); index < count; index++) {
    const entry = first + 2 + index * 12;
    if (short(entry) === 0x0112) return short(entry + 8);
  }
  return 1;
}

function jpegShape(bytes: Buffer): PictureShape | undefined {
  let orientation = 1;
  for (let at = 2; at + 9 < bytes.length && bytes[at] === 0xff;) {
    const marker = bytes[at + 1]!, length = bytes.readUInt16BE(at + 2);
    if (marker === 0xe1) { const found = exifOrientation(bytes.subarray(at + 4, at + 2 + length)); if (found > 1) orientation = found; }
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      const height = bytes.readUInt16BE(at + 5), width = bytes.readUInt16BE(at + 7);
      return orientation >= 5 && orientation <= 8 ? { width: height, height: width, turned: true } : { width, height, turned: orientation > 1 && orientation <= 8 };
    }
    at += 2 + length;
  }
  return undefined;
}

/** HEIC and AVIF: the largest picture the file describes (the rest are its tiles and preview), and how it is turned. */
function heifShape(bytes: Buffer): PictureShape | undefined {
  const head = bytes.subarray(0, 256 * 1024);
  let width = 0, height = 0;
  for (let at = head.indexOf("ispe"); at >= 0 && at + 16 <= head.length; at = head.indexOf("ispe", at + 4)) {
    const across = head.readUInt32BE(at + 8), down = head.readUInt32BE(at + 12);
    if (across * down > width * height) { width = across; height = down; }
  }
  if (!width || !height) return undefined;
  const turn = head.indexOf("irot");
  const quarters = turn >= 0 && turn + 4 < head.length ? head[turn + 4]! & 3 : 0;
  return quarters % 2 ? { width: height, height: width, turned: true } : { width, height, turned: quarters > 0 };
}

function webpShape(bytes: Buffer): PictureShape | undefined {
  const kind = bytes.toString("latin1", 12, 16);
  if (kind === "VP8X") return { width: bytes.readUIntLE(24, 3) + 1, height: bytes.readUIntLE(27, 3) + 1, turned: false };
  if (kind === "VP8 ") return { width: bytes.readUInt16LE(26) & 0x3fff, height: bytes.readUInt16LE(28) & 0x3fff, turned: false };
  if (kind !== "VP8L") return undefined;
  const bits = bytes.readUInt32LE(21);
  return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1, turned: false };
}

/** A picture's size as it is meant to be seen, read from its header. The system decoder stretches to whatever shape it is asked for. */
export function pictureShape(bytes: Buffer): PictureShape | undefined {
  try {
    if (bytes[0] === 0xff && bytes[1] === 0xd8) return jpegShape(bytes);
    if (bytes.toString("latin1", 0, 3) === "GIF") return { width: bytes.readUInt16LE(6), height: bytes.readUInt16LE(8), turned: false };
    if (bytes.toString("latin1", 0, 4) === "RIFF" && bytes.toString("latin1", 8, 12) === "WEBP") return webpShape(bytes);
    if (bytes.toString("latin1", 4, 8) === "ftyp") return heifShape(bytes);
  } catch { /* A header cut short describes nothing. */ }
  return undefined;
}
