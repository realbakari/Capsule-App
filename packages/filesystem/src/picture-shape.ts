/* What a picture’s own header says of its size, without decoding it. */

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
    if (bytes.toString("latin1", 1, 4) === "PNG") return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20), turned: false };
    if (bytes.toString("latin1", 0, 3) === "GIF") return { width: bytes.readUInt16LE(6), height: bytes.readUInt16LE(8), turned: false };
    if (bytes.toString("latin1", 0, 4) === "RIFF" && bytes.toString("latin1", 8, 12) === "WEBP") return webpShape(bytes);
    if (bytes.toString("latin1", 4, 8) === "ftyp") return heifShape(bytes);
  } catch { /* A header cut short describes nothing. */ }
  return undefined;
}
