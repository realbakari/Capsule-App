/**
 * Whether a paste that also carries a picture should go in as text.
 * Spreadsheets and documents put a picture of the selection beside its words,
 * and the words are what was copied. A copied image may bring only its address
 * or file name, and that is still an image.
 */
export function pastesAsText(text: string): boolean {
  const value = text.trim();
  if (!value) return false;
  if (value.includes("\n")) return true;
  return !/^(?:https?|file|data|blob):\S+$/iu.test(value) && !/^[^/\\]+\.(?:png|jpe?g|gif|webp|heic|tiff?|bmp|svg|avif)$/iu.test(value);
}
