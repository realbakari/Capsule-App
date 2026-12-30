import { expect, it } from "vitest";
import { dictationWords } from "./dictation.js";

it("sends the recognizer only short, readable names, once each", () => {
  expect(dictationWords(["app.ts", "app.ts", 7, "", "123", "two\nlines", "x".repeat(65), "Žofie"])).toEqual(["app.ts", "Žofie"]);
  expect(dictationWords(["a", "b", "c"], 2)).toEqual(["a", "b"]);
});
