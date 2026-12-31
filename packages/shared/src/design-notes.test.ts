import { expect, it } from "vitest";
import { designNotes } from "./design-notes.js";
import { parseUnifiedDiff } from "./diff.js";

const notes = (path: string, ...lines: string[]) => designNotes(parseUnifiedDiff([`diff --git a/${path} b/${path}`, `--- a/${path}`, `+++ b/${path}`, `@@ -1,1 +1,${lines.length + 1} @@`, " .page {", ...lines, ""].join("\n")));

it.each([
  "+  border-left: 4px solid var(--accent);",
  "+  background-clip: text;",
  "+  background: linear-gradient(90deg, #6366f1, #a855f7);",
  "+  background: linear-gradient(#6366f1, #4338ca);",
  "+  transition: all 0.3s;",
  "+  font-size: 10px;",
  "+  min-height: 100vh;",
  "+  outline: none;",
])("marks %s", (line) => {
  expect(notes("src/page.css", line)).toEqual([{ path: "src/page.css", line: 2, side: "right", lineText: line.slice(1), says: expect.any(String) }]);
});

it.each([
  '+<h1 className="bg-gradient-to-r from-purple-500 to-pink-500">Notes</h1>',
  "+<h2>🚀 Fast</h2>",
  "+<p>Supercharge your notes</p>",
  "+<p>John Doe</p>",
])("marks %s", (line) => { expect(notes("src/Page.tsx", line)).toHaveLength(1); });

it.each([
  "+  border-left: 1px solid var(--border);",
  "+  background: linear-gradient(#ffffff, #f4f2ee);",
  "+  background: linear-gradient(#1d4ed8, #0ea5e9);",
  "+  transition: opacity 120ms;",
  "+  font-size: 0.875rem;",
  "+  font-size: 11.5rem;",
  "+  min-height: 100dvh;",
])("leaves %s alone", (line) => { expect(notes("src/page.css", line)).toEqual([]); });

it("reads Swift and Kotlin the same way, and leaves their tests alone", () => {
  for (const line of ["+Text(\"x\").font(.system(size: 9))", "+.animation(.easeIn(duration: 0.3))", "+LinearGradient(colors: [.purple, .blue])", "+Text(\"🎉 Done\")", "+let width = UIScreen.main.bounds.width", "+if UIDevice.current.orientation.isLandscape {"]) expect(notes("App/Home.swift", line), line).toHaveLength(1);
  expect(notes("app/Theme.kt", "+val Purple80 = Color(0xFFD0BCFF)")).toHaveLength(1);
  expect(notes("App/Home.swift", "+.animation(.easeInOut(duration: 0.2))", "+Text(title).font(.system(size: 28))")).toEqual([]);
  expect(notes("src/page.css", "+  transition: opacity 120ms ease-in-out;", "+  animation: tick 1s step-end;")).toEqual([]);
  expect(notes("AppTests/HomeTests.swift", "+Text(\"🎉 Done\")")).toEqual([]);
});

it("reads only lines a change added to an interface, once per kind", () => {
  expect(notes("src/page.css", "-  transition: all 1s;", "+  color: red;")).toEqual([]);
  expect(notes("src/server.ts", "+  // transition: all")).toEqual([]);
  expect(notes("src/page.test.tsx", "+<b>John Doe</b>")).toEqual([]);
  expect(notes("src/page.css", "+  transition: all 1s;", "+  transition: all 2s;")).toHaveLength(1);
  expect(notes("src/page.css", "+a:focus { outline: none; }")).toHaveLength(1);
  expect(notes("src/page.css", "+a { outline: none; }", "+a:focus {", "+  border-color: blue;")).toEqual([]);
  expect(notes("src/page.css", "+a { outline: none; }", "+a:focus-visible { outline: 2px solid; }")).toEqual([]);
});
