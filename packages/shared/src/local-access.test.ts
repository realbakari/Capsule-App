import { expect, it } from "vitest";
import { lineReader } from "./local-access.js";

it("reads lines across chunks and reports one that is too long, however it arrives", () => {
  const read = (...chunks: string[]) => {
    const lines: string[] = [];
    let overflows = 0;
    const push = lineReader((line) => lines.push(line), () => { overflows += 1; }, 8);
    for (const chunk of chunks) push(chunk);
    return { lines, overflows };
  };
  expect(read("on", "e\ntwo\n")).toEqual({ lines: ["one", "two"], overflows: 0 });
  expect(read("123456789")).toEqual({ lines: [], overflows: 1 });
  expect(read("one\n12345", "6789\ntwo\n", "three\n")).toEqual({ lines: ["one"], overflows: 1 });
});
