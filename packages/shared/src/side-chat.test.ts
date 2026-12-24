import { expect, it } from "vitest";
import { isSideChat, sideChatCommand, sideChatContext } from "./side-chat.js";
import type { ChatMessage, RunEvent } from "./types.js";

const message = (id: string, role: "user" | "assistant", content: string, minute: number, runId = "run_1"): ChatMessage =>
  ({ id, sessionId: "s", runId, role, content, createdAt: `2026-01-01T00:${String(minute).padStart(2, "0")}:00.000Z` });
const tool = (id: string, title: string, status: string): RunEvent =>
  ({ id, runId: "run_1", timestamp: "2026-01-01T00:00:00.000Z", type: "tool.updated", message: title, data: { streamKind: "tool", toolCallId: id, title, status } });

it("reads /side and /btw with or without a question, and nothing that only starts like them", () => {
  expect(sideChatCommand("/side why two passes?")).toEqual({ question: "why two passes?" });
  expect(sideChatCommand("  /btw\nline one\nline two ")).toEqual({ question: "line one\nline two" });
  expect(sideChatCommand("/side")).toEqual({ question: "" });
  expect(sideChatCommand("/sidebar tweaks")).toBeUndefined();
  expect(sideChatCommand("please /side this")).toBeUndefined();
});

it("is a side chat only until it is kept", () => {
  const origin = { kind: "side" as const, sessionId: "parent" };
  expect(isSideChat({ origin, temporary: true })).toBe(true);
  expect(isSideChat({ origin })).toBe(false);
  expect(isSideChat({ temporary: true })).toBe(false);
});

it("tells the agent everything first, then only what is new, and says nothing when nothing is", () => {
  const messages = [message("a", "user", "Fix the parser", 1), message("b", "assistant", "Working on it", 2), message("c", "assistant", "Parser fixed", 3)];
  const first = sideChatContext({ title: "Parser \"work\"", messages });
  expect(first).toContain("do not continue or redo");
  expect(first).toContain("User: Fix the parser");
  expect(first).toContain("Agent: Parser fixed");
  expect(first).not.toContain("Working on it");
  expect(first).toContain("not working right now");
  expect(sideChatContext({ title: "Parser", messages }, messages[2]!.createdAt)).toBe("");
  const later = sideChatContext({ title: "Parser", messages: [...messages, message("d", "user", "Now test it", 5, "run_2")] }, messages[2]!.createdAt);
  expect(later).toContain("Now test it");
  expect(later).not.toContain("Fix the parser");
});

it("names the work under way and keeps the newest messages when there are too many", () => {
  const messages = Array.from({ length: 60 }, (_, index) => message(`m${index}`, "user", `${index}: ${"x".repeat(1_000)}`, index));
  const text = sideChatContext({ title: "Long", messages, active: { run: { id: "run_1", status: "running" }, events: [tool("1", "Read parser.ts", "completed"), tool("2", "Run tests", "in_progress")] } });
  expect(text).toContain("User: 59:");
  expect(text).not.toContain("User: 0:");
  expect(text).toContain("left out for length");
  expect(text).toContain("- Read parser.ts\n- Run tests (in progress)");
  expect(text.length).toBeLessThan(34_000);
});
