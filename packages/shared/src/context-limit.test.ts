import { expect, it } from "vitest";
import { conversationTooLong } from "./context-limit.js";
import { detectUsageLimit } from "./usage-limit.js";

it("tells a conversation that is too long from a spent allowance and other failures", () => {
  const long = [
    "Prompt is too long",
    "Codex ran out of room in the model's context window. Start a new thread or clear earlier history before retrying.",
    "This model's maximum context length is 128000 tokens.",
    "context_length_exceeded",
    "input length and `max_tokens` exceed context limit: 190000 + 20000 > 200000",
    "The input token count (1200000) exceeds the maximum number of tokens allowed",
    "ContextOverflowError",
  ];
  expect(long.filter((error) => !conversationTooLong(error))).toEqual([]);
  expect(long.filter((error) => detectUsageLimit(error).limited)).toEqual([]);
  expect(["Usage limit reached. Resets at 11:00", "The prompt is too large. Use smaller attachments.", "ENOENT", undefined].filter(conversationTooLong)).toEqual([]);
});
