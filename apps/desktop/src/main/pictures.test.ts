import { afterEach, beforeEach, expect, it, vi } from "vitest";

const disk = vi.hoisted(() => ({ read: async (_file: string): Promise<Buffer> => Buffer.alloc(0) }));
vi.mock("@capsule/filesystem", () => ({ pictureShape: () => undefined, readBoundedFile: (file: string) => disk.read(file) }));
vi.mock("electron", () => {
  const image = { isEmpty: () => false, getSize: () => ({ width: 40, height: 40 }), toDataURL: () => "data:image/png;base64,AA==" };
  return { nativeImage: { createFromBuffer: () => image } };
});
const { THUMBNAIL_WAIT_MS, withThumbnails } = await import("./pictures");

const picture = (name: string) => ({ name, path: `/work/${name}`, mimeType: "image/png", size: 4 });
beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

it("attaches a picture without a thumbnail when its file does not answer", async () => {
  disk.read = (file) => file.includes("stalled") ? new Promise(() => {}) : Promise.resolve(Buffer.alloc(1));
  let attached: Array<{ thumbnail?: string }> | undefined;
  void withThumbnails([picture("stalled.png"), picture("ready.png")]).then((done) => { attached = done; });
  await vi.advanceTimersByTimeAsync(THUMBNAIL_WAIT_MS - 1);
  expect(attached).toBeUndefined();
  await vi.advanceTimersByTimeAsync(1);
  expect(attached).toEqual([picture("stalled.png"), { ...picture("ready.png"), thumbnail: "data:image/png;base64,AA==" }]);
});

it("does not wait once every thumbnail is drawn, and leaves no timer behind", async () => {
  disk.read = async () => Buffer.alloc(1);
  expect((await withThumbnails([picture("ready.png")]))[0]?.thumbnail).toBeTruthy();
  expect(vi.getTimerCount()).toBe(0);
});
