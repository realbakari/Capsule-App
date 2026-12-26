import { safeFileName } from "@capsule/shared";

const EXTENSIONS: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/gif": "gif", "image/webp": "webp", "image/avif": "avif" };

/** The bytes of a picture held in its own address, or undefined for a drawing or a picture that is elsewhere. */
export function pictureBytes(src: string): Blob | undefined {
  const [, type, data] = /^data:([^;,]+);base64,([\s\S]*)$/i.exec(src) ?? [];
  if (!type || !data || !EXTENSIONS[type.toLowerCase()]) return undefined;
  const text = atob(data.replace(/\s/g, ""));
  return new Blob([Uint8Array.from(text, (char) => char.charCodeAt(0))], { type: type.toLowerCase() });
}

/** What to call a saved picture: its own name, ending the way its bytes do. */
export function pictureFileName(name: string, type: string): string {
  const extension = EXTENSIONS[type] ?? "png";
  const base = safeFileName(name.replace(/\.(?:png|jpe?g|gif|webp|avif|svg|hei[cf])$/i, "")).trim().slice(0, 80).trim();
  return `${base || "Picture"}.${extension}`;
}

/** A picture with no file of its own, such as one dragged from a web page, in the format it is saved as. */
export async function pictureFileAsPng(file: Blob): Promise<Uint8Array> {
  if (file.type === "image/png") return new Uint8Array(await file.arrayBuffer());
  try {
    const bitmap = await createImageBitmap(file);
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    canvas.getContext("2d")!.drawImage(bitmap, 0, 0);
    bitmap.close();
    return new Uint8Array(await (await canvas.convertToBlob({ type: "image/png" })).arrayBuffer());
  } catch (error) {
    throw new Error("That picture couldn’t be read. Save it as a file, then attach the file.", { cause: error });
  }
}

/** The picture as a PNG, the one format every app takes from the clipboard. */
export async function pictureAsPng(image: HTMLImageElement): Promise<Blob> {
  await image.decode();
  const canvas = document.createElement("canvas");
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  const context = canvas.getContext("2d");
  if (!context || !canvas.width || !canvas.height) throw new Error("This picture can’t be copied.");
  context.drawImage(image, 0, 0);
  return new Promise((resolve, reject) => canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error("This picture can’t be copied.")), "image/png"));
}

export async function copyPicture(image: HTMLImageElement): Promise<void> {
  await navigator.clipboard.write([new ClipboardItem({ "image/png": pictureAsPng(image) })]);
}

/** Hands the picture to the system's own Save dialog. */
export async function savePicture(image: HTMLImageElement, name: string): Promise<void> {
  const blob = pictureBytes(image.src) ?? await pictureAsPng(image);
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = pictureFileName(name, blob.type);
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
}
