import { describe, expect, it } from "vitest";
import { createElement, Fragment } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { languageFromFilename } from "@capsule/shared";
import { highlight, highlightLines } from "./highlight.js";

const render = (code: string, lang?: string) =>
  renderToStaticMarkup(highlight(code, lang) as never);

describe("highlight", () => {
  it("uses CSS syntax rather than treating selectors and hex colors as comments", () => {
    const html = render('#app { color: #b0b0aa; display: grid; }', "css");
    expect(html).not.toContain('class="tok-com"');
    expect(html).toContain('class="tok-attr"');
  });

  it("recognizes SQL and diff syntax, and leaves unknown languages plain", () => {
    expect(render('SELECT name FROM users; -- note', "sql")).toContain('class="tok-kw"');
    expect(render('-old\n+new', "diff")).toContain('class="tok-add"');
    expect(render('const value = 1;', "not-a-language")).toBe('const value = 1;');
  });
  it("colours every language a project's files are named for", () => {
    const samples: Record<string, string> = {
      swift: "func go() -> Int { return 1 }", kt: "fun go(): Int = 1", java: "public class A { }", c: "int main() { return 0; }", cpp: "class A { };", cs: "public class A { }",
      rb: "def go\nend", php: "<?php function go() { return 1; }", scss: "$a: 1px; .b { color: $a; }", md: "# Title", lua: "local a = 1", dart: "class A { }", graphql: "type A { b: Int }", r: "if (TRUE) 1",
      m: "@interface A\n@end", ex: "def go, do: 1", scala: "object A", ps1: "if ($a) { 1 }",
    };
    for (const [extension, code] of Object.entries(samples)) expect(render(code, languageFromFilename(`file.${extension}`)), extension).toContain("tok-");
    expect(render("FROM node:22", languageFromFilename("Dockerfile"))).toContain("tok-");
    expect(render("all: build\n\techo $(NAME)", languageFromFilename("Makefile"))).toContain("tok-");
  });
  it("colours strings, comments, numbers and keywords", () => {
    const html = render('const x = "hi"; // note\nconst n = 42;', "js");
    expect(html).toContain('class="tok-kw"');
    expect(html).toContain('class="tok-str"');
    expect(html).toContain('class="tok-com"');
    expect(html).toContain('class="tok-num"');
  });

  it("never loses or reorders the original text", () => {
    const code = 'const path = "/a/b"; # shell comment\nls -la 99';
    // Strip the spans, then undo React's entity escaping: what remains must be
    // byte-identical to the input.
    const text = render(code, "sh")
      .replace(/<[^>]*>/g, "")
      .replaceAll("&quot;", '"')
      .replaceAll("&#x27;", "'")
      .replaceAll("&lt;", "<")
      .replaceAll("&gt;", ">")
      .replaceAll("&amp;", "&");
    expect(text).toBe(code);
  });

  it("escapes markup rather than emitting it", () => {
    // A reply containing HTML must never become HTML.
    const html = render('const a = "<img src=x onerror=alert(1)>";', "js");
    expect(html).not.toContain("<img");
    expect(html).toContain("&lt;img");
  });

  it("leaves prose fences uncoloured", () => {
    expect(render("const is not a keyword here", "markdown")).toBe("const is not a keyword here");
  });

  it("gives up on very large blocks instead of chewing through them", () => {
    const big = "const x = 1;\n".repeat(3_000);
    expect(render(big, "js")).toBe(big.replace(/</g, "&lt;"));
  });

  it("handles an empty block", () => {
    expect(render("", "js")).toBe("");
  });
  it("returns the same tokenised tree for an unchanged block", () => {
    /*
     * The point of the cache: a streamed reply re-renders on every chunk, and
     * the fences that already finished arriving must not be tokenised again.
     * Identity is the observable proof that no second pass happened.
     */
    const code = 'const greeting = "hello"; // a note';
    expect(highlight(code, "ts")).toBe(highlight(code, "ts"));
  });

  it("does not confuse two blocks that differ only by language", () => {
    const code = "const x = 1;";
    expect(highlight(code, "ts")).not.toBe(highlight(code, "python"));
    // ...and the earlier one is still itself, not overwritten by the later.
    expect(render(code, "ts")).toContain("tok-kw");
  });

  it("bounds what it retains rather than growing for the whole session", () => {
    const first = "const first = 1;";
    const original = highlight(first, "ts");
    // Push well past the limit, so the first entry cannot still be held.
    for (let i = 0; i < 40; i += 1) highlight(`const filler${i} = ${i};`, "ts");
    // Evicted, so this is tokenised afresh rather than handed back.
    expect(highlight(first, "ts")).not.toBe(original);
  });
});

describe("highlightLines", () => {
  const rows = (code: string, lang?: string) => highlightLines(code, lang).map((line) => renderToStaticMarkup(createElement(Fragment, null, line)));
  const text = (html: string) => html.replace(/<[^>]+>/g, "").replaceAll("&quot;", '"').replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&amp;", "&");

  it("gives one row per line, with a comment that spans lines coloured on each", () => {
    const code = "/* one\n   two */\nconst n = 1;";
    const html = rows(code, "typescript");
    expect(html).toHaveLength(3);
    expect(html.map(text)).toEqual(code.split("\n"));
    expect(html[0]).toContain('class="tok-com"');
    expect(html[1]).toContain('class="tok-com"');
    expect(html[2]).toContain('class="tok-kw"');
  });

  it("keeps empty lines and plain text when there is no language", () => {
    expect(highlightLines("a\n\nb", undefined)).toEqual(["a", "", "b"]);
    expect(rows("a\n\nb", "typescript").map(text)).toEqual(["a", "", "b"]);
  });
});
