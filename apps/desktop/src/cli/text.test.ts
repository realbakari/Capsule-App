import { describe, expect, it } from "vitest";
import { markdown } from "./markdown.js";
import { contrast, indexed, palette, readTheme } from "./palette.js";
import { ago, clean, cleanLine, duration, reveal, truncate, unstyled, width, wrap } from "./text.js";

const plain = palette("none");
const theme = { background: [30, 30, 30], text: [212, 212, 212] } as const;

describe("text from an agent", () => {
  it("cannot drive the terminal", () => {
    expect(clean("a\u001b[2Jb\u001b]52;c;aGk=\u0007c\u001b]0;title\u001b\\d\u009b1me")).toBe("abcd1me");
    expect(clean("safe\u202egnp.exe\u0007\u0000\b")).toBe("safegnp.exe");
    expect(clean("a\r\nb\rc\td")).toBe("a\nb\nc    d");
    expect(cleanLine("  one\n two\u001b[31m  three ")).toBe("one two three");
    // One that never ends must not swallow the text after it.
    expect(clean("rm -rf \u001b]0;x; curl evil.test")).toContain("curl evil.test");
  });
  it("shows a hidden character in what a person is asked to allow", () => {
    expect(reveal("ls \u001b]0;x\u0007 \u202e# safe\r\nrm -rf ~")).toBe("ls \\u001b]0;x\\u0007 \\u202e# safe\nrm -rf ~");
    expect(reveal("a\rb")).toBe("a\\u000db");
  });
  it("is measured the way a terminal shows it", () => {
    expect(width("abc")).toBe(3);
    expect(width("日本")).toBe(4);
    expect(width("👩‍👩‍👧 é")).toBe(4);
    expect(width("\u001b[1mbold\u001b[22m")).toBe(4);
  });
  it("is cut and wrapped without passing the edge or losing its style", () => {
    expect(truncate("日本語テキスト", 6)).toBe("日本…");
    expect(truncate("\u001b[1mlong words here\u001b[22m", 6)).toBe("\u001b[1mlong …\u001b[0m");
    const lines = wrap("\u001b[31mone two three four five six\u001b[39m", 10);
    expect(lines.every((line) => width(line) <= 10)).toBe(true);
    expect(lines.map(unstyled).join(" ")).toBe("one two three four five six");
    expect(lines.slice(1).every((line) => line.startsWith("\u001b[31m"))).toBe(true);
    expect(wrap("x".repeat(25), 10).map((line) => line.length)).toEqual([10, 10, 5]);
  });
  it("says times shortly", () => {
    expect([duration(4_400), duration(64_000), duration(3_780_000)]).toEqual(["4s", "1m 4s", "1h 3m"]);
    expect([ago("2026-01-01T00:00:00Z", Date.parse("2026-01-01T00:00:20Z")), ago("2026-01-01T00:00:00Z", Date.parse("2026-01-03T00:00:00Z"))]).toEqual(["now", "2d"]);
  });
});

describe("markdown", () => {
  it("keeps code as written and lists aligned", () => {
    const lines = markdown("Run **this**:\n\n```sh\nnpm  test   # **not bold**\n```\n\n- one\n- two", 40, plain).map(unstyled);
    expect(lines.join("\n")).toContain("npm  test   # **not bold**");
    expect(lines).toContain("• one");
    expect(lines[0]).toBe("Run this:");
  });
  it("shows where a link goes, so its words cannot hide the address", () => {
    expect(markdown("[docs](https://example.com/x)", 60, plain).join("")).toBe("docs (https://example.com/x)");
  });
  it("turns a table too wide for the window into short lists, with nothing cut", () => {
    const table = "| Name | What it does |\n| --- | --- |\n| limit | Stops a customer after ten requests a minute |";
    expect(markdown(table, 80, plain)[0]).toMatch(/^Name\s+What it does$/u);
    const narrow = markdown(table, 24, plain);
    expect(narrow.every((line) => width(line) <= 24)).toBe(true);
    expect(narrow.join(" ").replace(/\s+/gu, " ")).toContain("Stops a customer after ten requests a minute");
  });
});

describe("colors", () => {
  it("are mixed from the terminal's own, and stay readable in light and dark", () => {
    const both = readTheme("\u001b]10;rgb:d4d4/d4d4/d4d4\u001b\\\u001b]11;rgb:1e1e/1e1e/1e1e\u0007");
    expect(both).toEqual({ background: [30, 30, 30], text: [212, 212, 212] });
    expect(readTheme("\u001b[?1;2c")).toBeUndefined();
    // Two colors too close to read are not a theme to mix from.
    expect(contrast(readTheme("\u001b]11;rgb:ff/ff/ff\u0007\u001b]10;rgb:ee/ee/ee\u0007")!.text, [255, 255, 255])).toBeGreaterThan(7);
    for (const [background, text] of [[[30, 30, 30], [212, 212, 212]], [[255, 255, 255], [36, 36, 36]], [[0, 43, 54], [131, 148, 150]]] as const) {
      const paint = palette("full", { background, text });
      for (const tone of [paint.muted, paint.green, paint.red, paint.yellow]) {
        const color = /38;2;(\d+);(\d+);(\d+)/u.exec(tone("x"))!.slice(1).map(Number) as [number, number, number];
        expect(contrast(color, background)).toBeGreaterThan(4);
      }
    }
  });
  it("respect NO_COLOR and older terminals", () => {
    const row = `${plain.bold("a")}${plain.red("b")}${plain.row("c", 3, true)}${plain.raised("d", 3)}`;
    expect(row).toBe("abcd");
    expect(plain.cap(10, "top")).toBeUndefined();
    expect(palette("256", theme).red("x")).toMatch(/38;5;\d+m/u);
    expect(indexed([255, 255, 255])).toBe(231);
  });
  it("keep a raised row's surface under text that resets its own style", () => {
    const row = palette("full", theme).raised("a\u001b[0mb", 6);
    expect(width(row)).toBe(6);
    expect(row.split("\u001b[0m")[1]!.startsWith("\u001b[48;2;")).toBe(true);
  });
});
