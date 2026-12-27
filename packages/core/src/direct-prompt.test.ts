import { mkdtemp, stat, writeFile, rm } from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { describe, expect, it } from "vitest";
import { prepareDirectPrompt } from "./direct-prompt.js";

it("sends bounded image, PDF and text bytes instead of claiming paths are attachments", async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "capsule-rich-prompt-"));
  try {
    const attachments = [
      { name: "image.png", mimeType: "image/png", content: Buffer.from([137, 80, 78, 71]) },
      { name: "document.pdf", mimeType: "application/pdf", content: Buffer.from("%PDF-1.7") },
      { name: "source.ts", mimeType: "text/plain", content: Buffer.from("const café = 1;\n") },
    ];
    const inputs = [];
    for (const item of attachments) {
      const file = path.join(directory, item.name); await writeFile(file, item.content);
      inputs.push({ name: item.name, path: file, mimeType: item.mimeType, size: item.content.length });
    }
    const report = { images: true, embeddedContext: true, configOptions: [] };
    expect(await prepareDirectPrompt("Inspect", inputs, report)).toMatchObject([
      { type: "text", text: "Inspect" }, { type: "image", data: attachments[0]!.content.toString("base64") },
      { type: "resource", resource: { blob: attachments[1]!.content.toString("base64") } },
      { type: "resource", resource: { text: "const café = 1;\n" } },
    ]);
    expect((await prepareDirectPrompt("/review", inputs, report, undefined, "Earlier")).slice(0, 2)).toEqual([{ type: "text", text: "Earlier" }, { type: "text", text: "/review" }]);
    await expect(prepareDirectPrompt("Inspect", inputs, { configOptions: [] })).rejects.toThrow("native image");
    await writeFile(inputs[0]!.path, Buffer.alloc(2 * 1024 * 1024 + 1));
    await expect(prepareDirectPrompt("Inspect", inputs, report)).rejects.toThrow("image.png is too large");
  } finally { await rm(directory, { recursive: true, force: true }); }
});

describe("pictures over the limit", () => {
  const MB = 1024 * 1024;
  const report = { images: true, embeddedContext: true, configOptions: [] };
  async function withFiles(files: Array<{ name: string; bytes: number; mimeType: string }>, use: (attachments: Array<{ name: string; path: string; size: number; mimeType: string }>) => Promise<void>) {
    const directory = await mkdtemp(path.join(os.tmpdir(), "capsule-large-prompt-"));
    try {
      await use(await Promise.all(files.map(async ({ name, bytes, mimeType }) => {
        const file = path.join(directory, name);
        await writeFile(file, Buffer.alloc(bytes, 7));
        return { name, path: file, size: bytes, mimeType };
      })));
    } finally { await rm(directory, { recursive: true, force: true }); }
  }
  const shrink = async (_file: string, limit: number) => ({ mimeType: "image/jpeg", bytes: Buffer.alloc(limit, 1) });

  it("goes out smaller, and the file it came from is not touched", async () => {
    await withFiles([{ name: "wide.png", bytes: 5 * MB, mimeType: "image/png" }], async (files) => {
      const blocks = await prepareDirectPrompt("Look", files, report, shrink);
      expect(blocks[1]).toMatchObject({ type: "image", mimeType: "image/jpeg" });
      expect(Buffer.from((blocks[1] as { data: string }).data, "base64").length).toBeLessThanOrEqual(2 * MB);
      expect((await stat(files[0]!.path)).size).toBe(5 * MB);
    });
  });

  it("shares what one message can carry, leaving small pictures as they are and every block in order", async () => {
    await withFiles([
      { name: "a.png", bytes: 1.9 * MB, mimeType: "image/png" },
      { name: "note.txt", bytes: 1000, mimeType: "text/plain" },
      { name: "b.png", bytes: 1.9 * MB, mimeType: "image/png" },
      { name: "icon.png", bytes: 2000, mimeType: "image/png" },
    ], async (files) => {
      const blocks = await prepareDirectPrompt("Look", files, report, shrink);
      expect(blocks.map((block) => block.type)).toEqual(["text", "image", "resource", "image", "image"]);
      expect(blocks[4]).toMatchObject({ mimeType: "image/png" });
      const total = blocks.reduce((sum, block) => sum + (block.type === "image" ? Buffer.from(block.data, "base64").length : 0), 0);
      expect(total).toBeLessThanOrEqual(3 * MB);
    });
  });

  it("converts a photo agents cannot read, whatever its size", async () => {
    await withFiles([{ name: "photo.heic", bytes: 1000, mimeType: "image/heic" }], async (files) => {
      expect((await prepareDirectPrompt("Look", files, report, shrink))[1]).toMatchObject({ type: "image", mimeType: "image/jpeg" });
      await expect(prepareDirectPrompt("Look", files, report, async () => undefined)).rejects.toThrow("photo.heic");
    });
  });

  it("makes a picture smaller for its pixels alone, since one over 2000 can end a conversation with many", async () => {
    const png = (width: number, height: number) => { const bytes = Buffer.alloc(64); bytes.write("\x89PNG\r\n\x1a\n", "latin1"); bytes.writeUInt32BE(width, 16); bytes.writeUInt32BE(height, 20); return bytes; };
    await withFiles([{ name: "tall.png", bytes: 1, mimeType: "image/png" }, { name: "fits.png", bytes: 1, mimeType: "image/png" }], async (files) => {
      await writeFile(files[0]!.path, png(900, 2001)); await writeFile(files[1]!.path, png(2000, 1200));
      const asked: unknown[] = [];
      const blocks = await prepareDirectPrompt("Look", files, report, async (file, _limit, side) => { asked.push([path.basename(file), side]); return { mimeType: "image/jpeg", bytes: Buffer.from("small") }; });
      expect(asked).toEqual([["tall.png", 2000]]);
      expect(blocks.slice(1).map((block) => block.type === "image" && block.mimeType)).toEqual(["image/jpeg", "image/png"]);
      // A computer that cannot draw it still sends what the agent might take.
      expect((await prepareDirectPrompt("Look", files, report, async () => undefined))[1]).toMatchObject({ mimeType: "image/png" });
    });
  });

  it("names a picture that cannot be made to fit", async () => {
    await withFiles([{ name: "wide.png", bytes: 5 * MB, mimeType: "image/png" }], async (files) => {
      await expect(prepareDirectPrompt("Look", files, report, async () => undefined)).rejects.toThrow("wide.png is too large");
    });
  });
});
