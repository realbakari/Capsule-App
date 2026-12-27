import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { pictureShape } from "@capsule/filesystem";
import { fitPicture, layOnWhite, readPngBytes, saveImageAttachment, type Picture } from "./image-attachments";

it("keeps concurrent image pastes distinct even at exactly the same timestamp", async () => {
  const directory = await mkdtemp(path.join(tmpdir(), "capsule-images-"));
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-10-06T12:00:00Z"));
  try {
    const contents = [Buffer.from("first image"), Buffer.from("second image")];
    const files = await Promise.all(contents.map((content) => saveImageAttachment(directory, content)));
    expect(new Set(files).size).toBe(2);
    expect(await Promise.all(files.map((file) => readFile(file)))).toEqual(contents);
    if (process.platform !== "win32") expect((await stat(files[0]!)).mode & 0o777).toBe(0o600);
  } finally { vi.useRealTimers(); await rm(directory, { recursive: true, force: true }); }
});

describe("PNG bytes from the renderer", () => {
  it("accepts a PNG and refuses anything else", () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]);
    expect(readPngBytes(png)).toBe(png);
    expect(readPngBytes(new TextEncoder().encode("<svg onload=alert(1)>"))).toBeUndefined();
    expect(readPngBytes("data:image/png;base64,iVBORw0KGgo=")).toBeUndefined();
    expect(readPngBytes(new Uint8Array(26 * 1024 * 1024))).toBeUndefined();
  });
});

describe("fitting a picture", () => {
  /** Bytes follow the area and the quality, as a JPEG's do. */
  const picture = (width: number, height: number, density = 1, taken: string[] = []): Picture => ({
    width, height,
    jpeg(quality) { taken.push(`${width}x${height}@${quality}`); return Buffer.alloc(Math.ceil(width * height * density * (quality / 100) ** 2)); },
    resized: (nextWidth, nextHeight) => picture(nextWidth, nextHeight, density, taken),
  });

  it("lowers the quality before it gives up any pixels", () => {
    const taken: string[] = [];
    const bytes = fitPicture(picture(2000, 1000, 1, taken), 1_300_000)!;
    expect(bytes.length).toBeLessThanOrEqual(1_300_000);
    expect(taken).toEqual(["2000x1000@90", "2000x1000@80"]);
  });

  it("keeps its shape when it must get smaller", () => {
    const taken: string[] = [];
    const bytes = fitPicture(picture(6000, 3000, 1, taken), 1_000_000)!;
    expect(bytes.length).toBeLessThanOrEqual(1_000_000);
    const [width, height] = taken.at(-1)!.split("@")[0]!.split("x").map(Number);
    expect(width! / height!).toBeCloseTo(2, 1);
    expect(width).toBeGreaterThan(1200);
  });

  it("gives up rather than send something nobody can read", () => {
    expect(fitPicture(picture(4000, 3000, 50), 1000)).toBeUndefined();
    expect(fitPicture(picture(4000, 3000), 0)).toBeUndefined();
  });

  it("puts a see-through screenshot on white, not black", () => {
    const pixels = new Uint8Array([0, 0, 0, 0, 10, 20, 30, 255, 64, 64, 64, 128]);
    expect(layOnWhite(pixels)).toBe(true);
    expect([...pixels]).toEqual([255, 255, 255, 255, 10, 20, 30, 255, 191, 191, 191, 255]);
    expect(layOnWhite(new Uint8Array([1, 2, 3, 255]))).toBe(false);
  });
});

describe("the shape a picture is meant to be seen in", () => {
  const jpeg = (width: number, height: number, orientation?: number) => {
    const exif = Buffer.alloc(36);
    exif.writeUInt16BE(0xffe1, 0); exif.writeUInt16BE(34, 2); exif.write("Exif\0\0MM\0*", 4, "latin1");
    exif.writeUInt32BE(8, 14); exif.writeUInt16BE(1, 18); exif.writeUInt16BE(0x0112, 20); exif.writeUInt16BE(3, 22); exif.writeUInt32BE(1, 24); exif.writeUInt16BE(orientation ?? 1, 28);
    const frame = Buffer.alloc(19);
    frame.writeUInt16BE(0xffc0, 0); frame.writeUInt16BE(17, 2); frame[4] = 8; frame.writeUInt16BE(height, 5); frame.writeUInt16BE(width, 7);
    return Buffer.concat([Buffer.from([0xff, 0xd8]), ...(orientation ? [exif] : []), frame]);
  };
  const box = (type: string, ...values: number[]) => { const data = Buffer.alloc(8 + values.length * 4); data.writeUInt32BE(data.length, 0); data.write(type, 4, "latin1"); values.forEach((value, index) => data.writeUInt32BE(value, 8 + index * 4)); return data; };

  it("turns a phone photo the way its metadata says", () => {
    expect(pictureShape(jpeg(4000, 3000))).toEqual({ width: 4000, height: 3000, turned: false });
    expect(pictureShape(jpeg(4000, 3000, 6))).toEqual({ width: 3000, height: 4000, turned: true });
    expect(pictureShape(jpeg(4000, 3000, 3))).toEqual({ width: 4000, height: 3000, turned: true });
  });

  it("reads the whole photo's size, not a tile's", () => {
    const parts = [box("ftyp"), box("ispe", 0, 512, 512), box("ispe", 0, 4032, 3024), box("ispe", 0, 320, 240)];
    expect(pictureShape(Buffer.concat(parts))).toEqual({ width: 4032, height: 3024, turned: false });
    expect(pictureShape(Buffer.concat([...parts, Buffer.from([0, 0, 0, 9, 0x69, 0x72, 0x6f, 0x74, 3])]))).toEqual({ width: 3024, height: 4032, turned: true });
  });

  it("says nothing about a file it does not know or one cut short", () => {
    expect(pictureShape(Buffer.from("plain text"))).toBeUndefined();
    expect(pictureShape(Buffer.from([0xff, 0xd8, 0xff]))).toBeUndefined();
    expect(pictureShape(Buffer.from("RIFF0000WEBPVP8X"))).toBeUndefined();
  });
});
