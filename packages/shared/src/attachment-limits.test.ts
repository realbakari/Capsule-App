import { describe, expect, it } from "vitest";
import { directAttachmentProblem } from "./attachment-limits.js";

const MB = 1024 * 1024;
const file = (name: string, bytes: number, mimeType?: string, thumbnail?: string) => ({ name, size: bytes, mimeType, thumbnail });

describe("files for a direct agent", () => {
  it("lets a large picture through, since it is made smaller on the way out", () => {
    expect(directAttachmentProblem([file("wide.png", 9 * MB, "image/png", "data:x"), file("photo.heic", 3 * MB, "image/heic", "data:x")])).toBeUndefined();
  });

  it("names the file that cannot be made to fit", () => {
    expect(directAttachmentProblem([file("ok.txt", 10), file("report.pdf", 5 * MB, "application/pdf")])).toMatch(/^report\.pdf is 5\.0 MB\. .*up to 2 MB/);
    expect(directAttachmentProblem([file("broken.png", 4 * MB, "image/png")])).toMatch(/^broken\.png .*can’t be made smaller/);
    expect(directAttachmentProblem([file("photo.heic", 1 * MB, "image/heic")])).toMatch(/^photo\.heic .*JPEG or PNG/);
  });

  it("counts files that keep their size together", () => {
    expect(directAttachmentProblem([file("a.zip", 1.8 * MB, "application/zip"), file("b.zip", 1.8 * MB, "application/zip")])).toMatch(/3\.6 MB/);
    expect(directAttachmentProblem([file("a.zip", 1 * MB), file("b.zip", 1 * MB)])).toBeUndefined();
  });
});
