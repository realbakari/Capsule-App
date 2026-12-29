import { nativeImage, type NativeImage } from "electron";
import { pictureShape, readBoundedFile } from "@capsule/filesystem";
import type { MessageAttachment } from "@capsule/shared";
import { fitPicture, layOnWhite, type Picture } from "./image-attachments";

const LARGEST_SIDE = 4096;
/** What an attachment may weigh, so also the most that is ever read to draw one. */
const SOURCE_LIMIT = 50 * 1024 * 1024;

/**
 * A picture as it is meant to be seen, no larger than `side` where the system
 * has to draw it. nativeImage reads PNG and JPEG but not HEIC or WebP, and
 * ignores how a photo is turned; the system's thumbnails do both.
 */
async function openPicture(file: string, bytes: Buffer, side: number): Promise<NativeImage> {
  const plain = nativeImage.createFromBuffer(bytes);
  const shape = pictureShape(bytes);
  if (!shape || process.platform === "linux" || (!plain.isEmpty() && !shape.turned)) return plain;
  const scale = Math.min(1, side / Math.max(shape.width, shape.height));
  const size = { width: Math.max(1, Math.round(shape.width * scale)), height: Math.max(1, Math.round(shape.height * scale)) };
  const drawn = await nativeImage.createThumbnailFromPath(file, size).catch(() => undefined);
  return drawn && !drawn.isEmpty() ? drawn : plain;
}

function pictureOf(image: NativeImage): Picture {
  const { width, height } = image.getSize();
  return {
    width, height,
    jpeg: (quality) => image.toJPEG(quality),
    resized: (nextWidth, nextHeight) => pictureOf(image.resize({ width: nextWidth, height: nextHeight, quality: "best" })),
  };
}

/** A copy of a picture that fits a direct agent's limits, in bytes and on its longer side. The file itself is only read. */
export async function shrinkPicture(file: string, limit: number, side = LARGEST_SIDE): Promise<{ mimeType: string; bytes: Buffer } | undefined> {
  let image = await openPicture(file, await readBoundedFile(file, SOURCE_LIMIT), side);
  if (image.isEmpty()) return undefined;
  const drawn = image.getSize(), scale = side / Math.max(drawn.width, drawn.height);
  if (scale < 1) image = image.resize({ width: Math.max(1, Math.floor(drawn.width * scale)), height: Math.max(1, Math.floor(drawn.height * scale)), quality: "best" });
  const { width, height } = image.getSize();
  const pixels = image.toBitmap();
  // Only a bitmap of exactly these pixels can be put back together.
  if (pixels.length === width * height * 4 && layOnWhite(pixels)) image = nativeImage.createFromBitmap(pixels, { width, height });
  const bytes = fitPicture(pictureOf(image), limit);
  return bytes && { mimeType: "image/jpeg", bytes };
}

const THUMBNAIL_HEIGHT = 96;
/** A file on a sleeping disk or a lost network share may never answer, and a message must not wait for its picture. */
export const THUMBNAIL_WAIT_MS = 3_000;

async function thumbnailOf(file: string): Promise<string | undefined> {
  const image = await openPicture(file, await readBoundedFile(file, SOURCE_LIMIT), THUMBNAIL_HEIGHT * 4);
  const { width, height } = image.getSize();
  if (image.isEmpty() || !width || !height) return undefined;
  // Height-bounded, so a wide screenshot and a tall one both come back a sensible size for a row of chips.
  return (height > THUMBNAIL_HEIGHT ? image.resize({ height: THUMBNAIL_HEIGHT, quality: "good" }) : image).toDataURL();
}

/**
 * Image attachments, with a thumbnail the composer can show. Anything this
 * computer cannot draw, or not in time, comes back without one and keeps the
 * plain file chip.
 */
export async function withThumbnails(attachments: MessageAttachment[]): Promise<MessageAttachment[]> {
  return Promise.all(attachments.map(async (attachment) => {
    if (!attachment.mimeType?.startsWith("image/")) return attachment;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<undefined>((resolve) => { timer = setTimeout(resolve, THUMBNAIL_WAIT_MS, undefined); });
    // A file we cannot decode is still a perfectly good attachment.
    const thumbnail = await Promise.race([thumbnailOf(attachment.path).catch(() => undefined), late]);
    clearTimeout(timer);
    return thumbnail ? { ...attachment, thumbnail } : attachment;
  }));
}

/** A sent picture for the conversation: small in the transcript, large when it is opened. */
export async function conversationPicture(bytes: Buffer, file: string | undefined, full: boolean): Promise<string | undefined> {
  const image = file ? await openPicture(file, bytes, full ? 2560 : 640) : nativeImage.createFromBuffer(bytes);
  const { width, height } = image.getSize();
  if (image.isEmpty() || !width || !height) return undefined;
  if (full) {
    const fit = Math.min(1, 2560 / Math.max(width, height));
    return (fit < 1 ? image.resize({ width: Math.round(width * fit), height: Math.round(height * fit), quality: "best" }) : image).toDataURL();
  }
  const ratio = Math.min(1, 320 / width, 180 / height);
  const thumbnail = image.resize({ width: Math.max(1, Math.round(width * ratio)), height: Math.max(1, Math.round(height * ratio)), quality: "good" }).toDataURL();
  return thumbnail.length <= 128 * 1024 ? thumbnail : undefined;
}
