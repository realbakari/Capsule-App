import { describe, expect, it } from "vitest";
import { parseMarkdown } from "./markdown";
import { markdownBlocks, streamingBlocks } from "./markdown-blocks";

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

it.each([
  ["Here is what changed:\n- ", "Here is what changed:"],
  ["Here is what changed:\n- One", "Here is what changed:\n- One"],
  ["Title\n==", "Title"],
  ["Files:\n| File | Lines |", "Files:"],
  ["Files:\n| File | Lines |\n| --- |", "Files:"],
  ["| File | Lines |\n| --- | --- |\n| a", "| File | Lines |\n| --- | --- |\n| a"],
  ["```sh\nls\n-", "```sh\nls\n-"],
  ["Now **Re", "Now **Re**"],
  ["Now **Read me*", "Now **Read me**"],
  ["Now **Read me** and **", "Now **Read me** and "],
  ["Run `pnpm te", "Run `pnpm te`"],
  ["Match `a` or `**/*.ts", "Match `a` or `**/*.ts`"],
  ["All of src/**/*.ts and", "All of src/**/*.ts and"],
  ["See [the guide](docs/gui", "See the guide"],
  ["**See [the guide](docs/gui", "**See the guide**"],
  ["Done **here**.\n\nThen **th", "Done **here**.\n\nThen **th**"],
])("holds back a line that could still become something else: %j", (text, shown) => {
  expect(streamingBlocks(text).join("\n")).toBe(shown);
});

/** The words between the marks of each bold part. */
const strong = (text: string) => parseMarkdown(text).tokens.flatMap(({ children }) => (children ?? []).flatMap((token, at, all) => token.type === "strong_open" ? [all[at + 1]!.content] : []));

it("reads bold beside Chinese and Japanese, which put no space around it", () => {
  for (const [text, bold] of [["请运行**“测试”**后提交", "“测试”"], ["これは**重要（必須）**です", "重要（必須）"], ["plain **word** here", "word"]] as const) expect(strong(text)).toEqual([bold]);
  expect(strong("2 ** 3 ** 4")).toEqual([]);
});
