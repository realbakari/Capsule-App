import { describe, expect, it } from "vitest";
import { limitResetsAt, readClaudePlanUsage, readClaudeSubscriptionUsage, readCodexSubscriptionUsage, readMuseSubscriptionUsage } from "./provider-usage.js";

describe("reported subscription usage", () => {
  const valid = { observedAtMs: 1_800_000_000_000, tier: "standard",
    window: { usedPercent: 0, resetsAtMs: 1_800_018_000_000, windowDurationMins: 300 },
    weekly: { usedPercent: 125, resetsAtMs: 1_800_604_800_000 } };
  it("preserves zero, over-quota values and future observations without interpretation", () => {
    expect(readMuseSubscriptionUsage(valid)).toEqual({ ...valid, providerId: "muse" });
    expect(readMuseSubscriptionUsage({ ...valid, observedAtMs: 0 })?.observedAtMs).toBe(0);
  });
  it("rejects missing, fractional, negative and non-finite quota values", () => {
    for (const value of [null, {}, [], { ...valid, weekly: undefined }]) expect(readMuseSubscriptionUsage(value)).toBeUndefined();
    for (const usedPercent of [-1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
      expect(readMuseSubscriptionUsage({ ...valid, window: { ...valid.window, usedPercent } })).toBeUndefined();
    }
    for (const windowDurationMins of [0, -1, 1.5, Infinity]) {
      expect(readMuseSubscriptionUsage({ ...valid, window: { ...valid.window, windowDurationMins } })).toBeUndefined();
    }
    for (const stamp of [-1, NaN, Infinity, 8.64e15 + 1]) {
      expect(readMuseSubscriptionUsage({ ...valid, observedAtMs: stamp })).toBeUndefined();
      expect(readMuseSubscriptionUsage({ ...valid, weekly: { ...valid.weekly, resetsAtMs: stamp } })).toBeUndefined();
    }
  });
  it("bounds labels and excludes arbitrary wire fields", () => {
    const report = readMuseSubscriptionUsage({ ...valid, tier: "\u001b[31mStandard\u202e\n", secret: "discard", accountId: "discard", providerId: "invented" });
    expect(report?.tier).toBe("Standard");
    expect(report).not.toHaveProperty("secret");
    expect(report).not.toHaveProperty("accountId");
    expect(report?.providerId).toBe("muse");
    expect(readMuseSubscriptionUsage({ ...valid, tier: "x".repeat(10_000) })?.tier?.length).toBeLessThanOrEqual(100);
  });
  it("merges what Codex sends a part at a time, and ignores another model's allowance", () => {
    const first = readCodexSubscriptionUsage({ primary: { usedPercent: 5, windowDurationMins: 10080, resetsAt: 1893900000 }, planType: "free" }, undefined, 1);
    // A plan whose only window is a week has no shorter one to show.
    expect(first).toEqual({ providerId: "codex", observedAtMs: 1, tier: "free", weekly: { usedPercent: 5, resetsAtMs: 1893900000000 } });
    expect(readCodexSubscriptionUsage({ primary: { usedPercent: 50, windowDurationMins: 300, resetsAt: 1893495600 }, secondary: null }, first, 2))
      .toEqual({ ...first, observedAtMs: 2, window: { usedPercent: 50, windowDurationMins: 300, resetsAtMs: 1893495600000 } });
    expect(readCodexSubscriptionUsage({ limitId: "other", primary: { usedPercent: 50, windowDurationMins: 300, resetsAt: 1893495600 } }, first, 2)).toBeUndefined();
    expect(readCodexSubscriptionUsage({ primary: { usedPercent: "50", resetsAt: null } }, undefined, 2)).toBeUndefined();
  });
  it("reads each Claude window as it is reported, and a refusal as a full one", () => {
    const first = readClaudeSubscriptionUsage({ status: "allowed", rateLimitType: "five_hour", utilization: 0.42, resetsAt: 1893495600 }, undefined, 1);
    expect(first).toEqual({ providerId: "claude", observedAtMs: 1, window: { usedPercent: 42, windowDurationMins: 300, resetsAtMs: 1893495600000 } });
    expect(readClaudeSubscriptionUsage({ status: "rejected", rateLimitType: "seven_day", resetsAt: 1893900000 }, first, 2)).toEqual({ ...first, observedAtMs: 2, weekly: { usedPercent: 100, resetsAtMs: 1893900000000 } });
    // One model's weekly share is not the account's.
    expect(readClaudeSubscriptionUsage({ status: "allowed", rateLimitType: "seven_day_opus", utilization: 0.1, resetsAt: 1893900000 }, first, 2)).toBeUndefined();
    expect(readClaudeSubscriptionUsage({ status: "allowed", rateLimitType: "five_hour", resetsAt: 1893900000 }, first, 2)).toBeUndefined();
  });
  it("reads both of Claude's allowances when it is asked, and nothing for an account without a plan", () => {
    const five_hour = { utilization: 41.6, resets_at: "2030-01-01T00:00:00Z" }, seven_day = { utilization: 8, resets_at: "2030-01-05T16:00:00+00:00" };
    expect(readClaudePlanUsage({ subscription_type: "max", rate_limits_available: true, rate_limits: { five_hour, seven_day, seven_day_opus: { utilization: 99, resets_at: "2030-01-05T16:00:00Z" } } }, 1))
      .toEqual({ providerId: "claude", observedAtMs: 1, tier: "max", window: { usedPercent: 42, windowDurationMins: 300, resetsAtMs: 1893456000000 }, weekly: { usedPercent: 8, resetsAtMs: 1893859200000 } });
    expect(readClaudePlanUsage({ rate_limits: { five_hour: { utilization: 0, resets_at: null }, seven_day } }, 1)).toEqual({ providerId: "claude", observedAtMs: 1, weekly: { usedPercent: 8, resetsAtMs: 1893859200000 } });
    for (const value of [undefined, { rate_limits_available: false, rate_limits: null }, { rate_limits: { five_hour: { utilization: 5, resets_at: "soon" }, seven_day: null } }]) expect(readClaudePlanUsage(value, 1)).toBeUndefined();
  });
  it("says when a full allowance comes back: once every full window has", () => {
    const report = { providerId: "claude" as const, observedAtMs: 1, window: { usedPercent: 100, resetsAtMs: 5_000, windowDurationMins: 300 }, weekly: { usedPercent: 100, resetsAtMs: 9_000 } };
    expect(limitResetsAt(report, 1_000)).toBe(9_000);
    expect(limitResetsAt({ ...report, weekly: { usedPercent: 40, resetsAtMs: 9_000 } }, 1_000)).toBe(5_000);
    expect(limitResetsAt(report, 10_000)).toBeUndefined();
    expect(limitResetsAt(undefined, 1_000)).toBeUndefined();
  });
});
