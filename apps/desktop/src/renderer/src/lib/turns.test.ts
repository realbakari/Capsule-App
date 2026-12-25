import { describe, expect, it } from "vitest";
import type { ChatMessage } from "@capsule/shared";
import {
  formatDuration,
  reconcileTurns,
  turnsFromMessages,
} from "./turns.js";

const msg = (
  id: string,
  role: ChatMessage["role"],
  content: string,
  kind?: "steer",
): ChatMessage => ({
  id, sessionId: "s1", role, content,
  ...(kind ? { kind } : {}),
  createdAt: "2026-08-26T00:00:00.000Z",
});

describe("turnsFromMessages", () => {
  it("groups each prompt with everything that answered it", () => {
    const turns = turnsFromMessages([
      msg("1", "user", "first"), msg("2", "assistant", "reply a"),
      msg("3", "user", "second"), msg("4", "assistant", "reply b"), msg("5", "assistant", "more"),
    ]);
    expect(turns.map((t) => t.messages.length)).toEqual([2, 3]);
    expect(turns.map((t) => t.prompt?.content)).toEqual(["first", "second"]);
  });

  it("keeps a steer inside the open turn rather than starting a new one", () => {
    // A steer redirects the turn in flight; it is not a new exchange.
    const turns = turnsFromMessages([
      msg("1", "user", "do it"), msg("2", "assistant", "working"),
      msg("3", "user", "focus on the header", "steer"), msg("4", "assistant", "done"),
    ]);
    expect(turns).toHaveLength(1);
    expect(turns[0]?.messages.map((m) => m.id)).toEqual(["1", "2", "3", "4"]);
  });

  it("tolerates a transcript that opens with an assistant message", () => {
    const turns = turnsFromMessages([msg("1", "assistant", "hello"), msg("2", "user", "hi")]);
    expect(turns).toHaveLength(2);
    expect(turns[0]?.prompt).toBeUndefined();
  });

  it("returns nothing for an empty transcript", () => {
    expect(turnsFromMessages([])).toEqual([]);
  });
  it("hides stored operator acknowledgements but leaves the user's text and real replies intact", () => {
    const notice = "✅ Cancel requested for ACP session agent:claude:acp:abc-123.";
    const messages = [msg("1", "user", notice), msg("2", "assistant", notice), msg("3", "assistant", "The cancellation was requested. Here is your summary.")];
    expect(turnsFromMessages(messages)[0]?.messages.map((item) => item.id)).toEqual(["1", "3"]);
    expect(messages).toHaveLength(3);
  });

  it("hides a stored status dump without removing user-pasted reports or agent explanations", () => {
    const status = 'ACP status: ----- session: agent:claude:acp:abc-123 backend: acpx state: idle runtimeOptions: model=opus runtimeDetails: {"configOptions":[]}';
    const messages = [msg("1", "assistant", status), msg("2", "user", status), msg("3", "assistant", `The report says:\n${status}`)];
    const turns = turnsFromMessages(messages);
    expect(turns).toHaveLength(1);
    expect(turns[0]?.messages.map((message) => message.id)).toEqual(["2", "3"]);
    expect(messages).toHaveLength(3);
    expect(turnsFromMessages([msg("status-only", "assistant", status)])).toEqual([]);
  });
});

describe("turn offsets", () => {
  /**
   * Mirrors the offset map Conversation builds. The point of the test is the
   * contract that map has to honour: the flat index of a message must be its
   * turn's offset plus its position, which is what tells a row whether it
   * arrived after the thread was opened.
   */
  function offsetsFor(turns: ReturnType<typeof turnsFromMessages>) {
    const offsets = new Map<string, number>();
    let total = 0;
    for (const turn of turns) {
      offsets.set(turn.id, total);
      total += turn.messages.length;
    }
    return offsets;
  }

  it("gives every message the index it has in the flat list", () => {
    const messages = [
      msg("m1", "user", "a"),
      msg("m2", "assistant", "b"),
      msg("m3", "user", "c"),
      msg("m4", "assistant", "d"),
      msg("m5", "assistant", "e"),
    ];
    const turns = turnsFromMessages(messages);
    const offsets = offsetsFor(turns);

    const flat: string[] = [];
    for (const turn of turns) {
      turn.messages.forEach((message, index) => {
        flat[(offsets.get(turn.id) ?? 0) + index] = message.id;
      });
    }
    expect(flat).toEqual(["m1", "m2", "m3", "m4", "m5"]);
  });

  it("covers every message exactly once", () => {
    const messages = Array.from({ length: 20 }, (_, index) =>
      msg(`m${index}`, index % 3 === 0 ? "user" : "assistant", "x"),
    );
    const turns = turnsFromMessages(messages);
    const offsets = offsetsFor(turns);
    const seen = new Set<number>();
    for (const turn of turns) {
      turn.messages.forEach((_, index) => seen.add((offsets.get(turn.id) ?? 0) + index));
    }
    expect(seen.size).toBe(messages.length);
    expect(Math.max(...seen)).toBe(messages.length - 1);
  });
});

describe("formatDuration", () => {
  it("formats coarsely at every scale", () => {
    expect(formatDuration(5_000)).toBe("5s");
    expect(formatDuration(255_000)).toBe("4m 15s");
    expect(formatDuration(60_000)).toBe("1m");
    expect(formatDuration(3_600_000)).toBe("1h");
    expect(formatDuration(3_900_000)).toBe("1h 5m");
  });
});

describe("reconcileTurns", () => {
  const user = (id: string): ChatMessage =>
    ({ id, sessionId: "s", role: "user", content: id, createdAt: "2026-01-01T00:00:00.000Z" }) as ChatMessage;
  const reply = (id: string): ChatMessage =>
    ({ id, sessionId: "s", role: "assistant", content: id, createdAt: "2026-01-01T00:00:01.000Z" }) as ChatMessage;

  it("keeps the previous array when nothing moved", () => {
    const messages = [user("a"), reply("b")];
    const first = turnsFromMessages(messages);
    expect(reconcileTurns(first, turnsFromMessages(messages))).toBe(first);
  });

  it("keeps the untouched turns when a frame lands on the last one", () => {
    const opening = [user("a"), reply("b")];
    const first = turnsFromMessages([...opening, user("c")]);
    const next = reconcileTurns(first, turnsFromMessages([...opening, user("c"), reply("d")]));
    expect(next).not.toBe(first);
    expect(next[0]).toBe(first[0]);
    expect(next[1]).not.toBe(first[1]);
  });

  it("does not reuse a turn whose messages changed", () => {
    const first = turnsFromMessages([user("a")]);
    const next = reconcileTurns(first, turnsFromMessages([user("a"), reply("b")]));
    expect(next[0]).not.toBe(first[0]);
  });
});
