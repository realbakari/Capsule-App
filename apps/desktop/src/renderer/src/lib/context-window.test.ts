import { describe, expect, it } from "vitest";
import type { RunEvent } from "@capsule/shared";
import {
  contextTone,
  contextUsageFromEvents,
  formatTokens,
  parseContextUsage,
} from "./context-window.js";

describe("parseContextUsage", () => {
  it("reads the line the harness actually emits", () => {
    // Verbatim from a real session record.
    expect(parseContextUsage("usage updated: 87690/200000")).toEqual({
      used: 87690,
      limit: 200000,
      fraction: 87690 / 200000,
    });
  });

  it("survives the wording drifting a little", () => {
    expect(parseContextUsage("Usage updated 1000 / 2000")?.used).toBe(1000);
    expect(parseContextUsage("usage updated: 1,000/2,000")?.used).toBe(1000);
  });

  it("finds the reading inside a longer frame", () => {
    expect(parseContextUsage("tool call (completed) usage updated: 5/10 more")?.fraction).toBe(0.5);
  });

  it("returns nothing for text that has no reading", () => {
    expect(parseContextUsage("tool call (completed)")).toBeUndefined();
    expect(parseContextUsage(undefined)).toBeUndefined();
    expect(parseContextUsage("")).toBeUndefined();
  });

  it("refuses a zero limit rather than dividing by it", () => {
    expect(parseContextUsage("usage updated: 5/0")).toBeUndefined();
  });

  it("clamps a provider reporting past its own limit", () => {
    expect(parseContextUsage("usage updated: 300/200")?.fraction).toBe(1);
  });

  it("accepts a fresh session at zero", () => {
    // "usage updated: 0/200000" appears at the start of a real session.
    expect(parseContextUsage("usage updated: 0/200000")?.fraction).toBe(0);
  });
});

describe("contextUsageFromEvents", () => {
  const events = (...messages: (string | undefined)[]) =>
    messages.map((message, index): RunEvent => ({ id: `event_${index}`, runId: "run_1", timestamp: "2026-08-26T00:00:00.000Z", type: "info", message: message as string }));

  it("takes the most recent reading", () => {
    expect(
      contextUsageFromEvents(events("usage updated: 10/100", "tool call", "usage updated: 40/100"))?.used,
    ).toBe(40);
  });

  it("skips lines that carry no reading", () => {
    expect(contextUsageFromEvents(events("usage updated: 10/100", "tool call", undefined))?.used).toBe(10);
  });

  it("returns nothing when no line has one", () => {
    expect(contextUsageFromEvents(events("a", "b"))).toBeUndefined();
    expect(contextUsageFromEvents([])).toBeUndefined();
  });
});

describe("a reading after the agent changed", () => {
  const reading = (runId: string, used: number, harnessId?: string): RunEvent => ({ id: `${runId}_${used}`, runId, timestamp: "2026-08-26T00:00:00.000Z", type: "usage.context", message: "Agent-reported context usage",
    data: { context: { source: "agent", used, size: 100 }, ...(harnessId ? { harnessId } : {}) } });
  const runs = [{ id: "run_1", agentId: "codex" }, { id: "run_2", agentId: "claude" }];

  it("is not shown for the agent picked next", () => {
    expect(contextUsageFromEvents([reading("run_1", 95, "codex")], "claude", runs)).toBeUndefined();
    expect(contextUsageFromEvents([reading("run_1", 95, "codex")], "codex", runs)?.used).toBe(95);
    expect(contextUsageFromEvents([reading("run_1", 95, "codex"), reading("run_2", 10, "claude")], "claude", runs)?.used).toBe(10);
  });

  it("does not come back when the first agent is picked again, because it starts a new session", () => {
    expect(contextUsageFromEvents([reading("run_1", 95, "codex"), reading("run_2", 10, "claude")], "codex", runs)).toBeUndefined();
  });

  it("is judged by its turn where an older event does not name the agent", () => {
    expect(contextUsageFromEvents([reading("run_1", 95)], "claude", runs)).toBeUndefined();
    expect(contextUsageFromEvents([reading("run_1", 95)], "codex", runs)?.used).toBe(95);
    const line: RunEvent = { id: "line", runId: "run_1", timestamp: "2026-08-26T00:00:00.000Z", type: "info", message: "usage updated: 95/100" };
    expect(contextUsageFromEvents([line], "claude", runs)).toBeUndefined();
    expect(contextUsageFromEvents([line], "codex", runs)?.used).toBe(95);
    // A turn that is not loaded cannot rule its reading out.
    expect(contextUsageFromEvents([reading("run_0", 95)], "claude", runs)?.used).toBe(95);
  });
});

describe("formatTokens", () => {
  it("keeps the label short", () => {
    expect(formatTokens(200000)).toBe("200k");
    expect(formatTokens(12900)).toBe("13k");
    expect(formatTokens(1_500_000)).toBe("1.5M");
    expect(formatTokens(842)).toBe("842");
    expect(formatTokens(999_499)).toBe("999k");
    expect(formatTokens(999_600)).toBe("1.0M");
  });
});

describe("contextTone", () => {
  it("warns only where it is actionable", () => {
    expect(contextTone(0.5)).toBe("normal");
    expect(contextTone(0.75)).toBe("warn");
    expect(contextTone(0.95)).toBe("critical");
  });
});
