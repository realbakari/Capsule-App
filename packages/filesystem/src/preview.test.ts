import { describe, expect, it } from "vitest";
import { previewFromBytes, readPreviewFile } from "./preview.js";
import { mkdtemp, open, writeFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import path from "node:path";

describe("file preview", () => {
  it("rejects an oversized sparse image before reading its bytes", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "capsule-preview-"));
    const file = path.join(dir, "large.png");
    const handle = await open(file, "w");
    await handle.truncate(500_000_000);
    await handle.close();
    expect(await readPreviewFile(file, "large.png")).toMatchObject({ kind: "binary", truncated: true, size: 500_000_000 });
  });

  it.skipIf(process.platform === "win32")("rejects a FIFO without waiting for a writer", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "capsule-preview-fifo-"));
    const file = path.join(dir, "pipe.txt");
    execFileSync("mkfifo", [file]);
    await expect(readPreviewFile(file, "pipe.txt")).rejects.toThrow("regular files");
  }, 2000);
  it("renders a PNG as an image data URL", () => {
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 1, 2, 3]);
    const preview = previewFromBytes("assets/logo.png", png);
    expect(preview.kind).toBe("image");
    expect(preview.dataUrl).toMatch(/^data:image\/png;base64,/);
    expect(preview.size).toBe(png.length);
  });

  it("keeps source files as highlighted text", () => {
    const preview = previewFromBytes("src/index.ts", Buffer.from("export const n = 1;\n"));
    expect(preview.kind).toBe("text");
    expect(preview.language).toBe("ts");
    expect(preview.contents).toContain("export const n");
    expect(preview.truncated).toBe(false);
  });

  it("shows text in another encoding but gives no revision to save it against", () => {
    const latin = previewFromBytes("menu.txt", Buffer.from([0x63, 0x61, 0x66, 0xe9, 0x0a]));
    expect(latin).toMatchObject({ kind: "text" });
    expect(latin.revision).toBeUndefined();
    expect(latin.detail).toContain("not UTF-8");
    expect(previewFromBytes("menu.txt", Buffer.from("\ufeffcaf\u00e9\n")).revision).toBeTruthy();
  });

  it("reads a long source file to its end, so it can be edited and a search result opens at its line", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "capsule-preview-long-"));
    const text = Array.from({ length: 20_000 }, (_, index) => `const value${index} = 1;`).join("\n");
    await writeFile(path.join(dir, "long.ts"), text);
    const preview = await readPreviewFile(path.join(dir, "long.ts"), "long.ts", dir);
    expect(text.length).toBeGreaterThan(400_000);
    expect(preview.contents === text).toBe(true);
    expect(preview).toMatchObject({ truncated: false, revision: expect.any(String) });
  });

  it("shows the start of a file over the limit, says so, and never offers to save it", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "capsule-preview-start-"));
    // The limit falls inside a two-byte character.
    await writeFile(path.join(dir, "app.log"), `x${"\u00e9".repeat(600_000)}`);
    const preview = await readPreviewFile(path.join(dir, "app.log"), "app.log", dir);
    expect(preview).toMatchObject({ kind: "text", truncated: true, size: 1_200_001 });
    expect(preview.contents === `x${"\u00e9".repeat(499_999)}`).toBe(true);
    expect(preview.revision).toBeUndefined();
    expect(preview.detail).toContain("cannot be edited here");
    expect(await readPreviewFile(path.join(dir, "app.log"), "app.zip", dir)).toMatchObject({ kind: "binary" });
  });

  it("does not dump zip bytes as text", () => {
    const zip = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0, 0, 0, 0]);
    const preview = previewFromBytes("out/app.zip", zip);
    expect(preview.kind).toBe("binary");
    expect(preview.contents).toBeUndefined();
    expect(preview.dataUrl).toBeUndefined();
  });
});
