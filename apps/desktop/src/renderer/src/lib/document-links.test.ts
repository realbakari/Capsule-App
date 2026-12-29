import { describe, expect, it } from "vitest";
import { documentFile, documentTarget } from "./document-links";

describe("documentTarget", () => {
  const from = (path: string, document = "docs/guide/start.md", root = "/work/app") => documentTarget(path, document, root);

  it("reads a path from the document's own folder", () => {
    expect(from("setup.md")).toBe("/work/app/docs/guide/setup.md");
    expect(from("./images/a b.png")).toBe("/work/app/docs/guide/images/a b.png");
    expect(from("../../README.md", "docs/guide/start.md")).toBe("/work/app/README.md");
    expect(from("CHANGELOG.md", "README.md")).toBe("/work/app/CHANGELOG.md");
  });

  it("reads a leading slash from the project, and a full path into it as it is", () => {
    expect(from("/assets/logo.png")).toBe("/work/app/assets/logo.png");
    expect(from("/work/app/assets/logo.png")).toBe("/work/app/assets/logo.png");
  });

  it("drops a heading and keeps a line", () => {
    expect(from("setup.md#install")).toBe("/work/app/docs/guide/setup.md");
    expect(from("notes#1.md")).toBe("/work/app/docs/guide/notes#1.md");
    expect(from("../../src/app.ts:42")).toBe("/work/app/src/app.ts:42");
  });

  it("follows a Windows folder", () => {
    expect(from("..\\images\\a.png", "docs/guide.md", "C:\\work\\app")).toBe("C:/work/app/images/a.png");
    expect(from("C:\\secret\\a.png", "docs/guide.md", "C:\\work\\app")).toBe("C:/secret/a.png");
  });
});

describe("documentFile", () => {
  it("names a file inside the folder, and nothing outside it", () => {
    expect(documentFile("../images/a.png", "docs/guide.md", "/work/app")).toBe("images/a.png");
    expect(documentFile("../../other/a.png", "docs/guide.md", "/work/app")).toBeUndefined();
    expect(documentFile("../../app-private/a.png", "docs/guide.md", "/work/app")).toBeUndefined();
    expect(documentFile("C:\\secret\\a.png", "docs/guide.md", "C:\\work\\app")).toBeUndefined();
  });
});
