import { describe, expect, it } from "vitest";
import { markdownFilePath, parseMarkdown, sectionIndex } from "./markdown";

function destinations(source: string) {
  return parseMarkdown(source).tokens.flatMap((token) => token.children ?? [])
    .flatMap((token) => {
      const href = token.attrGet("href") ?? token.attrGet("src");
      return typeof href === "string" ? [href] : [];
    });
}

it("preserves Windows separators in named links, images, and references", () => {
  for (const source of [String.raw`[Config](C:\repo\.config\settings.json)`, String.raw`![Config](C:\repo\.config\settings.json)`, String.raw`[Config][config]

[config]: C:\repo\.config\settings.json`]) {
    expect(destinations(source).map((href) => markdownFilePath(href))).toEqual([String.raw`C:\repo\.config\settings.json`]);
  }
  expect(destinations('[Notes](<C:\\My Project\\.notes\\readme.md> "Title")').map((href) => markdownFilePath(href)))
    .toEqual([String.raw`C:\My Project\.notes\readme.md`]);
  expect(destinations(String.raw`[Web](https://example.test/a\(b\))`)).toEqual(["https://example.test/a(b)"]);
});

it("resolves local links without altering descriptive labels or loading code examples", () => {
  expect(markdownFilePath("src/app.ts#L12C3")).toBe("src/app.ts:12:3");
  expect(markdownFilePath("file:///work/My%20Project/app.ts")).toBe("/work/My Project/app.ts");
  expect(markdownFilePath("file:///C:/work/app.ts")).toBe("C:/work/app.ts");
  expect(destinations("[App](file:///work/app.ts)")).toEqual(["file:///work/app.ts"]);
  expect(destinations("`[App](C:\\repo\\.notes\\app.ts)`")).toEqual([]);
  expect(destinations("```md\n[App](C:\\repo\\.notes\\app.ts)\n```")).toEqual([]);
});

it("makes a file address written on its own a link, without the punctuation around it", () => {
  expect(destinations("Saved to file:///work/report.html.")).toEqual(["file:///work/report.html"]);
  expect(destinations("(see file:///work/My%20Project/a(1).ts:12)")).toEqual(["file:///work/My%20Project/a(1).ts:12"]);
  expect(destinations("**file:///work/a.ts**, then file://localhost/work/b.ts")).toEqual(["file:///work/a.ts", "file://localhost/work/b.ts"]);
  for (const text of ["file://server/share/app.ts", "`file:///work/a.ts`", "file:///", "profile:///work/a.ts", "file:///work/a.ts?download=1"]) expect(destinations(text)).toEqual([]);
});

describe("local link boundary", () => {
  it.each(["javascript:alert(1)", "data:text/plain,file.txt", "https://example.test/app.ts", "file://server/share/app.ts", "//server/share/app.ts", String.raw`\\server\share\app.ts`, "file:///work/a.ts?download=1", "src/%00file.ts", "src/%0afile.ts", "src/%E0%A4%A.ts", "#section", "src/app.ts?download=1"])("does not activate %s", (href) => {
    expect(markdownFilePath(href)).toBeUndefined();
  });
  it("keeps review links on their web host even when a file handler exists", () => {
    expect(markdownFilePath("src/app.ts", "https://example.test/review/")).toBeUndefined();
  });
});

describe("sectionIndex", () => {
  const headings = ["Notes", "Building the app!", "Über & Größe", "Notes", "snake_case and `code`"];
  it.each([["#notes", 0], ["#building-the-app", 1], ["#Building-The-App", 1], ["#%C3%BCber--gr%C3%B6%C3%9Fe", 2], ["#notes-1", 3], ["#snake_case-and-code", 4]])("finds the heading of %s", (href, index) => {
    expect(sectionIndex(headings, href)).toBe(index);
  });
  it.each(["#missing", "#notes-2", "#%", "#"])("finds none for %s", (href) => { expect(sectionIndex(headings, href)).toBe(-1); });
});
