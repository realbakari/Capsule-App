import { describe, expect, it } from "vitest";
import { parseMarkdown } from "./markdown";
import { markdownBlocks } from "./markdown-blocks";

const REPLY = [
  "# Plan", "", "First **paragraph**", "over two lines.", "", "- one", "", "- two", "", "  still two", "", "1. first", "", "2. second", "", "Between lists.", "",
  "```ts", "const a = 1;", "", "const b = 2;", "```", "", "~~~", "```", "", "~~~", "", "$$", "x = 1", "", "y = 2", "$$", "", "$$a + b$$", "", "After math.", "",
  "<!-- a note", "", "more -->", "", "<pre>", "", "kept", "</pre>", "", "| a | b |", "| - | - |", "| 1 | 2 |", "", "> quote", "", "---", "", "The end.",
].join("\n");
/** What is drawn, without where in the text it came from. */
const drawn = (text: string) => parseMarkdown(text).tokens.map((token) => [token.type, token.tag, token.content, token.nesting, token.hidden]);

describe("Markdown still being written", () => {
  it("reads the same in blocks as it does whole, at every length", () => {
    for (let length = 1; length <= REPLY.length; length += 1) {
      const text = REPLY.slice(0, length);
      const blocks = markdownBlocks(text);
      expect(blocks.join("\n")).toBe(text);
      expect(blocks.flatMap(drawn), JSON.stringify(text.slice(-40))).toEqual(drawn(text));
    }
  });

  it("leaves finished blocks alone as more arrives", () => {
    const whole = markdownBlocks(REPLY);
    expect(whole.length).toBeGreaterThan(8);
    for (let length = 1; length <= REPLY.length; length += 1) {
      const settled = markdownBlocks(REPLY.slice(0, length)).slice(0, -1);
      expect(settled).toEqual(whole.slice(0, settled.length));
    }
  });
});
