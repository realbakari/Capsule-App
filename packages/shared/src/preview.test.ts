import { describe, expect, it } from "vitest";
import { imageMimeFromFilename, languageFromFilename, mediaMimeFromFilename, previewKindFromFilename } from "./preview.js";

describe("file preview kinds", () => {
  it("recognizes images by extension", () => {
    expect(previewKindFromFilename("shots/hero.PNG")).toBe("image");
    expect(imageMimeFromFilename("shots/hero.PNG")).toBe("image/png");
    expect(imageMimeFromFilename("icon.webp")).toBe("image/webp");
  });

  it("maps source files to a language", () => {
    expect(previewKindFromFilename("src/engine.ts")).toBe("text");
    expect(languageFromFilename("src/engine.ts")).toBe("ts");
    expect(languageFromFilename("README.md")).toBe("markdown");
    expect(languageFromFilename("guide.mdx")).toBe("markdown");
    expect(languageFromFilename("Makefile")).toBe("make");
  });

  it("keeps archives and media as binary", () => {
    expect(previewKindFromFilename("dist/app.zip")).toBe("binary");
    expect(previewKindFromFilename("clip.mp4")).toBe("binary");
  });

  it("plays audiobooks, ringtones and .wave like the formats they are", () => {
    expect(mediaMimeFromFilename("book.m4b")).toBe("audio/mp4");
    expect(mediaMimeFromFilename("Ring.M4R")).toBe("audio/mp4");
    expect(mediaMimeFromFilename("tone.wave")).toBe("audio/wav");
    expect(previewKindFromFilename("book.m4b")).toBe("binary");
  });
});

it("does not offer a compressed drawing as an image", () => {
  expect(previewKindFromFilename("logo.svgz")).toBe("binary");
  expect(imageMimeFromFilename("logo.svgz")).toBeUndefined();
});
