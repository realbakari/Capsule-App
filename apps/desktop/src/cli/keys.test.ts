import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parseArgs, UsageError } from "./args.js";
import { Editor } from "./editor.js";
import { KeyReader, type Key } from "./keys.js";

const read = (...chunks: string[]) => { const keys: Key[] = []; const reader = new KeyReader((key) => keys.push(key)); for (const chunk of chunks) reader.push(chunk); return keys; };

describe("keys", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });
  it("reads a paste as one thing, so its lines never send themselves", () => {
    expect(read("\u001b[200~rm -rf /\r", "y\n\u001b[20", "1~x")).toEqual([{ name: "paste", text: "rm -rf /\ry\n" }, { name: "text", text: "x" }]);
  });
  it("puts a sequence split between two reads back together", () => {
    expect(read("\u001b[", "A", "\u001b[1;", "3D")).toEqual([{ name: "up" }, { name: "word-left" }]);
  });
  it("knows a lone Escape from the start of a key", () => {
    const keys: Key[] = [];
    const reader = new KeyReader((key) => keys.push(key));
    reader.push("\u001b");
    expect(keys).toEqual([]);
    vi.advanceTimersByTime(50);
    expect(keys).toEqual([{ name: "escape" }]);
  });
  it("reads the mouse from the window's corner, whatever else is held", () => {
    expect(read("\u001b[<64;10;3M\u001b[<65;1;1M\u001b[<4;2;2M\u001b[<32;5;6M\u001b[<0;5;6m\u001b[<2;1;1M")).toEqual([
      { name: "mouse", does: "wheel-up", row: 2, column: 9 }, { name: "mouse", does: "wheel-down", row: 0, column: 0 }, { name: "mouse", does: "press", row: 1, column: 1 },
      { name: "mouse", does: "drag", row: 5, column: 4 }, { name: "mouse", does: "release", row: 5, column: 4 },
    ]);
  });
  it("never types a mouse report that a slow connection cut in two", () => {
    for (const [first, second] of [["\u001b[<64;1", "0;3M"], ["\u001b[", "<64;10;3M"], ["\u001b", "[<64;10;3M"]] as const) {
      const keys: Key[] = [];
      const reader = new KeyReader((key) => keys.push(key));
      reader.push(first);
      vi.advanceTimersByTime(200);
      reader.push(second);
      expect(keys.filter((key) => key.name === "text")).toEqual([]);
    }
  });
  it("drops the terminal's late answers and keys it does not know", () => {
    expect(read("\u001b]11;rgb:00/00/00\u0007\u001b[?1;2c\u001b[24~ok")).toEqual([{ name: "text", text: "ok" }]);
  });
  it("names the control keys", () => {
    expect(read("\u0003\u0004\u000f\u001a\r\u001b\r\u001b[Z").map((key) => key.name)).toEqual(["interrupt", "end-of-input", "details", "suspend", "enter", "newline", "back-tab"]);
  });
});

describe("the message box", () => {
  it("edits by what a person sees as one character", () => {
    const editor = new Editor();
    editor.insert("a👩‍👩‍👧é");
    editor.backspace(); editor.backspace();
    expect(editor.text).toBe("a");
  });
  it("moves and deletes by word and line", () => {
    const editor = new Editor();
    editor.set("fix the login\nand tests");
    editor.deleteWord();
    expect(editor.text).toBe("fix the login\nand ");
    expect(editor.up()).toBe(true);
    expect(editor.before()).toBe("fix ");
    expect(editor.up()).toBe(false);
    editor.deleteToEnd();
    expect(editor.text).toBe("fix \nand ");
  });
  it("knows the first line from the start of a message with several", () => {
    const editor = new Editor();
    for (const text of ["ab\ncd", "\ncd"]) {
      editor.set(text);
      editor.cursor = 0;
      expect(editor.up()).toBe(false);
      editor.deleteToStart();
      expect([editor.text, editor.cursor]).toEqual([text, 0]);
      expect(editor.down()).toBe(true);
      expect(editor.cursor).toBe(text.indexOf("\n") + 1);
      expect(editor.up()).toBe(true);
      expect(editor.cursor).toBe(0);
    }
  });
  it("wraps, and keeps the caret where the next character goes", () => {
    const editor = new Editor();
    editor.set("abcdef");
    expect(editor.rows(3)).toEqual({ rows: ["abc", "def", ""], row: 2, column: 0 });
    editor.set("日本語");
    expect(editor.rows(5)).toMatchObject({ rows: ["日本", "語"], row: 1, column: 2 });
  });
  it("takes no terminal controls from a paste", () => {
    const editor = new Editor();
    editor.insert("a\u001b[2Jb\u0007");
    expect(editor.text).toBe("ab");
  });
});

describe("arguments", () => {
  const parse = (...argv: string[]) => parseArgs(argv, (value) => value === "src" || value === ".");
  it("tells a folder from a message", () => {
    expect(parse("src")).toMatchObject({ kind: "chat", folder: "src" });
    expect(parse("fix src")).toMatchObject({ kind: "chat", prompt: "fix src" });
    expect(parse("-s", "ab12cd34")).toMatchObject({ kind: "chat", session: "ab12cd34" });
  });
  it("reads run's options wherever they stand, and stops at --", () => {
    expect(parse("run", "--json", "review", "-a", "claude", "--no-wait")).toMatchObject({ kind: "run", prompt: "review", agent: "claude", json: true, wait: false });
    expect(parse("run", "--", "--json")).toMatchObject({ prompt: "--json", json: false });
  });
  it("refuses what it does not know instead of sending it to an agent", () => {
    for (const argv of [["--nope"], ["bogus"], ["list", "-w"], ["-s"], ["add", "a", "b"]]) expect(() => parse(...argv), argv.join(" ")).toThrow(UsageError);
  });
});
