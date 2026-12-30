import { useSyncExternalStore } from "react";

/* The person's own picture, kept on this device and sent nowhere. */
const KEY = "capsule.profile-picture";
/** Twice the largest size it is drawn at, for a sharp screen. */
const SIDE = 128;
export const PICTURE_TYPES = "image/png,image/jpeg,image/webp,image/gif,image/avif";

const listeners = new Set<() => void>();
let current: string | undefined | null = null;
const changed = () => { current = null; for (const listener of listeners) listener(); };

function read(): string | undefined {
  if (current === null) {
    try { current = localStorage.getItem(KEY) ?? undefined; } catch { current = undefined; }
    if (!current?.startsWith("data:image/")) current = undefined;
  }
  return current;
}

function subscribe(listener: () => void): () => void {
  if (!listeners.size) window.addEventListener("storage", changed);
  listeners.add(listener);
  return () => { listeners.delete(listener); if (!listeners.size) window.removeEventListener("storage", changed); };
}

export const useProfilePicture = () => useSyncExternalStore(subscribe, read, () => undefined);

/** Keeps the middle square of a picture, small enough to store. Undefined removes the one there is. */
export async function setProfilePicture(file: Blob | undefined): Promise<void> {
  if (!file) { localStorage.removeItem(KEY); changed(); return; }
  const bitmap = await createImageBitmap(file).catch(() => { throw new Error("That picture couldn’t be read. Choose a PNG, JPEG or WebP."); });
  const side = Math.min(bitmap.width, bitmap.height);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = SIDE;
  const context = canvas.getContext("2d")!;
  context.imageSmoothingQuality = "high";
  context.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, SIDE, SIDE);
  bitmap.close();
  try { localStorage.setItem(KEY, canvas.toDataURL("image/webp", 0.9)); } catch { throw new Error("That picture couldn’t be saved on this computer."); }
  changed();
}
